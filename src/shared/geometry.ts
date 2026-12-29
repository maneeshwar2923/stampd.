import { ANCHOR_FRACTIONS } from './defaults';
import type {
  AnchorId,
  NormalizedPoint,
  NormalizedRect,
  Orientation,
  OrientationSettings,
  Rect,
  WarningCode,
} from './types';

/**
 * Compute upright dimensions after applying EXIF orientation (1..8).
 * Orientations 5, 6, 7, 8 swap width and height.
 */
export function getUprightDimensions(
  storedWidth: number,
  storedHeight: number,
  exifOrientation: number,
): { width: number; height: number } {
  const swaps = exifOrientation >= 5 && exifOrientation <= 8;
  return swaps
    ? { width: storedHeight, height: storedWidth }
    : { width: storedWidth, height: storedHeight };
}

/**
 * Classify orientation from visually upright dimensions W × H.
 * W > H is landscape, W < H is portrait, W === H is square.
 */
export function classifyOrientation(width: number, height: number): Orientation {
  if (width > height) return 'landscape';
  if (width < height) return 'portrait';
  return 'square';
}

export interface SizingResult {
  requestedWidth: number;
  effectiveWidth: number;
  effectiveHeight: number;
  paddingPx: number;
  maxAvailableWidth: number;
  maxAvailableHeight: number;
  warnings: WarningCode[];
  error?: string;
}

/**
 * Resolve logo dimensions and edge padding inside a W × H photograph.
 * Follows Section 3 of the specification exactly:
 * - width = round(W * pct / 100) or requested px
 * - height derived from source aspect ratio
 * - percentage padding = round(min(W, H) * pct / 100) on every edge
 * - caps raster enlargement at native visible width unless allowUpscale is true
 * - scales proportionally to fit available inset area if necessary
 * - rejects impossible padding where 2 * padding >= min(W, H)
 */
export function resolveLogoSizing(params: {
  imageWidth: number;
  imageHeight: number;
  logoWidth: number;
  logoHeight: number;
  isVector: boolean;
  settings: Pick<
    OrientationSettings,
    'widthValue' | 'widthUnit' | 'paddingValue' | 'paddingUnit' | 'allowUpscale'
  >;
}): SizingResult {
  const { imageWidth: W, imageHeight: H, logoWidth, logoHeight, isVector, settings } = params;
  const warnings: WarningCode[] = [];

  if (W <= 0 || H <= 0 || logoWidth <= 0 || logoHeight <= 0) {
    return {
      requestedWidth: 0,
      effectiveWidth: 0,
      effectiveHeight: 0,
      paddingPx: 0,
      maxAvailableWidth: 0,
      maxAvailableHeight: 0,
      warnings,
      error: 'Invalid image or logo dimensions.',
    };
  }

  const paddingPx =
    settings.paddingUnit === 'percent'
      ? Math.round((Math.min(W, H) * settings.paddingValue) / 100)
      : Math.round(settings.paddingValue);

  if (paddingPx < 0 || paddingPx * 2 >= W || paddingPx * 2 >= H) {
    return {
      requestedWidth: 0,
      effectiveWidth: 0,
      effectiveHeight: 0,
      paddingPx,
      maxAvailableWidth: Math.max(0, W - 2 * paddingPx),
      maxAvailableHeight: Math.max(0, H - 2 * paddingPx),
      warnings,
      error: `Impossible padding (${paddingPx} px on ${W} × ${H} frame).`,
    };
  }

  const maxAvailableWidth = W - 2 * paddingPx;
  const maxAvailableHeight = H - 2 * paddingPx;

  const requestedWidth =
    settings.widthUnit === 'percent'
      ? Math.max(1, Math.round((W * settings.widthValue) / 100))
      : Math.max(1, Math.round(settings.widthValue));

  let effectiveWidth = requestedWidth;

  // Raster native-width cap
  if (!isVector && effectiveWidth > logoWidth) {
    if (!settings.allowUpscale) {
      effectiveWidth = logoWidth;
      warnings.push('UPSCALE_CAPPED');
    } else {
      warnings.push('UPSCALE_SOFTNESS');
    }
  }

  const aspectRatio = logoHeight / logoWidth;
  let effectiveHeight = Math.max(1, Math.round(effectiveWidth * aspectRatio));

  // Scale proportionally to fit inside reserved padding inset
  if (effectiveWidth > maxAvailableWidth || effectiveHeight > maxAvailableHeight) {
    const scale = Math.min(
      maxAvailableWidth / effectiveWidth,
      maxAvailableHeight / effectiveHeight,
    );
    effectiveWidth = Math.max(1, Math.floor(effectiveWidth * scale));
    effectiveHeight = Math.max(1, Math.max(1, Math.floor(effectiveHeight * scale)));
    warnings.push('PADDING_ADJUSTED');
  }

  // Final safety clamp
  if (effectiveWidth > maxAvailableWidth) effectiveWidth = maxAvailableWidth;
  if (effectiveHeight > maxAvailableHeight) effectiveHeight = maxAvailableHeight;

  return {
    requestedWidth,
    effectiveWidth,
    effectiveHeight,
    paddingPx,
    maxAvailableWidth,
    maxAvailableHeight,
    warnings,
  };
}

/**
 * Resolve anchor fractions (ax, ay) in [0, 1].
 */
export function getAnchorFractions(
  anchor: AnchorId,
  customPoint?: NormalizedPoint,
): NormalizedPoint {
  if (anchor === 'custom') {
    return {
      ax: clamp01(customPoint?.ax ?? 1),
      ay: clamp01(customPoint?.ay ?? 1),
    };
  }
  const entry = ANCHOR_FRACTIONS[anchor];
  return { ax: entry.ax, ay: entry.ay };
}

/**
 * Compute integer placement rectangle using exact spec formula:
 *   x = round(p + ax * (W - 2p - w))
 *   y = round(p + ay * (H - 2p - h))
 * Clamped to [p, W - p - w] and [p, H - p - h].
 */
export function computeAnchoredRect(params: {
  imageWidth: number;
  imageHeight: number;
  logoWidth: number;
  logoHeight: number;
  paddingPx: number;
  anchor: AnchorId;
  customPoint?: NormalizedPoint;
}): Rect {
  const { imageWidth: W, imageHeight: H, logoWidth: w, logoHeight: h, paddingPx: p } = params;
  const { ax, ay } = getAnchorFractions(params.anchor, params.customPoint);

  const travelX = Math.max(0, W - 2 * p - w);
  const travelY = Math.max(0, H - 2 * p - h);

  const x = clampInt(Math.round(p + ax * travelX), p, p + travelX);
  const y = clampInt(Math.round(p + ay * travelY), p, p + travelY);

  return { x, y, w, h };
}

/**
 * Clamp a rectangle within legal padded bounds (or image bounds if allowEdge is true).
 */
export function clampRect(
  rect: Rect,
  imageWidth: number,
  imageHeight: number,
  paddingPx = 0,
): Rect {
  const w = Math.max(1, Math.min(Math.round(rect.w), imageWidth));
  const h = Math.max(1, Math.min(Math.round(rect.h), imageHeight));
  const minX = Math.min(paddingPx, Math.max(0, imageWidth - w));
  const maxX = Math.max(minX, imageWidth - paddingPx - w);
  const minY = Math.min(paddingPx, Math.max(0, imageHeight - h));
  const maxY = Math.max(minY, imageHeight - paddingPx - h);

  return {
    x: clampInt(Math.round(rect.x), minX, maxX),
    y: clampInt(Math.round(rect.y), minY, maxY),
    w,
    h,
  };
}

/**
 * Compute travel fractions (ax, ay) for a given rectangle inside legal travel space.
 */
export function rectToTravelFractions(
  rect: Rect,
  imageWidth: number,
  imageHeight: number,
  paddingPx: number,
): NormalizedPoint {
  const travelX = imageWidth - 2 * paddingPx - rect.w;
  const travelY = imageHeight - 2 * paddingPx - rect.h;
  return {
    ax: travelX > 0 ? clamp01((rect.x - paddingPx) / travelX) : 0.5,
    ay: travelY > 0 ? clamp01((rect.y - paddingPx) / travelY) : 0.5,
  };
}

export function rectToNormalized(
  rect: Rect,
  imageWidth: number,
  imageHeight: number,
): NormalizedRect {
  return {
    x: imageWidth > 0 ? clamp01(rect.x / imageWidth) : 0,
    y: imageHeight > 0 ? clamp01(rect.y / imageHeight) : 0,
    w: imageWidth > 0 ? clamp01(rect.w / imageWidth) : 0,
    h: imageHeight > 0 ? clamp01(rect.h / imageHeight) : 0,
  };
}

export function normalizedToRect(
  norm: NormalizedRect,
  imageWidth: number,
  imageHeight: number,
): Rect {
  const w = Math.max(1, Math.round(norm.w * imageWidth));
  const h = Math.max(1, Math.round(norm.h * imageHeight));
  const x = Math.round(norm.x * imageWidth);
  const y = Math.round(norm.y * imageHeight);
  return clampRect({ x, y, w, h }, imageWidth, imageHeight, 0);
}

/**
 * Snap a rectangle to the nearest 3x3 anchor if within thresholdPx.
 */
export function snapToNearestAnchor(
  rect: Rect,
  imageWidth: number,
  imageHeight: number,
  paddingPx: number,
  thresholdPx: number,
): { rect: Rect; anchor: AnchorId } {
  const anchors = Object.keys(ANCHOR_FRACTIONS) as Exclude<AnchorId, 'custom'>[];
  let bestAnchor: AnchorId = 'custom';
  let bestDist = Infinity;
  let bestRect = rect;

  for (const anchor of anchors) {
    const candidate = computeAnchoredRect({
      imageWidth,
      imageHeight,
      logoWidth: rect.w,
      logoHeight: rect.h,
      paddingPx,
      anchor,
    });
    const dx = candidate.x - rect.x;
    const dy = candidate.y - rect.y;
    const dist = Math.hypot(dx, dy);
    if (dist < bestDist) {
      bestDist = dist;
      bestAnchor = anchor;
      bestRect = candidate;
    }
  }

  if (bestDist <= thresholdPx) {
    return { rect: bestRect, anchor: bestAnchor };
  }
  return { rect, anchor: 'custom' };
}

/**
 * Compute Euclidean distance between two rectangles' top-left corners.
 */
export function rectDistance(a: Rect, b: Rect): number {
  return Math.hypot(a.x - b.x, a.y - b.y);
}

/**
 * Compute legal travel diagonal length for normalizing anchor proximity A.
 */
export function getLegalTravelDiagonal(
  imageWidth: number,
  imageHeight: number,
  logoWidth: number,
  logoHeight: number,
  paddingPx: number,
): number {
  const tx = Math.max(0, imageWidth - 2 * paddingPx - logoWidth);
  const ty = Math.max(0, imageHeight - 2 * paddingPx - logoHeight);
  return Math.hypot(tx, ty);
}

export function rectsIntersect(a: Rect, b: Rect): boolean {
  return a.x < b.x + b.w && a.x + a.w > b.x && a.y < b.y + b.h && a.y + a.h > b.y;
}

export function intersectionArea(a: Rect, b: Rect): number {
  const x0 = Math.max(a.x, b.x);
  const y0 = Math.max(a.y, b.y);
  const x1 = Math.min(a.x + a.w, b.x + b.w);
  const y1 = Math.min(a.y + a.h, b.y + b.h);
  if (x1 <= x0 || y1 <= y0) return 0;
  return (x1 - x0) * (y1 - y0);
}

/**
 * Transform between source pixel coordinates and viewport CSS coordinates
 * accounting for fit/zoom, letterboxing offset, and pan.
 */
export interface ViewportTransform {
  scale: number; // CSS px per source px
  offsetX: number; // CSS px offset of source (0,0) inside viewport
  offsetY: number;
}

export function computeViewportTransform(params: {
  viewportWidth: number;
  viewportHeight: number;
  sourceWidth: number;
  sourceHeight: number;
  zoom: number | 'fit';
  panX: number;
  panY: number;
  padPx?: number;
}): ViewportTransform {
  const { viewportWidth, viewportHeight, sourceWidth, sourceHeight, zoom, panX, panY } = params;
  const pad = params.padPx ?? 24;
  const availW = Math.max(1, viewportWidth - pad * 2);
  const availH = Math.max(1, viewportHeight - pad * 2);
  const fitScale = Math.min(availW / Math.max(1, sourceWidth), availH / Math.max(1, sourceHeight));
  const scale = zoom === 'fit' ? fitScale : zoom;
  const drawW = sourceWidth * scale;
  const drawH = sourceHeight * scale;
  const offsetX = (viewportWidth - drawW) / 2 + panX;
  const offsetY = (viewportHeight - drawH) / 2 + panY;
  return { scale, offsetX, offsetY };
}

export function clamp01(v: number): number {
  if (!Number.isFinite(v)) return 0;
  return v < 0 ? 0 : v > 1 ? 1 : v;
}

export function clampInt(v: number, min: number, max: number): number {
  if (v < min) return min;
  if (v > max) return max;
  return v;
}
