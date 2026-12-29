import sharp from 'sharp';
import { sanitizeSvg } from './fileType';
import { rewriteSvgViewBox } from './alphaTrim';
import type { TrimBox } from '../shared/types';
import { SCORING_CONFIG } from '../shared/defaults';

export interface RgbaBitmap {
  width: number;
  height: number;
  /** Straight (non-premultiplied) RGBA Uint8Array, length = width * height * 4 */
  data: Uint8Array;
}

export interface AnalysisProxyResult {
  bitmap: RgbaBitmap;
  originalWidth: number;
  originalHeight: number;
  scaleX: number; // proxy px / original px
  scaleY: number;
}

/**
 * Build an upright sRGB analysis proxy with maximum long edge (default 1280 px).
 * Kept completely separate from the full-resolution export path.
 */
export async function buildAnalysisProxy(
  input: string | Buffer,
  maxLongEdge: number = SCORING_CONFIG.proxyMaxLongEdge,
): Promise<AnalysisProxyResult> {
  const base = sharp(input, { failOn: 'none', limitInputPixels: false }).rotate();
  const meta = await base.metadata();
  const swaps = (meta.orientation ?? 1) >= 5 && (meta.orientation ?? 1) <= 8;
  const originalWidth = swaps ? (meta.height ?? 1) : (meta.width ?? 1);
  const originalHeight = swaps ? (meta.width ?? 1) : (meta.height ?? 1);

  const scale = Math.min(1, maxLongEdge / Math.max(originalWidth, originalHeight));
  const targetW = Math.max(1, Math.round(originalWidth * scale));
  const targetH = Math.max(1, Math.round(originalHeight * scale));

  const { data, info } = await base
    .resize(targetW, targetH, {
      fit: 'fill',
      kernel: 'lanczos3',
      withoutEnlargement: true,
    })
    .toColorspace('srgb')
    .ensureAlpha()
    .raw()
    .toBuffer({ resolveWithObject: true });

  return {
    bitmap: {
      width: info.width,
      height: info.height,
      data: new Uint8Array(data.buffer, data.byteOffset, data.byteLength),
    },
    originalWidth,
    originalHeight,
    scaleX: info.width / originalWidth,
    scaleY: info.height / originalHeight,
  };
}

/**
 * Render a crop from the original full-resolution image for finalist verification
 * when small lettering may vanish in the proxy.
 */
export async function extractOriginalCrop(
  input: string | Buffer,
  rect: { x: number; y: number; w: number; h: number },
  maxEdge = 1024,
): Promise<RgbaBitmap> {
  let pipe = sharp(input, { failOn: 'none', limitInputPixels: false })
    .rotate()
    .extract({
      left: Math.max(0, Math.round(rect.x)),
      top: Math.max(0, Math.round(rect.y)),
      width: Math.max(1, Math.round(rect.w)),
      height: Math.max(1, Math.round(rect.h)),
    });

  if (Math.max(rect.w, rect.h) > maxEdge) {
    pipe = pipe.resize(maxEdge, maxEdge, { fit: 'inside', kernel: 'lanczos3' });
  }

  const { data, info } = await pipe
    .toColorspace('srgb')
    .ensureAlpha()
    .raw()
    .toBuffer({ resolveWithObject: true });

  return {
    width: info.width,
    height: info.height,
    data: new Uint8Array(data.buffer, data.byteOffset, data.byteLength),
  };
}

/**
 * Resize a trimmed logo into a straight RGBA bitmap for placement contrast analysis.
 */
export async function rasterizeLogoBitmap(params: {
  logoInput: string | Buffer;
  isSvg: boolean;
  trimAlpha: boolean;
  trimBox: TrimBox;
  svgViewBox?: { minX: number; minY: number; width: number; height: number };
  targetWidth: number;
  targetHeight: number;
}): Promise<RgbaBitmap> {
  const { logoInput, isSvg, trimAlpha, trimBox, svgViewBox, targetWidth, targetHeight } = params;
  const w = Math.max(1, Math.round(targetWidth));
  const h = Math.max(1, Math.round(targetHeight));

  let pipe: sharp.Sharp;

  if (isSvg) {
    const raw = Buffer.isBuffer(logoInput) ? logoInput : await import('node:fs/promises').then((fs) => fs.readFile(logoInput));
    const san = sanitizeSvg(raw);
    if (!san.safe || !san.sanitized || !san.viewBox) {
      throw new Error(`Unsafe SVG: ${san.errors.join(' ')}`);
    }
    const vb = svgViewBox ?? san.viewBox;
    const svgText = trimAlpha ? rewriteSvgViewBox(san.sanitized, vb, trimBox) : san.sanitized;
    const density = Math.max(
      72,
      Math.min(1200, Math.round(72 * (Math.max(w, h) / Math.max(vb.width, vb.height)))),
    );
    pipe = sharp(Buffer.from(svgText, 'utf8'), { density }).resize(w, h, {
      fit: 'fill',
      kernel: 'lanczos3',
    });
  } else {
    pipe = sharp(logoInput, { failOn: 'none', limitInputPixels: false }).rotate();
    if (trimAlpha) {
      pipe = pipe.extract({
        left: trimBox.left,
        top: trimBox.top,
        width: trimBox.width,
        height: trimBox.height,
      });
    }
    pipe = pipe.resize(w, h, {
      fit: 'fill',
      kernel: 'lanczos3',
    });
  }

  const { data, info } = await pipe
    .toColorspace('srgb')
    .ensureAlpha()
    .raw()
    .toBuffer({ resolveWithObject: true });

  return {
    width: info.width,
    height: info.height,
    data: new Uint8Array(data.buffer, data.byteOffset, data.byteLength),
  };
}
