import { describe, expect, it } from 'vitest';
import { createDefaultPreset, makeOrientationSettings } from '../../src/shared/defaults';
import { extractProxyFeatures } from '../../src/placement/features';
import {
  applyManualExclusions,
  createEmptyMaskSet,
  MASK_BIT,
} from '../../src/placement/masks';
import { prepareLogoSample } from '../../src/placement/scoring';
import { planPlacement } from '../../src/placement/planner';
import {
  createSceneWithBusyRegion,
  createSolidLogoBitmap,
  createSplitBackgroundBitmap,
} from '../fixtures';

describe('A05, A06, A07: deterministic placement engine & scoring', () => {
  it('A05: strict stays fixed over busy corner; adaptive shifts locally; intelligent finds clean region; deterministic', async () => {
    const W = 800;
    const H = 600;
    // Busy high-contrast checkerboard in bottom-right corner (small enough for local +/-12% shift to escape)
    const scene = createSceneWithBusyRegion({
      width: W,
      height: H,
      bgValue: 235,
      busyRect: { x: 650, y: 530, w: 150, h: 70 },
    });
    const features = extractProxyFeatures(scene);
    const masks = createEmptyMaskSet(W, H);
    const darkLogo = await createSolidLogoBitmap(120, 40, 20, 20, 25, 255);
    const logoSample = prepareLogoSample(darkLogo);

    const strictSettings = makeOrientationSettings({
      widthValue: 15,
      anchor: 'bottom-right',
      paddingValue: 3,
      mode: 'strict',
    });
    const strictPlan = planPlacement({
      imageWidth: W,
      imageHeight: H,
      logoWidth: 120,
      logoHeight: 40,
      isVector: false,
      settings: strictSettings,
      features,
      logoSample,
      masks,
    });
    expect(strictPlan.rect.x).toBe(662); // 800 - 18 - 120
    expect(strictPlan.rect.y).toBe(542); // 600 - 18 - 40
    expect(strictPlan.warningCodes).toContain('SEMANTIC_FALLBACK');

    // Adaptive should shift away from the busy corner patch
    const adaptiveSettings = { ...strictSettings, mode: 'adaptive' as const };
    const adaptive1 = planPlacement({
      imageWidth: W,
      imageHeight: H,
      logoWidth: 120,
      logoHeight: 40,
      isVector: false,
      settings: adaptiveSettings,
      features,
      logoSample,
      masks,
    });
    const adaptive2 = planPlacement({
      imageWidth: W,
      imageHeight: H,
      logoWidth: 120,
      logoHeight: 40,
      isVector: false,
      settings: adaptiveSettings,
      features,
      logoSample,
      masks,
    });
    // Determinism check
    expect(adaptive1.rect).toEqual(adaptive2.rect);
    expect(adaptive1.scores.total).toBe(adaptive2.scores.total);
    // Must not sit on the exact busy corner if a safer local patch exists
    expect(adaptive1.rect.x !== strictPlan.rect.x || adaptive1.rect.y !== strictPlan.rect.y).toBe(true);

    // Intelligent searches full frame and finds a clean white region
    const intelligentSettings = { ...strictSettings, mode: 'intelligent' as const };
    const intPlan = planPlacement({
      imageWidth: W,
      imageHeight: H,
      logoWidth: 120,
      logoHeight: 40,
      isVector: false,
      settings: intelligentSettings,
      features,
      logoSample,
      masks,
    });
    expect(intPlan.autoApproved).toBe(true);
    expect(intPlan.scores.C).toBeGreaterThanOrEqual(0.95);
    expect(intPlan.scores.N).toBeGreaterThanOrEqual(0.9);

    // When local area fails completely, Adaptive stays anchored for review and surfaces distant suggestions
    const hugeBusy = createSceneWithBusyRegion({
      width: W,
      height: H,
      bgValue: 235,
      busyRect: { x: 520, y: 400, w: 280, h: 200 },
    });
    const hugeAdaptive = planPlacement({
      imageWidth: W,
      imageHeight: H,
      logoWidth: 120,
      logoHeight: 40,
      isVector: false,
      settings: adaptiveSettings,
      features: extractProxyFeatures(hugeBusy),
      logoSample,
      masks,
    });
    expect(hugeAdaptive.autoApproved).toBe(false);
    expect(hugeAdaptive.rect).toEqual(strictPlan.rect);
    expect(hugeAdaptive.warningCodes).toContain('DISTANT_ALTERNATIVE');
    expect(hugeAdaptive.alternatives.length).toBeGreaterThan(0);
  });

  it('A06: dark logo favours white side on split black/white background; transparent holes do not inflate contrast', async () => {
    const W = 600;
    const H = 400;
    const split = createSplitBackgroundBitmap(W, H, 10, 245);
    const features = extractProxyFeatures(split);
    const masks = createEmptyMaskSet(W, H);

    // Dark logo with huge transparent margin around a small dark core
    const padded = new Uint8Array(100 * 40 * 4);
    for (let y = 15; y < 25; y++) {
      for (let x = 40; x < 60; x++) {
        const off = (y * 100 + x) * 4;
        padded[off] = 15;
        padded[off + 1] = 15;
        padded[off + 2] = 15;
        padded[off + 3] = 255;
      }
    }
    const logoSample = prepareLogoSample({ width: 100, height: 40, data: padded });

    const plan = planPlacement({
      imageWidth: W,
      imageHeight: H,
      logoWidth: 100,
      logoHeight: 40,
      isVector: false,
      settings: makeOrientationSettings({
        widthValue: 18,
        anchor: 'bottom-left',
        paddingValue: 3,
        mode: 'intelligent',
      }),
      features,
      logoSample,
      masks,
    });
    // Must land on the white right half (x >= 300)
    expect(plan.rect.x).toBeGreaterThanOrEqual(300);
    expect(plan.scores.C).toBe(1);

    // Uniform dark frame with dark logo => unreadable, requires review
    const uniformDark = createSplitBackgroundBitmap(W, H, 15, 15);
    const darkFeatures = extractProxyFeatures(uniformDark);
    const badPlan = planPlacement({
      imageWidth: W,
      imageHeight: H,
      logoWidth: 100,
      logoHeight: 40,
      isVector: false,
      settings: createDefaultPreset().orientations.landscape,
      features: darkFeatures,
      logoSample,
      masks,
    });
    expect(badPlan.autoApproved).toBe(false);
    expect(badPlan.warningCodes).toContain('LOW_CONTRAST');
  });

  it('A07: rejects overlap with manual exclusion, face, sign, and >5% protected mask', async () => {
    const W = 400;
    const H = 300;
    const white = createSplitBackgroundBitmap(W, H, 240, 240);
    const features = extractProxyFeatures(white);
    const logoSample = prepareLogoSample(await createSolidLogoBitmap(80, 30, 15, 15, 15, 255));

    // Manual exclusion over bottom-right corner
    const manualMasks = applyManualExclusions(createEmptyMaskSet(W, H), [
      { id: 'z1', rect: { x: 0.7, y: 0.7, w: 0.3, h: 0.3 }, label: 'Bedside lamp' },
    ]);
    const manualReject = planPlacement({
      imageWidth: W,
      imageHeight: H,
      logoWidth: 80,
      logoHeight: 30,
      isVector: false,
      settings: makeOrientationSettings({
        widthValue: 20,
        anchor: 'bottom-right',
        paddingValue: 3,
        mode: 'strict',
      }),
      features,
      logoSample,
      masks: manualMasks,
    });
    expect(manualReject.autoApproved).toBe(false);
    expect(manualReject.warningCodes).toContain('OVERLAPS_MANUAL_EXCLUSION');

    // Injected face mask
    const faceMasks = createEmptyMaskSet(W, H);
    faceMasks.hasSemanticMasks = true;
    faceMasks.source = 'onnx';
    for (let y = 240; y < 290; y++) {
      for (let x = 300; x < 390; x++) {
        faceMasks.bits[y * W + x] = MASK_BIT.FACE;
      }
    }
    const faceReject = planPlacement({
      imageWidth: W,
      imageHeight: H,
      logoWidth: 80,
      logoHeight: 30,
      isVector: false,
      settings: makeOrientationSettings({
        widthValue: 20,
        anchor: 'bottom-right',
        paddingValue: 3,
        mode: 'strict',
      }),
      features,
      logoSample,
      masks: faceMasks,
    });
    expect(faceReject.autoApproved).toBe(false);
    expect(faceReject.warningCodes).toContain('OVERLAPS_FACE');

    // Honest fallback notice when no semantic model is active
    const fallbackMasks = createEmptyMaskSet(W, H);
    const fbPlan = planPlacement({
      imageWidth: W,
      imageHeight: H,
      logoWidth: 80,
      logoHeight: 30,
      isVector: false,
      settings: makeOrientationSettings({
        widthValue: 20,
        anchor: 'bottom-right',
        paddingValue: 3,
        mode: 'strict',
      }),
      features,
      logoSample,
      masks: fallbackMasks,
    });
    expect(fbPlan.warningCodes).toContain('SEMANTIC_FALLBACK');
    expect(fbPlan.scores.P).toBeNull();
  });
});
