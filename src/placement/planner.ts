import { ANCHOR_GRID_ORDER, SCORING_CONFIG } from '../shared/defaults';
import {
  clampRect,
  computeAnchoredRect,
  getLegalTravelDiagonal,
  rectDistance,
  resolveLogoSizing,
} from '../shared/geometry';
import type {
  AnchorId,
  OrientationSettings,
  PlacementCandidate,
  Rect,
  ScoringConfig,
  WarningCode,
} from '../shared/types';
import type { ProxyFeatures } from './features';
import type { ProtectionMaskSet } from './masks';
import { evaluateCandidate, type LogoMaskSample } from './scoring';

export interface PlanPlacementInput {
  imageWidth: number;
  imageHeight: number;
  logoWidth: number;
  logoHeight: number;
  isVector: boolean;
  settings: OrientationSettings;
  features: ProxyFeatures;
  logoSample: LogoMaskSample;
  lightLogoSample?: LogoMaskSample | null;
  darkLogoSample?: LogoMaskSample | null;
  masks: ProtectionMaskSet;
  config?: ScoringConfig;
}

export interface PlanPlacementOutput {
  rect: Rect;
  requestedWidth: number;
  effectiveWidth: number;
  effectiveHeight: number;
  paddingPx: number;
  anchor: AnchorId;
  variantUsed: 'default' | 'light' | 'dark';
  scores: PlacementCandidate['scores'];
  autoApproved: boolean;
  warningCodes: WarningCode[];
  reasons: string[];
  alternatives: PlacementCandidate[];
}

function toProxyRect(
  rect: Rect,
  imageWidth: number,
  imageHeight: number,
  proxyWidth: number,
  proxyHeight: number,
): Rect {
  const sx = proxyWidth / Math.max(1, imageWidth);
  const sy = proxyHeight / Math.max(1, imageHeight);
  return {
    x: rect.x * sx,
    y: rect.y * sy,
    w: Math.max(1, rect.w * sx),
    h: Math.max(1, rect.h * sy),
  };
}

function rectKey(r: Rect): string {
  return `${r.x},${r.y},${r.w},${r.h}`;
}

function compareCandidates(
  a: PlacementCandidate,
  b: PlacementCandidate,
  preferred: Rect,
): number {
  // Passing candidates always rank before failing ones
  if (a.passed !== b.passed) return a.passed ? -1 : 1;
  // Higher total score wins
  if (Math.abs(b.scores.total - a.scores.total) > 1e-6) {
    return b.scores.total - a.scores.total;
  }
  // Tie-breakers: distance to preference, then y, then x (exact spec order)
  const da = rectDistance(a.rect, preferred);
  const db = rectDistance(b.rect, preferred);
  if (Math.abs(da - db) > 1e-6) return da - db;
  if (a.rect.y !== b.rect.y) return a.rect.y - b.rect.y;
  return a.rect.x - b.rect.x;
}

/**
 * Pure deterministic placement planner implementing Strict, Adaptive, and Intelligent modes.
 * Never silently alters size, colour, opacity, or artwork to improve a score.
 * Optional light/dark variant selection runs ONLY when the user explicitly opts in and supplies variants.
 */
export function planPlacement(input: PlanPlacementInput): PlanPlacementOutput {
  const cfg = input.config ?? SCORING_CONFIG;
  const {
    imageWidth: W,
    imageHeight: H,
    logoWidth,
    logoHeight,
    isVector,
    settings,
    features,
    masks,
  } = input;

  const sizing = resolveLogoSizing({
    imageWidth: W,
    imageHeight: H,
    logoWidth,
    logoHeight,
    isVector,
    settings,
  });

  if (sizing.error) {
    throw new Error(sizing.error);
  }

  const w = sizing.effectiveWidth;
  const h = sizing.effectiveHeight;
  const p = sizing.paddingPx;
  const opacityFraction = Math.max(0, Math.min(1, settings.opacity / 100));

  const preferredRect = computeAnchoredRect({
    imageWidth: W,
    imageHeight: H,
    logoWidth: w,
    logoHeight: h,
    paddingPx: p,
    anchor: settings.anchor,
    customPoint: settings.customPoint,
  });

  const travelDiag = getLegalTravelDiagonal(W, H, w, h, p);

  // Build list of allowed logo variants (never silently invent a variant!)
  const variants: Array<{ id: 'default' | 'light' | 'dark'; sample: LogoMaskSample }> = [];
  if (settings.autoSelectVariant && (input.lightLogoSample || input.darkLogoSample)) {
    if (input.darkLogoSample) variants.push({ id: 'dark', sample: input.darkLogoSample });
    if (input.lightLogoSample) variants.push({ id: 'light', sample: input.lightLogoSample });
    if (variants.length === 0) variants.push({ id: 'default', sample: input.logoSample });
  } else {
    variants.push({ id: 'default', sample: input.logoSample });
  }

  const evalAt = (
    rect: Rect,
    anchor: AnchorId,
    isDistant = false,
  ): PlacementCandidate => {
    const pRect = toProxyRect(rect, W, H, features.width, features.height);
    let bestEval = evaluateCandidate({
      features,
      logo: variants[0]!.sample,
      masks,
      proxyRect: pRect,
      preferredOriginalRect: preferredRect,
      originalRect: rect,
      legalTravelDiagonal: travelDiag,
      mode: settings.mode,
      opacityFraction,
      config: cfg,
    });
    let bestVariant = variants[0]!.id;

    for (let i = 1; i < variants.length; i++) {
      const v = variants[i]!;
      const ev = evaluateCandidate({
        features,
        logo: v.sample,
        masks,
        proxyRect: pRect,
        preferredOriginalRect: preferredRect,
        originalRect: rect,
        legalTravelDiagonal: travelDiag,
        mode: settings.mode,
        opacityFraction,
        config: cfg,
      });
      if (
        (ev.passed && !bestEval.passed) ||
        (ev.passed === bestEval.passed && ev.scores.total > bestEval.scores.total)
      ) {
        bestEval = ev;
        bestVariant = v.id;
      }
    }

    const warningCodes = [...bestEval.warningCodes];
    if (isDistant && !warningCodes.includes('DISTANT_ALTERNATIVE')) {
      warningCodes.push('DISTANT_ALTERNATIVE');
    }

    return {
      id: `${anchor}-${rect.x}-${rect.y}-${bestVariant}`,
      rect,
      anchor,
      scores: bestEval.scores,
      passed: bestEval.passed,
      warningCodes,
      reasons: bestEval.reasons,
      isDistant,
      variantUsed: bestVariant,
    };
  };

  const baseWarnings: WarningCode[] = [...sizing.warnings];
  if (!masks.hasSemanticMasks) {
    baseWarnings.push('SEMANTIC_FALLBACK');
  }

  // === MODE: STRICT ===
  if (settings.mode === 'strict') {
    const pref = evalAt(preferredRect, settings.anchor, false);
    const warnings = new Set<WarningCode>([...baseWarnings, ...pref.warningCodes]);
    if (!pref.passed) warnings.add('STRICT_WARNING');

    return {
      rect: pref.rect,
      requestedWidth: sizing.requestedWidth,
      effectiveWidth: w,
      effectiveHeight: h,
      paddingPx: p,
      anchor: settings.anchor,
      variantUsed: pref.variantUsed ?? 'default',
      scores: pref.scores,
      autoApproved: pref.passed,
      warningCodes: Array.from(warnings),
      reasons: pref.reasons,
      alternatives: [],
    };
  }

  // === MODE: ADAPTIVE ===
  if (settings.mode === 'adaptive') {
    const seen = new Set<string>();
    const preferredCand = evalAt(preferredRect, settings.anchor, false);
    seen.add(rectKey(preferredRect));

    const localCandidates: PlacementCandidate[] = [preferredCand];
    const offsets = cfg.adaptiveOffsets; // [-0.12, -0.08, -0.04, 0, 0.04, 0.08, 0.12]

    for (const dyFrac of offsets) {
      for (const dxFrac of offsets) {
        if (dxFrac === 0 && dyFrac === 0) continue;
        const candRect = clampRect(
          {
            x: Math.round(preferredRect.x + dxFrac * W),
            y: Math.round(preferredRect.y + dyFrac * H),
            w,
            h,
          },
          W,
          H,
          p,
        );
        const key = rectKey(candRect);
        if (seen.has(key)) continue;
        seen.add(key);
        localCandidates.push(evalAt(candRect, 'custom', false));
      }
    }

    localCandidates.sort((a, b) => compareCandidates(a, b, preferredRect));
    const bestLocal = localCandidates[0]!;

    // Keep preferred if safe AND within 0.06 of best local score
    if (
      preferredCand.passed &&
      bestLocal.scores.total - preferredCand.scores.total <= cfg.adaptiveKeepMargin
    ) {
      const warnings = Array.from(new Set([...baseWarnings, ...preferredCand.warningCodes]));
      const alternatives = localCandidates.filter((c) => rectKey(c.rect) !== rectKey(preferredCand.rect)).slice(0, 3);
      return {
        rect: preferredCand.rect,
        requestedWidth: sizing.requestedWidth,
        effectiveWidth: w,
        effectiveHeight: h,
        paddingPx: p,
        anchor: settings.anchor,
        variantUsed: preferredCand.variantUsed ?? 'default',
        scores: preferredCand.scores,
        autoApproved: true,
        warningCodes: warnings,
        reasons: preferredCand.reasons,
        alternatives,
      };
    }

    // If a local shifted candidate passes, use the best local one
    if (bestLocal.passed) {
      const warnings = Array.from(new Set([...baseWarnings, ...bestLocal.warningCodes]));
      const alternatives = localCandidates.filter((c) => rectKey(c.rect) !== rectKey(bestLocal.rect)).slice(0, 3);
      return {
        rect: bestLocal.rect,
        requestedWidth: sizing.requestedWidth,
        effectiveWidth: w,
        effectiveHeight: h,
        paddingPx: p,
        anchor: bestLocal.anchor,
        variantUsed: bestLocal.variantUsed ?? 'default',
        scores: bestLocal.scores,
        autoApproved: true,
        warningCodes: warnings,
        reasons: bestLocal.reasons,
        alternatives,
      };
    }

    // Local candidates all failed -> search full area to surface best distant alternative for REVIEW
    // Never silently jump across the image!
    const distant = searchIntelligent(
      W,
      H,
      w,
      h,
      p,
      preferredRect,
      settings.anchor,
      settings.customPoint,
      cfg,
      (r, a) => evalAt(r, a, true),
    );
    const warnings = new Set<WarningCode>([...baseWarnings, ...preferredCand.warningCodes]);
    warnings.add('NO_SAFE_CANDIDATE');
    if (distant.length > 0 && distant[0]!.passed) {
      warnings.add('DISTANT_ALTERNATIVE');
    }

    // Keep preferred rect as active placement requiring review; attach top 3 suggestions
    const topSuggestions = distant.slice(0, 3);

    return {
      rect: preferredCand.rect,
      requestedWidth: sizing.requestedWidth,
      effectiveWidth: w,
      effectiveHeight: h,
      paddingPx: p,
      anchor: settings.anchor,
      variantUsed: preferredCand.variantUsed ?? 'default',
      scores: preferredCand.scores,
      autoApproved: false,
      warningCodes: Array.from(warnings),
      reasons:
        preferredCand.reasons.length > 0
          ? preferredCand.reasons
          : ['No safe local patch found — review distant suggestions'],
      alternatives: topSuggestions,
    };
  }

  // === MODE: INTELLIGENT ===
  const ranked = searchIntelligent(
    W,
    H,
    w,
    h,
    p,
    preferredRect,
    settings.anchor,
    settings.customPoint,
    cfg,
    (r, a) => evalAt(r, a, false),
  );

  const winner = ranked[0]!;
  const warnings = new Set<WarningCode>([...baseWarnings, ...winner.warningCodes]);
  if (!winner.passed) {
    warnings.add('NO_SAFE_CANDIDATE');
  }

  // Return top 3 distinct alternatives (excluding winner)
  const alternatives: PlacementCandidate[] = [];
  const winKey = rectKey(winner.rect);
  for (const cand of ranked) {
    if (rectKey(cand.rect) === winKey) continue;
    // Encourage spatial diversity among suggestions
    const tooClose = alternatives.some(
      (alt) => rectDistance(alt.rect, cand.rect) < Math.min(w, h) * 0.25,
    );
    if (!tooClose) alternatives.push(cand);
    if (alternatives.length >= 3) break;
  }

  return {
    rect: winner.rect,
    requestedWidth: sizing.requestedWidth,
    effectiveWidth: w,
    effectiveHeight: h,
    paddingPx: p,
    anchor: winner.anchor,
    variantUsed: winner.variantUsed ?? 'default',
    scores: winner.scores,
    autoApproved: winner.passed,
    warningCodes: Array.from(warnings),
    reasons: winner.reasons,
    alternatives,
  };
}

function searchIntelligent(
  W: number,
  H: number,
  w: number,
  h: number,
  p: number,
  preferredRect: Rect,
  preferredAnchor: AnchorId,
  customPoint: { ax: number; ay: number },
  cfg: ScoringConfig,
  evalFn: (rect: Rect, anchor: AnchorId) => PlacementCandidate,
): PlacementCandidate[] {
  const seen = new Set<string>();
  const candidates: PlacementCandidate[] = [];

  const add = (rect: Rect, anchor: AnchorId) => {
    const key = rectKey(rect);
    if (seen.has(key)) return;
    seen.add(key);
    candidates.push(evalFn(rect, anchor));
  };

  // 1. All 9 anchors + custom preference
  for (const a of ANCHOR_GRID_ORDER) {
    add(
      computeAnchoredRect({
        imageWidth: W,
        imageHeight: H,
        logoWidth: w,
        logoHeight: h,
        paddingPx: p,
        anchor: a,
      }),
      a,
    );
  }
  if (preferredAnchor === 'custom') {
    add(
      computeAnchoredRect({
        imageWidth: W,
        imageHeight: H,
        logoWidth: w,
        logoHeight: h,
        paddingPx: p,
        anchor: 'custom',
        customPoint,
      }),
      'custom',
    );
  }

  // 2. 13 x 13 grid of travel fractions
  const steps = Math.max(2, cfg.intelligentGridSteps);
  const travelX = Math.max(0, W - 2 * p - w);
  const travelY = Math.max(0, H - 2 * p - h);

  for (let iy = 0; iy < steps; iy++) {
    const ay = iy / (steps - 1);
    for (let ix = 0; ix < steps; ix++) {
      const ax = ix / (steps - 1);
      const rect = clampRect(
        {
          x: Math.round(p + ax * travelX),
          y: Math.round(p + ay * travelY),
          w,
          h,
        },
        W,
        H,
        p,
      );
      add(rect, 'custom');
    }
  }

  candidates.sort((a, b) => compareCandidates(a, b, preferredRect));

  // 3. Refine best 5 candidates at quarter-grid intervals
  const topK = candidates.slice(0, cfg.intelligentRefineTopK);
  const quarterStepX = travelX / (steps - 1) / 4;
  const quarterStepY = travelY / (steps - 1) / 4;

  for (const c of topK) {
    for (let dy = -2; dy <= 2; dy++) {
      for (let dx = -2; dx <= 2; dx++) {
        if (dx === 0 && dy === 0) continue;
        const rect = clampRect(
          {
            x: Math.round(c.rect.x + dx * quarterStepX),
            y: Math.round(c.rect.y + dy * quarterStepY),
            w,
            h,
          },
          W,
          H,
          p,
        );
        add(rect, c.anchor);
      }
    }
  }

  candidates.sort((a, b) => compareCandidates(a, b, preferredRect));
  return candidates;
}
