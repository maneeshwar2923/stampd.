import { SCORING_CONFIG } from '../shared/defaults';
import { clamp01, rectDistance } from '../shared/geometry';
import type {
  PlacementMode,
  Rect,
  ScoreBreakdown,
  ScoringConfig,
  WarningCode,
} from '../shared/types';
import type { RgbaBitmap } from '../imaging/proxy';
import {
  computeLinearLuminance,
  computeRectStats,
  contrastRatio,
  type ProxyFeatures,
} from './features';
import { MASK_BIT, type ProtectionMaskSet } from './masks';

export interface LogoMaskSample {
  width: number;
  height: number;
  /** Straight RGBA pixels of logo at proxy scale */
  rgba: Uint8Array;
  /** Precomputed linear luminance of logo RGB pixels */
  lum: Float32Array;
  /** Normalized alpha [0..1] */
  alpha: Float32Array;
  totalAlphaWeight: number;
}

/**
 * Prepare a logo bitmap for rapid contrast and mask-overlap evaluation
 * at proxy resolution (including transparent holes so transparent padding never inflates contrast).
 */
export function prepareLogoSample(bitmap: RgbaBitmap): LogoMaskSample {
  const count = bitmap.width * bitmap.height;
  const lum = new Float32Array(count);
  const alpha = new Float32Array(count);
  let totalAlphaWeight = 0;

  for (let i = 0; i < count; i++) {
    const off = i * 4;
    const a = (bitmap.data[off + 3] ?? 0) / 255;
    alpha[i] = a;
    if (a > 0) {
      lum[i] = computeLinearLuminance(
        bitmap.data[off] ?? 0,
        bitmap.data[off + 1] ?? 0,
        bitmap.data[off + 2] ?? 0,
      );
      totalAlphaWeight += a;
    }
  }

  return {
    width: bitmap.width,
    height: bitmap.height,
    rgba: bitmap.data,
    lum,
    alpha,
    totalAlphaWeight,
  };
}

export interface EvaluatedRectResult {
  scores: ScoreBreakdown;
  passed: boolean;
  warningCodes: WarningCode[];
  reasons: string[];
}

/**
 * Evaluate a single candidate rectangle in proxy coordinates against the exact scoring contract.
 */
export function evaluateCandidate(params: {
  features: ProxyFeatures;
  logo: LogoMaskSample;
  masks: ProtectionMaskSet;
  proxyRect: Rect;
  preferredOriginalRect: Rect;
  originalRect: Rect;
  legalTravelDiagonal: number;
  mode: PlacementMode;
  opacityFraction: number; // 0..1
  config?: ScoringConfig;
}): EvaluatedRectResult {
  const cfg = params.config ?? SCORING_CONFIG;
  const { features, logo, masks, proxyRect, mode, opacityFraction } = params;

  const bandPx = Math.max(
    cfg.thresholds.surroundBandMinPx,
    Math.min(
      cfg.thresholds.surroundBandMaxPx,
      Math.round(Math.min(proxyRect.w, proxyRect.h) * cfg.thresholds.surroundBandFraction),
    ),
  );

  // N: Negative space (1 - mean(edgeDensity, clamp01(localStdDev / 0.20)))
  const stats = computeRectStats(
    features,
    proxyRect.x,
    proxyRect.y,
    proxyRect.w,
    proxyRect.h,
    bandPx,
  );
  const normDev = clamp01(stats.localStdDev / cfg.localDevNormalizer);
  const N = clamp01(1 - (stats.edgeDensity + normDev) * 0.5);

  // S: 1 - normalized mean saliency in footprint
  const S = clamp01(1 - stats.meanSaliency);

  // A: 1 - distance from preferred position / legal travel diagonal (1 if zero travel)
  const dist = rectDistance(params.originalRect, params.preferredOriginalRect);
  const A =
    params.legalTravelDiagonal <= 1e-6
      ? 1
      : clamp01(1 - dist / params.legalTravelDiagonal);

  // C & P evaluated over actual visible logo footprint (including transparent holes!)
  let weightedContrastPass = 0;
  let totalWeight = 0;
  let protectedWeight = 0;
  let manualOverlap = false;
  let faceOverlap = false;
  let signOverlap = false;

  // Tagline legibility check on bottom 25% of logo visible pixels
  const taglineStartY = Math.floor(logo.height * 0.72);
  let taglinePass = 0;
  let taglineWeight = 0;

  const scaleX = logo.width / Math.max(1, proxyRect.w);
  const scaleY = logo.height / Math.max(1, proxyRect.h);

  const px0 = Math.max(0, Math.floor(proxyRect.x));
  const py0 = Math.max(0, Math.floor(proxyRect.y));
  const px1 = Math.min(features.width, Math.ceil(proxyRect.x + proxyRect.w));
  const py1 = Math.min(features.height, Math.ceil(proxyRect.y + proxyRect.h));

  // Subsample slightly on very large footprints to stay snappy while preserving accuracy
  const step = Math.max(1, Math.floor(Math.sqrt(((px1 - px0) * (py1 - py0)) / 4096)));

  for (let py = py0; py < py1; py += step) {
    const ly = Math.min(logo.height - 1, Math.floor((py - proxyRect.y) * scaleY));
    const logoRow = ly * logo.width;
    const imgRow = py * features.width;
    const inTagline = ly >= taglineStartY;

    for (let px = px0; px < px1; px += step) {
      const lx = Math.min(logo.width - 1, Math.floor((px - proxyRect.x) * scaleX));
      const lIdx = logoRow + lx;
      const rawA = logo.alpha[lIdx] ?? 0;
      if (rawA <= 0.001) continue; // Transparent padding / holes NEVER contribute to C or P

      const w = rawA;
      const effA = rawA * opacityFraction;
      const bgLum = features.lum[imgRow + px] ?? 0;
      const fgLum = logo.lum[lIdx] ?? 0;

      // Simulated source-over composited luminance in linear space
      const compLum = fgLum * effA + bgLum * (1 - effA);
      const ratio = contrastRatio(compLum, bgLum);
      const passes = ratio >= cfg.contrastRatioThreshold ? 1 : 0;

      weightedContrastPass += w * passes;
      totalWeight += w;

      if (inTagline) {
        taglinePass += w * passes;
        taglineWeight += w;
      }

      // Check protected mask bit flags
      const maskBit = masks.bits[py * masks.width + px] ?? 0;
      if (maskBit !== MASK_BIT.NONE) {
        if (maskBit & MASK_BIT.MANUAL) manualOverlap = true;
        if (maskBit & MASK_BIT.FACE) faceOverlap = true;
        if (maskBit & MASK_BIT.SIGN) signOverlap = true;
        protectedWeight += w;
      }
    }
  }

  // Fallback check if subsampling stepped over thin logo strokes
  if (totalWeight <= 1e-6 && logo.totalAlphaWeight > 0) {
    for (let ly = 0; ly < logo.height; ly++) {
      const py = Math.min(
        features.height - 1,
        Math.max(0, Math.floor(proxyRect.y + (ly / Math.max(1, logo.height)) * proxyRect.h)),
      );
      for (let lx = 0; lx < logo.width; lx++) {
        const lIdx = ly * logo.width + lx;
        const rawA = logo.alpha[lIdx] ?? 0;
        if (rawA <= 0.001) continue;
        const px = Math.min(
          features.width - 1,
          Math.max(0, Math.floor(proxyRect.x + (lx / Math.max(1, logo.width)) * proxyRect.w)),
        );
        const bgLum = features.lum[py * features.width + px] ?? 0;
        const fgLum = logo.lum[lIdx] ?? 0;
        const effA = rawA * opacityFraction;
        const compLum = fgLum * effA + bgLum * (1 - effA);
        const ratio = contrastRatio(compLum, bgLum);
        weightedContrastPass += rawA * (ratio >= cfg.contrastRatioThreshold ? 1 : 0);
        totalWeight += rawA;
        const maskBit = masks.bits[py * masks.width + px] ?? 0;
        if (maskBit !== MASK_BIT.NONE) {
          if (maskBit & MASK_BIT.MANUAL) manualOverlap = true;
          if (maskBit & MASK_BIT.FACE) faceOverlap = true;
          if (maskBit & MASK_BIT.SIGN) signOverlap = true;
          protectedWeight += rawA;
        }
      }
    }
  }

  const C = totalWeight > 0 ? clamp01(weightedContrastPass / totalWeight) : 0;
  const protectedOverlapFraction = totalWeight > 0 ? clamp01(protectedWeight / totalWeight) : 0;
  const taglineContrast = taglineWeight > 0 ? clamp01(taglinePass / taglineWeight) : undefined;

  // Omit P when neither semantic masks nor manual exclusion zones are present
  const hasAnyMask = masks.hasSemanticMasks || masks.hasManualMasks;
  const P = hasAnyMask ? clamp01(1 - protectedOverlapFraction) : null;

  // Choose base weights (adaptive vs intelligent; strict reports adaptive formula)
  const baseW = mode === 'intelligent' ? cfg.weights.intelligent : cfg.weights.adaptive;
  const rawActiveSum =
    baseW.N + baseW.C + (P !== null ? baseW.P : 0) + baseW.A + baseW.S;
  const activeWeights = {
    N: baseW.N / rawActiveSum,
    C: baseW.C / rawActiveSum,
    P: P !== null ? baseW.P / rawActiveSum : 0,
    A: baseW.A / rawActiveSum,
    S: baseW.S / rawActiveSum,
  };

  const total = clamp01(
    activeWeights.N * N +
      activeWeights.C * C +
      (P !== null ? activeWeights.P * P : 0) +
      activeWeights.A * A +
      activeWeights.S * S,
  );

  const warningCodes: WarningCode[] = [];
  const reasons: string[] = [];

  if (features.isTiny) {
    warningCodes.push('EMPTY_OR_TINY_PROXY');
    reasons.push('Image too small for reliable texture analysis');
  }

  if (manualOverlap) {
    warningCodes.push('OVERLAPS_MANUAL_EXCLUSION');
    reasons.push('Overlaps a manual exclusion zone');
  }
  if (faceOverlap) {
    warningCodes.push('OVERLAPS_FACE');
    reasons.push('Overlaps detected face');
  }
  if (signOverlap) {
    warningCodes.push('OVERLAPS_SIGN');
    reasons.push('Overlaps detected text or signage');
  }
  if (!manualOverlap && !faceOverlap && !signOverlap && protectedOverlapFraction > cfg.thresholds.maxOtherProtectedOverlap) {
    warningCodes.push('OVERLAPS_PROTECTED');
    reasons.push(
      `Overlaps protected area (${Math.round(protectedOverlapFraction * 100)}% coverage)`,
    );
  }

  if (C < cfg.thresholds.minContrastFraction) {
    warningCodes.push('LOW_CONTRAST');
    const surfaceDesc = stats.meanLuminance < 0.25 ? 'dark surface' : stats.meanLuminance > 0.72 ? 'bright surface' : 'mixed tones';
    reasons.push(`Low contrast on ${surfaceDesc} (${Math.round(C * 100)}% legible)`);
  }

  if (total < cfg.thresholds.minOverallScore) {
    warningCodes.push('LOW_SCORE');
    if (stats.edgeDensity > 0.22) {
      reasons.push('Busy texture or strong seams under watermark');
    } else if (reasons.length === 0) {
      reasons.push(`Placement score ${total.toFixed(2)} below ${cfg.thresholds.minOverallScore.toFixed(2)}`);
    }
  }

  if (taglineContrast !== undefined && taglineContrast < cfg.thresholds.taglineMinContrast && C >= cfg.thresholds.minContrastFraction) {
    warningCodes.push('UNREADABLE_TAGLINE');
    reasons.push('Lower tagline region has reduced contrast');
  }

  const passed =
    !manualOverlap &&
    !faceOverlap &&
    !signOverlap &&
    protectedOverlapFraction <= cfg.thresholds.maxOtherProtectedOverlap &&
    C >= cfg.thresholds.minContrastFraction &&
    total >= cfg.thresholds.minOverallScore;

  return {
    scores: {
      N,
      C,
      P,
      A,
      S,
      total,
      activeWeights,
      taglineContrast,
      meanEdgeDensity: stats.edgeDensity,
      meanLocalDeviation: stats.localStdDev,
      protectedOverlapFraction,
      manualOverlap,
      faceOverlap,
      signOverlap,
    },
    passed,
    warningCodes,
    reasons,
  };
}
