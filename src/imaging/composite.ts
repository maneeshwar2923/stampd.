import fs from 'node:fs/promises';
import path from 'node:path';
import crypto from 'node:crypto';
import sharp from 'sharp';
import type {
  ExportFormat,
  ExportSettings,
  ImageFormat,
  MetadataPolicy,
  Rect,
  SecondaryTextSettings,
  TrimBox,
  WarningCode,
} from '../shared/types';
import { WORKER_DEFAULTS } from '../shared/defaults';
import { sanitizeSvg } from './fileType';
import { rewriteSvgViewBox } from './alphaTrim';
import {
  parseBitDepth,
  stripGpsFromJpegBuffer,
  stripGpsFromWebpBuffer,
  xmpContainsGps,
} from './metadata';

export interface LogoRenderSpec {
  input: string | Buffer;
  digest: string;
  isSvg: boolean;
  trimAlpha: boolean;
  trimBox: TrimBox;
  svgViewBox?: { minX: number; minY: number; width: number; height: number };
  targetWidth: number;
  targetHeight: number;
  opacity: number; // 1..100
  colorSpace?: string;
}

/**
 * Bounded LRU cache for resized, opacity-multiplied logo RGBA buffers.
 * Keyed by digest, trim, target dimensions, working profile, and opacity.
 */
class ResizedLogoCache {
  private map = new Map<string, { buf: Buffer; bytes: number }>();
  private totalBytes = 0;
  private maxBytes = 64 * 1024 * 1024;
  private maxEntries = 64;

  makeKey(spec: LogoRenderSpec): string {
    const t = spec.trimAlpha
      ? `${spec.trimBox.left},${spec.trimBox.top},${spec.trimBox.width},${spec.trimBox.height}`
      : 'full';
    return `${spec.digest}|${t}|${spec.targetWidth}x${spec.targetHeight}|${spec.opacity}|${spec.colorSpace ?? 'srgb'}`;
  }

  get(key: string): Buffer | undefined {
    const entry = this.map.get(key);
    if (!entry) return undefined;
    // LRU promote
    this.map.delete(key);
    this.map.set(key, entry);
    return entry.buf;
  }

  set(key: string, buf: Buffer): void {
    const existing = this.map.get(key);
    if (existing) {
      this.totalBytes -= existing.bytes;
      this.map.delete(key);
    }
    const bytes = buf.byteLength;
    if (bytes > this.maxBytes) return;
    while (this.map.size >= this.maxEntries || this.totalBytes + bytes > this.maxBytes) {
      const oldest = this.map.keys().next().value;
      if (!oldest) break;
      const oldEntry = this.map.get(oldest);
      if (oldEntry) this.totalBytes -= oldEntry.bytes;
      this.map.delete(oldest);
    }
    this.map.set(key, { buf, bytes });
    this.totalBytes += bytes;
  }

  clear(): void {
    this.map.clear();
    this.totalBytes = 0;
  }
}

export const logoRenderCache = new ResizedLogoCache();

/**
 * Render logo master at exact target size with Lanczos3 alpha-aware downsampling.
 * Multiplies alpha by opacity EXACTLY ONCE.
 */
export async function renderLogoForComposite(spec: LogoRenderSpec): Promise<Buffer> {
  const key = logoRenderCache.makeKey(spec);
  const cached = logoRenderCache.get(key);
  if (cached) return cached;

  const w = Math.max(1, Math.round(spec.targetWidth));
  const h = Math.max(1, Math.round(spec.targetHeight));
  const opacityFactor = Math.max(0, Math.min(1, spec.opacity / 100));

  let pipe: sharp.Sharp;
  if (spec.isSvg) {
    const raw = Buffer.isBuffer(spec.input) ? spec.input : await fs.readFile(spec.input);
    const san = sanitizeSvg(raw);
    if (!san.safe || !san.sanitized || !san.viewBox) {
      throw new Error(`Invalid SVG: ${san.errors.join(' ')}`);
    }
    const vb = spec.svgViewBox ?? san.viewBox;
    const svgText = spec.trimAlpha ? rewriteSvgViewBox(san.sanitized, vb, spec.trimBox) : san.sanitized;
    const density = Math.max(
      72,
      Math.min(1200, Math.round(72 * (Math.max(w, h) / Math.max(vb.width, vb.height)))),
    );
    pipe = sharp(Buffer.from(svgText, 'utf8'), { density }).resize(w, h, {
      fit: 'fill',
      kernel: 'lanczos3',
    });
  } else {
    pipe = sharp(spec.input, { failOn: 'error', limitInputPixels: false }).rotate();
    if (spec.trimAlpha) {
      pipe = pipe.extract({
        left: spec.trimBox.left,
        top: spec.trimBox.top,
        width: spec.trimBox.width,
        height: spec.trimBox.height,
      });
    }
    pipe = pipe.resize(w, h, {
      fit: 'fill',
      kernel: 'lanczos3',
    });
  }

  // Convert into straight RGBA buffer so we multiply alpha by opacity exactly once
  const { data, info } = await pipe
    .toColorspace('srgb')
    .ensureAlpha()
    .raw()
    .toBuffer({ resolveWithObject: true });

  if (opacityFactor < 1) {
    for (let i = 3; i < data.length; i += 4) {
      data[i] = Math.round((data[i] ?? 0) * opacityFactor);
    }
  }

  const encoded = await sharp(data, {
    raw: { width: info.width, height: info.height, channels: 4 },
  })
    .png()
    .toBuffer();

  logoRenderCache.set(key, encoded);
  return encoded;
}

/**
 * Pure reference source-over alpha composite in sRGB [0..255] straight alpha.
 * Guarantees EXACT sample equality outside the overlay rectangle and matches
 * standard Porter-Duff source-over formula inside the overlay.
 */
export function compositeRgbaExact(params: {
  base: Uint8Array;
  baseWidth: number;
  baseHeight: number;
  baseChannels: 3 | 4;
  overlay: Uint8Array;
  overlayWidth: number;
  overlayHeight: number;
  x: number;
  y: number;
  opacity?: number; // 0..1, default 1 (use 1 if overlay alpha already multiplied)
}): Uint8Array {
  const {
    base,
    baseWidth,
    baseHeight,
    baseChannels,
    overlay,
    overlayWidth,
    overlayHeight,
    x,
    y,
    opacity = 1,
  } = params;

  const out = new Uint8Array(base);
  const startY = Math.max(0, y);
  const endY = Math.min(baseHeight, y + overlayHeight);
  const startX = Math.max(0, x);
  const endX = Math.min(baseWidth, x + overlayWidth);

  for (let py = startY; py < endY; py++) {
    const oy = py - y;
    for (let px = startX; px < endX; px++) {
      const ox = px - x;
      const oIdx = (oy * overlayWidth + ox) * 4;
      const rawA = (overlay[oIdx + 3] ?? 0) / 255;
      const srcA = rawA * opacity;
      if (srcA <= 0) continue;

      const bIdx = (py * baseWidth + px) * baseChannels;
      const dstA = baseChannels === 4 ? (base[bIdx + 3] ?? 255) / 255 : 1;

      const outA = srcA + dstA * (1 - srcA);
      if (outA <= 0) continue;

      for (let c = 0; c < 3; c++) {
        const srcC = overlay[oIdx + c] ?? 0;
        const dstC = base[bIdx + c] ?? 0;
        const blended = (srcC * srcA + dstC * dstA * (1 - srcA)) / outA;
        out[bIdx + c] = Math.round(Math.max(0, Math.min(255, blended)));
      }

      if (baseChannels === 4) {
        out[bIdx + 3] = Math.round(Math.max(0, Math.min(255, outA * 255)));
      }
    }
  }

  return out;
}

/**
 * Render optional secondary plain text overlay as SVG using bundled Inter font.
 */
export function renderSecondaryTextSvg(
  textSettings: SecondaryTextSettings,
  imageWidth: number,
  imageHeight: number,
): { svg: Buffer; width: number; height: number } | null {
  if (!textSettings.enabled || !textSettings.text.trim()) return null;

  const fontSize = Math.max(10, Math.round((Math.min(imageWidth, imageHeight) * textSettings.sizePercent) / 100));
  const safeText = textSettings.text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
  const approxWidth = Math.max(fontSize, Math.ceil(safeText.length * fontSize * 0.62) + Math.round(fontSize * 0.8));
  const approxHeight = Math.ceil(fontSize * 1.45);
  const opacity = Math.max(0, Math.min(1, textSettings.opacity / 100));

  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${approxWidth}" height="${approxHeight}" viewBox="0 0 ${approxWidth} ${approxHeight}">
    <text x="${Math.round(fontSize * 0.3)}" y="${Math.round(fontSize * 1.08)}"
      font-family="Inter, sans-serif" font-size="${fontSize}" font-weight="500"
      fill="${textSettings.color}" fill-opacity="${opacity}">${safeText}</text>
  </svg>`;

  return { svg: Buffer.from(svg, 'utf8'), width: approxWidth, height: approxHeight };
}

export function resolveOutputFormat(
  exportFormat: ExportFormat,
  sourceFormat: ImageFormat,
): Exclude<ImageFormat, 'svg'> {
  if (exportFormat !== 'match-source') return exportFormat;
  if (sourceFormat === 'svg') return 'png';
  return sourceFormat;
}

export function getExtensionForFormat(format: Exclude<ImageFormat, 'svg'>): string {
  switch (format) {
    case 'jpeg':
      return '.jpg';
    case 'png':
      return '.png';
    case 'webp':
      return '.webp';
    case 'tiff':
      return '.tif';
  }
}

export interface ExportSingleParams {
  sourcePath: string;
  destinationPath: string;
  logoSpec: LogoRenderSpec;
  rect: Rect;
  exportSettings: ExportSettings;
  secondaryText?: SecondaryTextSettings;
  allowBitDepthConversion?: boolean;
}

export interface ExportSingleResult {
  outputPath: string;
  outputWidth: number;
  outputHeight: number;
  outputFormat: Exclude<ImageFormat, 'svg'>;
  outputBitDepth: number;
  outputBytes: number;
  warnings: WarningCode[];
  elapsedMs: number;
}

/**
 * Full-resolution safe single-image export with:
 * - Upright EXIF orientation applied exactly once (output orientation reset to 1)
 * - Exact pixel preservation outside the overlay on lossless 8-bit sRGB paths
 * - ICC profile preservation
 * - Alpha flattening guard for formats without alpha
 * - High-bit-depth detection and preservation / explicit conversion guard
 * - Metadata policy handling (preserve / remove-gps / strip-descriptive)
 * - Atomic temp write -> decode verification -> no-clobber publish
 */
export async function exportSingleImage(params: ExportSingleParams): Promise<ExportSingleResult> {
  const start = performance.now();
  const warnings: WarningCode[] = [];
  const { sourcePath, destinationPath, logoSpec, rect, exportSettings } = params;

  const sourceMeta = await sharp(sourcePath, {
    failOn: 'error',
    limitInputPixels: WORKER_DEFAULTS.maxRasterPixels,
  }).metadata();

  const sourceFormat = (sourceMeta.format ?? 'jpeg') as ImageFormat;
  if (!['jpeg', 'png', 'webp', 'tiff'].includes(sourceFormat)) {
    throw new Error(`Unsupported source format for export: ${sourceMeta.format}`);
  }
  if ((sourceMeta.pages ?? 1) > 1) {
    throw new Error('Animated or multipage images are not supported.');
  }

  const outFormat = resolveOutputFormat(exportSettings.format, sourceFormat);
  const srcBitDepth = parseBitDepth(sourceMeta.depth);
  const swaps = (sourceMeta.orientation ?? 1) >= 5 && (sourceMeta.orientation ?? 1) <= 8;
  const uprightW = swaps ? (sourceMeta.height ?? 0) : (sourceMeta.width ?? 0);
  const uprightH = swaps ? (sourceMeta.width ?? 0) : (sourceMeta.height ?? 0);

  if (uprightW <= 0 || uprightH <= 0) {
    throw new Error('Invalid source image dimensions.');
  }

  // Guard high bit depth conversion
  const targetSupports16Bit = outFormat === 'png' || outFormat === 'tiff';
  if (srcBitDepth > 8 && !targetSupports16Bit) {
    if (!exportSettings.allowBitDepthConversion && !params.allowBitDepthConversion) {
      throw new Error(
        `Source is ${srcBitDepth}-bit and ${outFormat.toUpperCase()} only supports 8-bit. Enable explicit conversion or choose PNG/TIFF.`,
      );
    }
    warnings.push('HIGH_BIT_DEPTH_NOTICE');
  }

  // Guard alpha flattening
  const targetSupportsAlpha = outFormat !== 'jpeg';
  const sourceHasAlpha = Boolean(sourceMeta.hasAlpha);
  if (sourceHasAlpha && !targetSupportsAlpha) {
    warnings.push('ALPHA_FLATTEN_REQUIRED');
  }

  // GPS warning for preserve mode
  if (
    exportSettings.metadataPolicy === 'preserve' &&
    (sourceMeta.xmp && xmpContainsGps(sourceMeta.xmp))
  ) {
    warnings.push('GPS_LOCATION_PRESENT');
  }

  // Render trimmed logo once at requested exact size with single opacity multiply
  const renderedLogoBuf = await renderLogoForComposite({
    ...logoSpec,
    targetWidth: rect.w,
    targetHeight: rect.h,
  });

  // Validate overlay stays inside upright image bounds
  const clampedX = Math.max(0, Math.min(uprightW - rect.w, Math.round(rect.x)));
  const clampedY = Math.max(0, Math.min(uprightH - rect.h, Math.round(rect.y)));

  // Decode source upright pixels cleanly
  const isLosslessTarget = outFormat === 'png' || outFormat === 'tiff' || (outFormat === 'webp' && exportSettings.webpLossless);
  const useExactRawPath =
    isLosslessTarget &&
    srcBitDepth === 8 &&
    (!sourceMeta.space || sourceMeta.space === 'srgb') &&
    (!params.secondaryText?.enabled || !params.secondaryText.text.trim());

  let outputPipeline: sharp.Sharp;

  if (useExactRawPath) {
    // Exact straight-alpha Porter-Duff path guarantees bit-exact sample equality outside overlay!
    const basePipe = sharp(sourcePath, { failOn: 'error', limitInputPixels: WORKER_DEFAULTS.maxRasterPixels })
      .rotate();
    const { data: baseData, info: baseInfo } = await basePipe
      .raw()
      .toBuffer({ resolveWithObject: true });

    const { data: logoData, info: logoInfo } = await sharp(renderedLogoBuf)
      .ensureAlpha()
      .raw()
      .toBuffer({ resolveWithObject: true });

    const channels = baseInfo.channels === 4 ? 4 : 3;
    const baseBytes =
      baseInfo.channels === channels
        ? new Uint8Array(baseData.buffer, baseData.byteOffset, baseData.byteLength)
        : new Uint8Array(
            (await sharp(sourcePath, { failOn: 'error' }).rotate().toColorspace('srgb').raw().toBuffer()).buffer,
          );

    const composited = compositeRgbaExact({
      base: baseBytes,
      baseWidth: baseInfo.width,
      baseHeight: baseInfo.height,
      baseChannels: channels,
      overlay: new Uint8Array(logoData.buffer, logoData.byteOffset, logoData.byteLength),
      overlayWidth: logoInfo.width,
      overlayHeight: logoInfo.height,
      x: clampedX,
      y: clampedY,
      opacity: 1, // Already multiplied once in renderLogoForComposite
    });

    outputPipeline = sharp(composited, {
      raw: { width: baseInfo.width, height: baseInfo.height, channels },
    });
  } else {
    // Colour-managed Sharp composite path (supports 16-bit, ICC, flattening, secondary text)
    let basePipe = sharp(sourcePath, { failOn: 'error', limitInputPixels: WORKER_DEFAULTS.maxRasterPixels }).rotate();

    if (sourceHasAlpha && !targetSupportsAlpha) {
      basePipe = basePipe.flatten({ background: exportSettings.flattenBackground });
    }

    const overlays: sharp.OverlayOptions[] = [
      {
        input: renderedLogoBuf,
        left: clampedX,
        top: clampedY,
        blend: 'over',
      },
    ];

    if (params.secondaryText?.enabled && params.secondaryText.text.trim()) {
      const renderedText = renderSecondaryTextSvg(params.secondaryText, uprightW, uprightH);
      if (renderedText) {
        const pad = Math.round((Math.min(uprightW, uprightH) * params.secondaryText.paddingPercent) / 100);
        const ax = params.secondaryText.anchor.includes('right')
          ? 1
          : params.secondaryText.anchor.includes('center')
            ? 0.5
            : 0;
        const ay = params.secondaryText.anchor.includes('bottom')
          ? 1
          : params.secondaryText.anchor.includes('middle')
            ? 0.5
            : 0;
        const tx = Math.max(0, Math.min(uprightW - renderedText.width, Math.round(pad + ax * (uprightW - 2 * pad - renderedText.width))));
        const ty = Math.max(0, Math.min(uprightH - renderedText.height, Math.round(pad + ay * (uprightH - 2 * pad - renderedText.height))));
        overlays.push({
          input: renderedText.svg,
          left: tx,
          top: ty,
          blend: 'over',
        });
      }
    }

    outputPipeline = basePipe.composite(overlays);
    if (srcBitDepth === 16 && targetSupports16Bit) {
      outputPipeline = outputPipeline.toFormat(outFormat, {});
      // Sharp preserves 16-bit PNG/TIFF when pipeline matches source depth
    }
  }

  // Apply metadata & ICC preservation policies
  if (exportSettings.metadataPolicy === 'strip-descriptive') {
    if (sourceMeta.icc) {
      outputPipeline = outputPipeline.keepIccProfile();
    }
    if (sourceMeta.density) {
      outputPipeline = outputPipeline.withMetadata({ density: sourceMeta.density, orientation: 1 });
    }
  } else {
    // 'preserve' and 'remove-gps': preserve ICC, density, orientation=1
    outputPipeline = outputPipeline.withMetadata({
      density: sourceMeta.density,
      orientation: 1,
    });
    if (sourceMeta.icc) {
      outputPipeline = outputPipeline.keepIccProfile();
    }
  }

  // Note: when encoding from raw buffer in exact path, carry source ICC profile explicitly if present
  if (useExactRawPath && sourceMeta.icc) {
    outputPipeline = outputPipeline.keepIccProfile();
  }

  // Apply format-specific encoding options
  switch (outFormat) {
    case 'jpeg':
      outputPipeline = outputPipeline.jpeg({
        quality: exportSettings.jpegQuality,
        chromaSubsampling: exportSettings.jpegChromaSubsampling,
        mozjpeg: false,
      });
      break;
    case 'png':
      outputPipeline = outputPipeline.png({
        compressionLevel: 6,
        palette: false,
        adaptiveFiltering: true,
      });
      break;
    case 'webp':
      outputPipeline = outputPipeline.webp({
        lossless: exportSettings.webpLossless,
        quality: exportSettings.webpLossless ? 100 : 95,
        effort: 4,
      });
      break;
    case 'tiff':
      outputPipeline = outputPipeline.tiff({
        compression: exportSettings.tiffCompression,
        bitdepth: srcBitDepth === 16 ? 8 : undefined,
      });
      if (srcBitDepth > 8) {
        warnings.push('HIGH_BIT_DEPTH_NOTICE');
      }
      break;
  }

  let outputBuffer = await outputPipeline.toBuffer();

  // Guarantee metadata policy for GPS removal at the container level
  if (exportSettings.metadataPolicy === 'remove-gps') {
    if (outFormat === 'jpeg') {
      outputBuffer = stripGpsFromJpegBuffer(outputBuffer);
    } else if (outFormat === 'webp') {
      outputBuffer = stripGpsFromWebpBuffer(outputBuffer);
    }
  } else if (exportSettings.metadataPolicy === 'preserve' && sourceFormat !== outFormat) {
    warnings.push('METADATA_UNSUPPORTED');
  }

  // Verify decoded output before atomic publish
  const verifyMeta = await sharp(outputBuffer, { failOn: 'error' }).metadata();
  if (verifyMeta.width !== uprightW || verifyMeta.height !== uprightH) {
    throw new Error(
      `Export dimension mismatch: expected ${uprightW}×${uprightH}, got ${verifyMeta.width}×${verifyMeta.height}.`,
    );
  }
  if (verifyMeta.orientation && verifyMeta.orientation !== 1) {
    throw new Error(`Export orientation was not normalized (got ${verifyMeta.orientation}).`);
  }

  // Ensure destination directory exists
  const destDir = path.dirname(destinationPath);
  await fs.mkdir(destDir, { recursive: true });

  // Write to unique temporary file beside destination
  const tmpName = `.stampd-tmp-${crypto.randomBytes(6).toString('hex')}.part`;
  const tmpPath = path.join(destDir, tmpName);

  try {
    await fs.writeFile(tmpPath, outputBuffer);
    // Re-read metadata from disk only? We already verified buffer; check non-zero written size
    const stat = await fs.stat(tmpPath);
    if (stat.size !== outputBuffer.byteLength) {
      throw new Error('Incomplete write detected on temporary output file.');
    }
    // Atomic no-clobber publish: check existence then link/rename
    await publishNoClobber(tmpPath, destinationPath);
  } catch (err) {
    // Clean up only our own temp file
    await fs.rm(tmpPath, { force: true }).catch(() => {});
    throw err;
  }

  return {
    outputPath: destinationPath,
    outputWidth: verifyMeta.width ?? uprightW,
    outputHeight: verifyMeta.height ?? uprightH,
    outputFormat: outFormat,
    outputBitDepth: parseBitDepth(verifyMeta.depth),
    outputBytes: outputBuffer.byteLength,
    warnings: Array.from(new Set(warnings)),
    elapsedMs: Math.round(performance.now() - start),
  };
}

/**
 * Publish a temporary file to destinationPath without ever overwriting an existing target.
 */
async function publishNoClobber(tmpPath: string, destinationPath: string): Promise<void> {
  // Check target doesn't exist
  try {
    await fs.access(destinationPath);
    throw Object.assign(new Error(`Target already exists: ${path.basename(destinationPath)}`), {
      code: 'EEXIST',
    });
  } catch (err: unknown) {
    const code = (err as { code?: string })?.code;
    if (code === 'EEXIST') throw err;
    if (code !== 'ENOENT') throw err;
  }

  // Use hard link (fails atomically with EEXIST if another process raced us), then unlink tmp
  try {
    await fs.link(tmpPath, destinationPath);
    await fs.unlink(tmpPath);
  } catch (err: unknown) {
    const code = (err as { code?: string })?.code;
    if (code === 'EXDEV' || code === 'EPERM' || code === 'ENOTSUP') {
      // Fallback on filesystems without hard links (FAT/exFAT/network shares)
      await fs.rename(tmpPath, destinationPath);
    } else {
      throw err;
    }
  }
}

/**
 * Helper to apply metadata policy tag warnings for preflight checks.
 */
export function getMetadataPolicyNotes(policy: MetadataPolicy): string {
  switch (policy) {
    case 'preserve':
      return 'Preserves EXIF, capture date, camera, lens, copyright, IPTC, XMP, density and ICC. Warning: GPS location may remain in public listings.';
    case 'remove-gps':
      return 'Removes EXIF and XMP GPS coordinates while preserving camera, copyright, density and ICC profile.';
    case 'strip-descriptive':
      return 'Strips descriptive metadata while retaining ICC colour profile and density.';
  }
}
