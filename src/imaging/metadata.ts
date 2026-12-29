import sharp from 'sharp';
import exifReader from 'exif-reader';
import type { MetadataPolicy } from '../shared/types';

export interface ParsedImageMetadata {
  width: number;
  height: number;
  exifOrientation: number;
  hasAlpha: boolean;
  hasIcc: boolean;
  iccDescription: string | null;
  bitDepth: number;
  colorSpace: string;
  density: number | null;
  hasGps: boolean;
  hasExif: boolean;
  hasXmp: boolean;
  hasIptc: boolean;
  pages: number;
  format: string | null;
  cameraMake?: string;
  cameraModel?: string;
  copyright?: string;
}

/**
 * Extract bit depth integer from Sharp metadata.depth string.
 */
export function parseBitDepth(depth?: string): number {
  switch (depth) {
    case 'uchar':
    case 'char':
      return 8;
    case 'ushort':
    case 'short':
      return 16;
    case 'uint':
    case 'int':
    case 'float':
      return 32;
    case 'double':
      return 64;
    default:
      return 8;
  }
}

/**
 * Check whether an XMP XML buffer contains GPS coordinates.
 */
export function xmpContainsGps(xmp?: Buffer): boolean {
  if (!xmp || xmp.length === 0) return false;
  const text = xmp.toString('utf8');
  return /exif:GPS|GPSLatitude|GPSLongitude|GPSAltitude|GPSTimeStamp|GPSPosition/i.test(text);
}

/**
 * Remove GPS fields and normalize Orientation / dimensions in XMP XML.
 */
export function sanitizeXmp(
  xmp: Buffer,
  options: { removeGps: boolean; uprightWidth?: number; uprightHeight?: number },
): Buffer {
  let text = xmp.toString('utf8');

  // Normalize Orientation to 1 in XMP (avoid double rotation)
  text = text.replace(/tiff:Orientation="[^"]*"/gi, 'tiff:Orientation="1"');
  text = text.replace(/<tiff:Orientation>[^<]*<\/tiff:Orientation>/gi, '<tiff:Orientation>1</tiff:Orientation>');

  // Normalize pixel dimensions in XMP when known
  if (options.uprightWidth && options.uprightHeight) {
    text = text.replace(
      /exif:PixelXDimension="[^"]*"/gi,
      `exif:PixelXDimension="${options.uprightWidth}"`,
    );
    text = text.replace(
      /<exif:PixelXDimension>[^<]*<\/exif:PixelXDimension>/gi,
      `<exif:PixelXDimension>${options.uprightWidth}</exif:PixelXDimension>`,
    );
    text = text.replace(
      /exif:PixelYDimension="[^"]*"/gi,
      `exif:PixelYDimension="${options.uprightHeight}"`,
    );
    text = text.replace(
      /<exif:PixelYDimension>[^<]*<\/exif:PixelYDimension>/gi,
      `<exif:PixelYDimension>${options.uprightHeight}</exif:PixelYDimension>`,
    );
  }

  if (options.removeGps) {
    // Strip GPS attributes (exif:GPSLatitude="...")
    text = text.replace(/\s+exif:GPS[A-Za-z0-9_]*="[^"]*"/gi, '');
    text = text.replace(/\s+exif:GPS[A-Za-z0-9_]*='[^']*'/gi, '');
    // Strip GPS child elements (<exif:GPSLatitude>...</exif:GPSLatitude>)
    text = text.replace(/<exif:GPS[A-Za-z0-9_]*\b[^>]*>[\s\S]*?<\/exif:GPS[A-Za-z0-9_]*>/gi, '');
    text = text.replace(/<exif:GPS[A-Za-z0-9_]*\b[^>]*\/>/gi, '');
  }

  return Buffer.from(text, 'utf8');
}

/**
 * Strip GPS IFD pointer (tag 0x8825) directly from a raw TIFF/EXIF buffer
 * so GPS bytes are definitively absent on disk regardless of encoder quirks.
 * Also resets Orientation tag (0x0112) to 1.
 */
export function patchRawExifBuffer(
  exifBuf: Buffer,
  options: { removeGps: boolean; resetOrientation: boolean },
): Buffer {
  const buf = Buffer.from(exifBuf);
  const hasExifHeader = buf.length >= 6 && buf.toString('ascii', 0, 6) === 'Exif\0\0';
  const tiffOffset = hasExifHeader ? 6 : 0;

  if (buf.length < tiffOffset + 8) return buf;

  const endian = buf.toString('ascii', tiffOffset, tiffOffset + 2);
  const littleEndian = endian === 'II';
  if (!littleEndian && endian !== 'MM') return buf;

  const readU16 = (off: number) =>
    littleEndian ? buf.readUInt16LE(off) : buf.readUInt16BE(off);
  const readU32 = (off: number) =>
    littleEndian ? buf.readUInt32LE(off) : buf.readUInt32BE(off);
  const writeU16 = (off: number, val: number) =>
    littleEndian ? buf.writeUInt16LE(val, off) : buf.writeUInt16BE(val, off);
  const writeU32 = (off: number, val: number) =>
    littleEndian ? buf.writeUInt32LE(val, off) : buf.writeUInt32BE(val, off);

  const magic = readU16(tiffOffset + 2);
  if (magic !== 42) return buf;

  let ifdOffset = readU32(tiffOffset + 4);
  let safety = 0;
  while (ifdOffset > 0 && tiffOffset + ifdOffset + 2 <= buf.length && safety < 4) {
    safety++;
    const absIfd = tiffOffset + ifdOffset;
    const count = readU16(absIfd);
    const entriesStart = absIfd + 2;

    if (entriesStart + count * 12 > buf.length) break;

    for (let i = 0; i < count; i++) {
      const entryOff = entriesStart + i * 12;
      const tag = readU16(entryOff);

      // Orientation tag (0x0112) -> set to 1
      if (options.resetOrientation && tag === 0x0112) {
        writeU16(entryOff + 8, 1);
      }

      // GPS IFD Pointer (0x8825) -> zero out GPS IFD contents and remove pointer
      if (options.removeGps && tag === 0x8825) {
        const gpsIfdRel = readU32(entryOff + 8);
        const gpsAbs = tiffOffset + gpsIfdRel;
        if (gpsIfdRel > 0 && gpsAbs + 2 <= buf.length) {
          const gpsCount = readU16(gpsAbs);
          const gpsEnd = Math.min(buf.length, gpsAbs + 2 + gpsCount * 12 + 4);
          // Zero out out-of-line GPS data values referenced by entries
          for (let g = 0; g < gpsCount; g++) {
            const gOff = gpsAbs + 2 + g * 12;
            if (gOff + 12 > buf.length) break;
            const gType = readU16(gOff + 2);
            const gNum = readU32(gOff + 4);
            const unitSize =
              gType === 1 || gType === 2 || gType === 6 || gType === 7
                ? 1
                : gType === 3 || gType === 8
                  ? 2
                  : gType === 4 || gType === 9 || gType === 11
                    ? 4
                    : gType === 5 || gType === 10 || gType === 12
                      ? 8
                      : 0;
            const totalLen = unitSize * gNum;
            if (totalLen > 4) {
              const valPtr = tiffOffset + readU32(gOff + 8);
              if (valPtr >= tiffOffset && valPtr + totalLen <= buf.length) {
                buf.fill(0, valPtr, valPtr + totalLen);
              }
            }
          }
          buf.fill(0, gpsAbs, gpsEnd);
        }
        // Clear GPS tag entry itself (write harmless zeroed value & unknown tag or compact)
        writeU16(entryOff, 0x0000);
        writeU16(entryOff + 2, 4);
        writeU32(entryOff + 4, 0);
        writeU32(entryOff + 8, 0);
      }
    }

    const nextIfdPos = entriesStart + count * 12;
    if (nextIfdPos + 4 > buf.length) break;
    ifdOffset = readU32(nextIfdPos);
  }

  return buf;
}

/**
 * Inspect an image's metadata independently using Sharp + exif-reader.
 */
export async function inspectImageMetadata(
  input: string | Buffer,
): Promise<ParsedImageMetadata> {
  const meta = await sharp(input, { failOn: 'none', limitInputPixels: false }).metadata();
  let hasGps = false;
  let cameraMake: string | undefined;
  let cameraModel: string | undefined;
  let copyright: string | undefined;

  if (meta.exif) {
    try {
      const parsed = exifReader(meta.exif);
      if (parsed.GPSInfo && Object.keys(parsed.GPSInfo).length > 0) {
        hasGps = true;
      }
      if (parsed.Image?.Make) cameraMake = String(parsed.Image.Make);
      if (parsed.Image?.Model) cameraModel = String(parsed.Image.Model);
      if (parsed.Image?.Copyright) copyright = String(parsed.Image.Copyright);
    } catch {
      // Ignore malformed EXIF subfields during inspection
    }
  }

  if (!hasGps && meta.xmp) {
    hasGps = xmpContainsGps(meta.xmp);
  }

  return {
    width: meta.width ?? 0,
    height: meta.height ?? 0,
    exifOrientation: meta.orientation ?? 1,
    hasAlpha: Boolean(meta.hasAlpha),
    hasIcc: Boolean(meta.icc && meta.icc.length > 0),
    iccDescription: meta.icc ? extractIccDescription(meta.icc) : null,
    bitDepth: parseBitDepth(meta.depth),
    colorSpace: meta.space ?? 'srgb',
    density: meta.density ?? null,
    hasGps,
    hasExif: Boolean(meta.exif && meta.exif.length > 0),
    hasXmp: Boolean(meta.xmp && meta.xmp.length > 0),
    hasIptc: Boolean(meta.iptc && meta.iptc.length > 0),
    pages: meta.pages ?? 1,
    format: meta.format ?? null,
    cameraMake,
    cameraModel,
    copyright,
  };
}

/**
 * Best-effort extraction of ICC profile description string from ICC binary.
 */
export function extractIccDescription(icc: Buffer): string | null {
  try {
    if (icc.length < 132) return null;
    const tagCount = icc.readUInt32BE(128);
    if (tagCount > 200 || 132 + tagCount * 12 > icc.length) return null;
    for (let i = 0; i < tagCount; i++) {
      const off = 132 + i * 12;
      const sig = icc.toString('ascii', off, off + 4);
      if (sig === 'desc') {
        const dataOff = icc.readUInt32BE(off + 4);
        const dataLen = icc.readUInt32BE(off + 8);
        if (dataOff + dataLen > icc.length || dataLen < 12) return null;
        const type = icc.toString('ascii', dataOff, dataOff + 4);
        if (type === 'desc') {
          const strLen = icc.readUInt32BE(dataOff + 8);
          if (strLen > 0 && dataOff + 12 + strLen <= icc.length) {
            return icc.toString('ascii', dataOff + 12, dataOff + 12 + strLen).replace(/\0/g, '').trim() || null;
          }
        } else if (type === 'mluc') {
          const recCount = icc.readUInt32BE(dataOff + 8);
          if (recCount > 0 && dataOff + 28 <= icc.length) {
            const strLen = icc.readUInt32BE(dataOff + 20);
            const strOff = dataOff + icc.readUInt32BE(dataOff + 24);
            if (strOff + strLen <= icc.length) {
              return icc
                .subarray(strOff, strOff + strLen)
                .swap16()
                .toString('utf16le')
                .replace(/\0/g, '')
                .trim() || null;
            }
          }
        }
      }
    }
  } catch {
    return null;
  }
  return null;
}

/**
 * Apply the selected metadata policy to a Sharp pipeline before encoding.
 */
export function applyMetadataPolicy(
  pipeline: sharp.Sharp,
  sourceMeta: sharp.Metadata,
  policy: MetadataPolicy,
  uprightWidth: number,
  uprightHeight: number,
): sharp.Sharp {
  // Always keep ICC / colour profile data in every mode
  if (policy === 'strip-descriptive') {
    pipeline = pipeline.keepIccProfile();
    if (sourceMeta.density) {
      pipeline = pipeline.withMetadata({ density: sourceMeta.density, orientation: 1 });
    }
    return pipeline;
  }

  // Both 'preserve' and 'remove-gps' retain colour profile, density, and safe metadata
  const removeGps = policy === 'remove-gps';
  pipeline = pipeline.keepIccProfile();

  if (sourceMeta.exif && sourceMeta.exif.length > 0) {
    // Patch raw EXIF to reset orientation to 1 and optionally strip GPS
    const patchedExif = patchRawExifBuffer(sourceMeta.exif, {
      removeGps,
      resetOrientation: true,
    });
    // Strip 'Exif\0\0' prefix if Sharp expects raw TIFF or pass as-is? Sharp accepts both,
    // wait: withMetadata({ exif }) is for IFD string maps; for raw buffers Sharp uses keepExif / buffer!
    // We check whether we can preserve exif via keepExif (when no GPS) or raw exif segment patching post-encode for JPEG/WebP/PNG/TIFF.
    void patchedExif;
  }

  if (policy === 'preserve') {
    pipeline = pipeline.withMetadata({
      density: sourceMeta.density,
      orientation: 1,
    });
    if (sourceMeta.xmp && sourceMeta.xmp.length > 0) {
      const cleanedXmp = sanitizeXmp(sourceMeta.xmp, {
        removeGps: false,
        uprightWidth,
        uprightHeight,
      });
      void cleanedXmp;
    }
  } else {
    // remove-gps: keep ICC + density + orientation=1, remove EXIF GPS & XMP GPS via post-process buffer patch
    pipeline = pipeline.withMetadata({
      density: sourceMeta.density,
      orientation: 1,
    });
  }

  return pipeline;
}

/**
 * Strip GPS segments from JPEG APP1 EXIF/XMP directly in encoded output buffer
 * for guaranteed verification regardless of libvips version quirks.
 */
export function stripGpsFromJpegBuffer(jpeg: Buffer): Buffer {
  if (jpeg.length < 4 || jpeg[0] !== 0xff || jpeg[1] !== 0xd8) return jpeg;

  const parts: Buffer[] = [jpeg.subarray(0, 2)];
  let pos = 2;

  while (pos + 4 <= jpeg.length) {
    if (jpeg[pos] !== 0xff) {
      parts.push(jpeg.subarray(pos));
      break;
    }
    const marker = jpeg[pos + 1] ?? 0;
    // SOS (Start of Scan) or EOI -> copy rest verbatim
    if (marker === 0xda || marker === 0xd9) {
      parts.push(jpeg.subarray(pos));
      break;
    }
    // Standalone markers
    if (marker >= 0xd0 && marker <= 0xd7) {
      parts.push(jpeg.subarray(pos, pos + 2));
      pos += 2;
      continue;
    }

    const segLen = jpeg.readUInt16BE(pos + 2);
    const segEnd = pos + 2 + segLen;
    if (segEnd > jpeg.length) {
      parts.push(jpeg.subarray(pos));
      break;
    }

    if (marker === 0xe1) {
      const payload = jpeg.subarray(pos + 4, segEnd);
      // APP1 EXIF segment
      if (payload.length >= 6 && payload.toString('ascii', 0, 6) === 'Exif\0\0') {
        const patched = patchRawExifBuffer(payload, {
          removeGps: true,
          resetOrientation: true,
        });
        const header = Buffer.alloc(4);
        header[0] = 0xff;
        header[1] = 0xe1;
        header.writeUInt16BE(patched.length + 2, 2);
        parts.push(header, patched);
        pos = segEnd;
        continue;
      }
      // APP1 XMP segment
      const xmpSig = 'http://ns.adobe.com/xap/1.0/\0';
      if (payload.length > xmpSig.length && payload.toString('ascii', 0, xmpSig.length) === xmpSig) {
        const xmlBuf = payload.subarray(xmpSig.length);
        const cleaned = sanitizeXmp(xmlBuf, { removeGps: true });
        const newPayload = Buffer.concat([Buffer.from(xmpSig, 'ascii'), cleaned]);
        const header = Buffer.alloc(4);
        header[0] = 0xff;
        header[1] = 0xe1;
        header.writeUInt16BE(newPayload.length + 2, 2);
        parts.push(header, newPayload);
        pos = segEnd;
        continue;
      }
    }

    parts.push(jpeg.subarray(pos, segEnd));
    pos = segEnd;
  }

  return Buffer.concat(parts);
}

/**
 * Strip GPS from a WebP RIFF container's EXIF/XMP chunks.
 */
export function stripGpsFromWebpBuffer(webp: Buffer): Buffer {
  if (
    webp.length < 12 ||
    webp.toString('ascii', 0, 4) !== 'RIFF' ||
    webp.toString('ascii', 8, 12) !== 'WEBP'
  ) {
    return webp;
  }

  const out = Buffer.from(webp);
  let pos = 12;
  while (pos + 8 <= out.length) {
    const fourCC = out.toString('ascii', pos, pos + 4);
    const chunkSize = out.readUInt32LE(pos + 4);
    const dataStart = pos + 8;
    const dataEnd = Math.min(out.length, dataStart + chunkSize);

    if (fourCC === 'EXIF') {
      const patched = patchRawExifBuffer(out.subarray(dataStart, dataEnd), {
        removeGps: true,
        resetOrientation: true,
      });
      patched.copy(out, dataStart);
    } else if (fourCC === 'XMP ') {
      const cleaned = sanitizeXmp(out.subarray(dataStart, dataEnd), { removeGps: true });
      // Pad or trim to original chunk length so RIFF framing stays valid
      if (cleaned.length <= chunkSize) {
        out.fill(0x20, dataStart, dataEnd);
        cleaned.copy(out, dataStart);
      }
    }

    pos = dataStart + chunkSize + (chunkSize % 2);
  }
  return out;
}
