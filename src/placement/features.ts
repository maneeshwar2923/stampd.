import type { RgbaBitmap } from '../imaging/proxy';
import { SCORING_CONFIG } from '../shared/defaults';
import { clamp01 } from '../shared/geometry';

export interface ProxyFeatures {
  width: number;
  height: number;
  /** Linear luminance in [0, 1], length = w * h */
  lum: Float32Array;
  /** Integral image of linear luminance, length = (w + 1) * (h + 1) */
  lumInt: Float64Array;
  /** Integral image of squared luminance, length = (w + 1) * (h + 1) */
  lumSqInt: Float64Array;
  /** Integral image of binary Sobel edge pixels (> threshold), length = (w + 1) * (h + 1) */
  edgeInt: Float64Array;
  /** Integral image of normalized multiscale saliency [0, 1], length = (w + 1) * (h + 1) */
  salInt: Float64Array;
  isConstant: boolean;
  isTiny: boolean;
}

/**
 * Convert sRGB channel [0..255] to linear light [0..1] (IEC 61966-2-1).
 */
const SRGB_TO_LINEAR_LUT = new Float32Array(256);
for (let i = 0; i < 256; i++) {
  const c = i / 255;
  SRGB_TO_LINEAR_LUT[i] = c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4);
}

export function srgbToLinear(byteVal: number): number {
  const idx = byteVal < 0 ? 0 : byteVal > 255 ? 255 : byteVal | 0;
  return SRGB_TO_LINEAR_LUT[idx] ?? 0;
}

export function computeLinearLuminance(r: number, g: number, b: number): number {
  return 0.2126 * srgbToLinear(r) + 0.7152 * srgbToLinear(g) + 0.0722 * srgbToLinear(b);
}

/**
 * WCAG relative luminance contrast ratio: (lighter + 0.05) / (darker + 0.05)
 */
export function contrastRatio(lumA: number, lumB: number): number {
  const l1 = Math.max(lumA, lumB);
  const l2 = Math.min(lumA, lumB);
  return (l1 + 0.05) / (l2 + 0.05);
}

/**
 * Build an integral image (summed-area table) of dimensions (w+1) x (h+1).
 */
export function buildIntegralImage(src: Float32Array | Uint8Array, w: number, h: number): Float64Array {
  const iw = w + 1;
  const out = new Float64Array(iw * (h + 1));
  for (let y = 0; y < h; y++) {
    let rowSum = 0;
    const srcRow = y * w;
    const prevRow = y * iw;
    const curRow = (y + 1) * iw;
    for (let x = 0; x < w; x++) {
      rowSum += src[srcRow + x] ?? 0;
      out[curRow + x + 1] = (out[prevRow + x + 1] ?? 0) + rowSum;
    }
  }
  return out;
}

/**
 * Query rectangular sum from integral image for inclusive-min, exclusive-max [x0, y0, x1, y1).
 */
export function queryIntegralSum(
  sat: Float64Array,
  w: number,
  h: number,
  x0: number,
  y0: number,
  x1: number,
  y1: number,
): number {
  const cx0 = x0 < 0 ? 0 : x0 > w ? w : x0 | 0;
  const cy0 = y0 < 0 ? 0 : y0 > h ? h : y0 | 0;
  const cx1 = x1 < cx0 ? cx0 : x1 > w ? w : x1 | 0;
  const cy1 = y1 < cy0 ? cy0 : y1 > h ? h : y1 | 0;
  const iw = w + 1;
  return (
    (sat[cy1 * iw + cx1] ?? 0) -
    (sat[cy0 * iw + cx1] ?? 0) -
    (sat[cy1 * iw + cx0] ?? 0) +
    (sat[cy0 * iw + cx0] ?? 0)
  );
}

/**
 * Compute full feature maps and integral images from an upright sRGB analysis proxy.
 */
export function extractProxyFeatures(
  proxy: RgbaBitmap,
  edgeThreshold = SCORING_CONFIG.sobelEdgeThreshold,
): ProxyFeatures {
  const { width: w, height: h, data } = proxy;
  const count = w * h;
  const lum = new Float32Array(count);
  const lumSq = new Float32Array(count);

  let minLum = 1;
  let maxLum = 0;

  for (let i = 0; i < count; i++) {
    const off = i * 4;
    const y = computeLinearLuminance(data[off] ?? 0, data[off + 1] ?? 0, data[off + 2] ?? 0);
    lum[i] = y;
    lumSq[i] = y * y;
    if (y < minLum) minLum = y;
    if (y > maxLum) maxLum = y;
  }

  const isConstant = maxLum - minLum < 1e-4;
  const isTiny = w < 16 || h < 16;

  // Sobel edge magnitude -> binary edge map (> edgeThreshold)
  const edges = new Uint8Array(count);
  if (w >= 3 && h >= 3 && !isConstant) {
    // Normalize Sobel by max theoretical gradient (4.0)
    const normFactor = 1 / 4.0;
    for (let y = 1; y < h - 1; y++) {
      const r0 = (y - 1) * w;
      const r1 = y * w;
      const r2 = (y + 1) * w;
      for (let x = 1; x < w - 1; x++) {
        const tl = lum[r0 + x - 1] ?? 0;
        const tc = lum[r0 + x] ?? 0;
        const tr = lum[r0 + x + 1] ?? 0;
        const ml = lum[r1 + x - 1] ?? 0;
        const mr = lum[r1 + x + 1] ?? 0;
        const bl = lum[r2 + x - 1] ?? 0;
        const bc = lum[r2 + x] ?? 0;
        const br = lum[r2 + x + 1] ?? 0;

        const gx = -tl + tr - 2 * ml + 2 * mr - bl + br;
        const gy = -tl - 2 * tc - tr + bl + 2 * bc + br;
        const mag = Math.hypot(gx, gy) * normFactor;
        edges[r1 + x] = mag > edgeThreshold ? 1 : 0;
      }
    }
  }

  const lumInt = buildIntegralImage(lum, w, h);
  const lumSqInt = buildIntegralImage(lumSq, w, h);
  const edgeInt = buildIntegralImage(edges, w, h);

  // Multiscale luminance-difference saliency (normalized to [0, 1])
  const sal = new Float32Array(count);
  if (!isConstant && w >= 4 && h >= 4) {
    const rSmall = Math.max(2, Math.round(Math.min(w, h) * 0.025));
    const rMed = Math.max(4, Math.round(Math.min(w, h) * 0.08));
    const rLarge = Math.max(8, Math.round(Math.min(w, h) * 0.20));
    let maxSal = 0;

    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        const p = lum[y * w + x] ?? 0;

        const mSmall = rectMean(lumInt, w, h, x - rSmall, y - rSmall, x + rSmall + 1, y + rSmall + 1);
        const mMed = rectMean(lumInt, w, h, x - rMed, y - rMed, x + rMed + 1, y + rMed + 1);
        const mLarge = rectMean(lumInt, w, h, x - rLarge, y - rLarge, x + rLarge + 1, y + rLarge + 1);

        const s = Math.abs(p - mSmall) * 0.5 + Math.abs(mSmall - mMed) * 0.3 + Math.abs(mMed - mLarge) * 0.2;
        sal[y * w + x] = s;
        if (s > maxSal) maxSal = s;
      }
    }

    if (maxSal > 1e-6) {
      for (let i = 0; i < count; i++) {
        sal[i] = clamp01((sal[i] ?? 0) / maxSal);
      }
    }
  }

  const salInt = buildIntegralImage(sal, w, h);

  return {
    width: w,
    height: h,
    lum,
    lumInt,
    lumSqInt,
    edgeInt,
    salInt,
    isConstant,
    isTiny,
  };
}

function rectMean(
  sat: Float64Array,
  w: number,
  h: number,
  x0: number,
  y0: number,
  x1: number,
  y1: number,
): number {
  const cx0 = x0 < 0 ? 0 : x0 > w ? w : x0 | 0;
  const cy0 = y0 < 0 ? 0 : y0 > h ? h : y0 | 0;
  const cx1 = x1 < cx0 ? cx0 : x1 > w ? w : x1 | 0;
  const cy1 = y1 < cy0 ? cy0 : y1 > h ? h : y1 | 0;
  const area = (cx1 - cx0) * (cy1 - cy0);
  if (area <= 0) return 0;
  return queryIntegralSum(sat, w, h, cx0, cy0, cx1, cy1) / area;
}

export interface RectStats {
  edgeDensity: number;
  localStdDev: number;
  meanLuminance: number;
  meanSaliency: number;
  surroundEdgeDensity: number;
}

/**
 * Rapid O(1) rectangular statistics query using integral images.
 */
export function computeRectStats(
  features: ProxyFeatures,
  x: number,
  y: number,
  w: number,
  h: number,
  surroundBandPx = 4,
): RectStats {
  const x0 = Math.max(0, Math.floor(x));
  const y0 = Math.max(0, Math.floor(y));
  const x1 = Math.min(features.width, Math.ceil(x + w));
  const y1 = Math.min(features.height, Math.ceil(y + h));
  const area = Math.max(1, (x1 - x0) * (y1 - y0));

  const sumLum = queryIntegralSum(features.lumInt, features.width, features.height, x0, y0, x1, y1);
  const sumLumSq = queryIntegralSum(features.lumSqInt, features.width, features.height, x0, y0, x1, y1);
  const sumEdge = queryIntegralSum(features.edgeInt, features.width, features.height, x0, y0, x1, y1);
  const sumSal = queryIntegralSum(features.salInt, features.width, features.height, x0, y0, x1, y1);

  const meanLum = sumLum / area;
  const variance = Math.max(0, sumLumSq / area - meanLum * meanLum);
  const stdDev = Math.sqrt(variance);

  // Surrounding narrow band edge density (distracting nearby edges)
  const bx0 = Math.max(0, x0 - surroundBandPx);
  const by0 = Math.max(0, y0 - surroundBandPx);
  const bx1 = Math.min(features.width, x1 + surroundBandPx);
  const by1 = Math.min(features.height, y1 + surroundBandPx);
  const outerArea = Math.max(1, (bx1 - bx0) * (by1 - by0));
  const bandArea = Math.max(1, outerArea - area);
  const outerEdgeSum = queryIntegralSum(features.edgeInt, features.width, features.height, bx0, by0, bx1, by1);
  const bandEdgeDensity = clamp01((outerEdgeSum - sumEdge) / bandArea);

  return {
    edgeDensity: clamp01(sumEdge / area),
    localStdDev: stdDev,
    meanLuminance: clamp01(meanLum),
    meanSaliency: clamp01(sumSal / area),
    surroundEdgeDensity: bandEdgeDensity,
  };
}
