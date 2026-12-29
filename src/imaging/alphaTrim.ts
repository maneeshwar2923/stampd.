import sharp from 'sharp';
import type { TrimBox } from '../shared/types';
import { sanitizeSvg } from './fileType';

/**
 * Compute exact raster alpha trim box from raw pixel buffer.
 * - Uses ALL pixels with alpha > 0 (preserves faint alpha=1, shadows, antialiasing, detached marks).
 * - Inclusive min (left, top), exclusive max (right, bottom).
 * - Rejects fully transparent images (returns null).
 * - For opaque images (no alpha channel or all alpha === 255), returns full canvas box.
 */
export function computeTrimBoxFromRaw(
  data: Buffer | Uint8Array,
  width: number,
  height: number,
  channels: number,
): { trimBox: TrimBox | null; hasAnyTransparency: boolean; isOpaque: boolean } {
  if (width <= 0 || height <= 0) {
    return { trimBox: null, hasAnyTransparency: false, isOpaque: false };
  }

  // No alpha channel (RGB / grayscale) -> fully opaque
  if (channels < 4 && channels !== 2) {
    return {
      trimBox: { left: 0, top: 0, right: width, bottom: height, width, height },
      hasAnyTransparency: false,
      isOpaque: true,
    };
  }

  const alphaOffset = channels - 1;
  let minX = width;
  let minY = height;
  let maxX = -1;
  let maxY = -1;
  let hasAnyTransparency = false;

  for (let y = 0; y < height; y++) {
    const rowStart = y * width * channels;
    for (let x = 0; x < width; x++) {
      const a = data[rowStart + x * channels + alphaOffset] ?? 0;
      if (a > 0) {
        if (x < minX) minX = x;
        if (y < minY) minY = y;
        if (x > maxX) maxX = x;
        if (y > maxY) maxY = y;
      }
      if (a < 255) {
        hasAnyTransparency = true;
      }
    }
  }

  if (maxX < minX || maxY < minY) {
    // Fully transparent
    return { trimBox: null, hasAnyTransparency: true, isOpaque: false };
  }

  const left = minX;
  const top = minY;
  const right = maxX + 1; // exclusive
  const bottom = maxY + 1; // exclusive

  return {
    trimBox: {
      left,
      top,
      right,
      bottom,
      width: right - left,
      height: bottom - top,
    },
    hasAnyTransparency,
    isOpaque: !hasAnyTransparency,
  };
}

/**
 * Inspect an image buffer or file and compute its exact upright alpha trim box.
 */
export async function measureLogoTrimBox(input: Buffer | string): Promise<{
  originalWidth: number;
  originalHeight: number;
  trimBox: TrimBox;
  hasAlpha: boolean;
  isOpaque: boolean;
  isSvg: boolean;
  svgViewBox?: { minX: number; minY: number; width: number; height: number };
  hasMissingFonts?: boolean;
}> {
  // Check if input is SVG buffer
  if (Buffer.isBuffer(input)) {
    const head = input.toString('utf8', 0, Math.min(input.length, 512)).trimStart();
    if (head.startsWith('<svg') || head.startsWith('<?xml') || head.startsWith('<!--')) {
      return measureSvgTrimBox(input);
    }
  }

  const base = sharp(input, { failOn: 'error', limitInputPixels: false }).rotate();
  const meta = await base.metadata();
  const width = meta.width ?? 0;
  const height = meta.height ?? 0;

  if (width <= 0 || height <= 0) {
    throw new Error('Invalid logo dimensions.');
  }

  const hasAlphaChannel = Boolean(meta.hasAlpha);
  if (!hasAlphaChannel) {
    return {
      originalWidth: width,
      originalHeight: height,
      trimBox: { left: 0, top: 0, right: width, bottom: height, width, height },
      hasAlpha: false,
      isOpaque: true,
      isSvg: false,
    };
  }

  const { data, info } = await base.raw().toBuffer({ resolveWithObject: true });
  const result = computeTrimBoxFromRaw(data, info.width, info.height, info.channels);

  if (!result.trimBox) {
    throw new Error('Logo image is fully transparent (no visible pixels).');
  }

  return {
    originalWidth: info.width,
    originalHeight: info.height,
    trimBox: result.trimBox,
    hasAlpha: result.hasAnyTransparency,
    isOpaque: result.isOpaque,
    isSvg: false,
  };
}

/**
 * Compute SVG trimmed vector bounds via alpha probe and map back to viewBox coordinates.
 */
export async function measureSvgTrimBox(svgBuffer: Buffer): Promise<{
  originalWidth: number;
  originalHeight: number;
  trimBox: TrimBox;
  hasAlpha: boolean;
  isOpaque: boolean;
  isSvg: boolean;
  svgViewBox: { minX: number; minY: number; width: number; height: number };
  hasMissingFonts: boolean;
}> {
  const sanitized = sanitizeSvg(svgBuffer);
  if (!sanitized.safe || !sanitized.sanitized || !sanitized.viewBox) {
    throw new Error(`Invalid or unsafe SVG: ${sanitized.errors.join(' ')}`);
  }

  const vb = sanitized.viewBox;
  // Probe at up to 1024px long edge
  const probeLongEdge = 1024;
  const scale = probeLongEdge / Math.max(vb.width, vb.height);
  const probeW = Math.max(1, Math.round(vb.width * scale));
  const probeH = Math.max(1, Math.round(vb.height * scale));

  const { data, info } = await sharp(Buffer.from(sanitized.sanitized, 'utf8'), {
    density: Math.max(72, Math.min(600, Math.round(72 * scale))),
  })
    .resize(probeW, probeH, { fit: 'fill' })
    .ensureAlpha()
    .raw()
    .toBuffer({ resolveWithObject: true });

  const probe = computeTrimBoxFromRaw(data, info.width, info.height, info.channels);
  if (!probe.trimBox) {
    throw new Error('SVG logo is fully transparent (no visible pixels).');
  }

  // Map probe coordinates back to viewBox integer coordinates
  const sx = vb.width / info.width;
  const sy = vb.height / info.height;
  const left = Math.max(0, Math.floor(probe.trimBox.left * sx));
  const top = Math.max(0, Math.floor(probe.trimBox.top * sy));
  const right = Math.min(Math.ceil(vb.width), Math.ceil(probe.trimBox.right * sx));
  const bottom = Math.min(Math.ceil(vb.height), Math.ceil(probe.trimBox.bottom * sy));

  return {
    originalWidth: Math.round(vb.width),
    originalHeight: Math.round(vb.height),
    trimBox: {
      left,
      top,
      right,
      bottom,
      width: Math.max(1, right - left),
      height: Math.max(1, bottom - top),
    },
    hasAlpha: probe.hasAnyTransparency,
    isOpaque: probe.isOpaque,
    isSvg: true,
    svgViewBox: vb,
    hasMissingFonts: Boolean(sanitized.hasMissingFonts),
  };
}

/**
 * Rewrite an SVG root viewBox to the trimmed sub-region so it renders crisply at export density
 * without clipping or rasterization loss.
 */
export function rewriteSvgViewBox(
  sanitizedSvg: string,
  originalVb: { minX: number; minY: number; width: number; height: number },
  trimBox: TrimBox,
): string {
  const newMinX = originalVb.minX + trimBox.left;
  const newMinY = originalVb.minY + trimBox.top;
  const newVb = `${newMinX} ${newMinY} ${trimBox.width} ${trimBox.height}`;

  return sanitizedSvg.replace(/<svg\b([^>]*)>/i, (_full, attrs: string) => {
    let cleaned = attrs
      .replace(/\s*viewBox\s*=\s*["'][^"']*["']/gi, '')
      .replace(/\s*width\s*=\s*["'][^"']*["']/gi, '')
      .replace(/\s*height\s*=\s*["'][^"']*["']/gi, '');
    cleaned += ` viewBox="${newVb}" width="${trimBox.width}" height="${trimBox.height}"`;
    return `<svg${cleaned}>`;
  });
}
