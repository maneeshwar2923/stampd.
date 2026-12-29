import { describe, expect, it } from 'vitest';
import {
  classifyOrientation,
  computeAnchoredRect,
  getUprightDimensions,
  resolveLogoSizing,
  clampRect,
  snapToNearestAnchor,
  computeViewportTransform,
} from '../../src/shared/geometry';
import { ANCHOR_GRID_ORDER, createDefaultPreset } from '../../src/shared/defaults';

describe('A03: geometry, sizing, worked examples & anchors', () => {
  it('matches worked landscape example: 6000x4000, logo 1797x457, 15%, 3% padding bottom-right', () => {
    const preset = createDefaultPreset();
    const sizing = resolveLogoSizing({
      imageWidth: 6000,
      imageHeight: 4000,
      logoWidth: 1797,
      logoHeight: 457,
      isVector: false,
      settings: preset.orientations.landscape,
    });
    expect(sizing.error).toBeUndefined();
    expect(sizing.paddingPx).toBe(120);
    expect(sizing.effectiveWidth).toBe(900);
    expect(sizing.effectiveHeight).toBe(229);

    const rect = computeAnchoredRect({
      imageWidth: 6000,
      imageHeight: 4000,
      logoWidth: sizing.effectiveWidth,
      logoHeight: sizing.effectiveHeight,
      paddingPx: sizing.paddingPx,
      anchor: 'bottom-right',
    });
    expect(rect).toEqual({ x: 4980, y: 3651, w: 900, h: 229 });
  });

  it('matches worked portrait example: 4000x6000, logo 1797x457, 20%, 3% padding bottom-right', () => {
    const preset = createDefaultPreset();
    const sizing = resolveLogoSizing({
      imageWidth: 4000,
      imageHeight: 6000,
      logoWidth: 1797,
      logoHeight: 457,
      isVector: false,
      settings: preset.orientations.portrait,
    });
    expect(sizing.error).toBeUndefined();
    expect(sizing.paddingPx).toBe(120);
    expect(sizing.effectiveWidth).toBe(800);
    expect(sizing.effectiveHeight).toBe(203);

    const rect = computeAnchoredRect({
      imageWidth: 4000,
      imageHeight: 6000,
      logoWidth: sizing.effectiveWidth,
      logoHeight: sizing.effectiveHeight,
      paddingPx: sizing.paddingPx,
      anchor: 'bottom-right',
    });
    expect(rect).toEqual({ x: 3080, y: 5677, w: 800, h: 203 });
  });

  it('computes all 9 anchors inside inset bounds without clipping', () => {
    const W = 2000;
    const H = 1000;
    const w = 300;
    const h = 100;
    const p = 50;

    for (const anchor of ANCHOR_GRID_ORDER) {
      const r = computeAnchoredRect({
        imageWidth: W,
        imageHeight: H,
        logoWidth: w,
        logoHeight: h,
        paddingPx: p,
        anchor,
      });
      expect(r.x).toBeGreaterThanOrEqual(p);
      expect(r.y).toBeGreaterThanOrEqual(p);
      expect(r.x + r.w).toBeLessThanOrEqual(W - p);
      expect(r.y + r.h).toBeLessThanOrEqual(H - p);
    }
  });

  it('caps raster enlargement at native width unless override enabled', () => {
    const capped = resolveLogoSizing({
      imageWidth: 6000,
      imageHeight: 4000,
      logoWidth: 400,
      logoHeight: 100,
      isVector: false,
      settings: {
        widthValue: 20,
        widthUnit: 'percent',
        paddingValue: 3,
        paddingUnit: 'percent',
        allowUpscale: false,
      },
    });
    expect(capped.effectiveWidth).toBe(400);
    expect(capped.warnings).toContain('UPSCALE_CAPPED');

    const overridden = resolveLogoSizing({
      imageWidth: 6000,
      imageHeight: 4000,
      logoWidth: 400,
      logoHeight: 100,
      isVector: false,
      settings: {
        widthValue: 20,
        widthUnit: 'percent',
        paddingValue: 3,
        paddingUnit: 'percent',
        allowUpscale: true,
      },
    });
    expect(overridden.effectiveWidth).toBe(1200);
    expect(overridden.warnings).toContain('UPSCALE_SOFTNESS');
  });

  it('rejects impossible padding and scales down proportionally on tight frames', () => {
    const impossible = resolveLogoSizing({
      imageWidth: 200,
      imageHeight: 200,
      logoWidth: 100,
      logoHeight: 50,
      isVector: false,
      settings: {
        widthValue: 20,
        widthUnit: 'percent',
        paddingValue: 100,
        paddingUnit: 'px',
        allowUpscale: false,
      },
    });
    expect(impossible.error).toBeDefined();

    const tight = resolveLogoSizing({
      imageWidth: 100,
      imageHeight: 60,
      logoWidth: 200,
      logoHeight: 200,
      isVector: false,
      settings: {
        widthValue: 80,
        widthUnit: 'percent',
        paddingValue: 5,
        paddingUnit: 'px',
        allowUpscale: false,
      },
    });
    expect(tight.error).toBeUndefined();
    expect(tight.effectiveWidth).toBeLessThanOrEqual(90);
    expect(tight.effectiveHeight).toBeLessThanOrEqual(50);
    expect(tight.warnings).toContain('PADDING_ADJUSTED');
  });

  it('classifies upright dimensions for EXIF swaps and exact square', () => {
    const swapped = getUprightDimensions(6000, 4000, 6);
    expect(swapped).toEqual({ width: 4000, height: 6000 });
    expect(classifyOrientation(swapped.width, swapped.height)).toBe('portrait');
    expect(classifyOrientation(4000, 4000)).toBe('square');
    expect(classifyOrientation(6000, 4000)).toBe('landscape');
  });

  it('handles clamping, anchor snapping, and viewport transforms accurately', () => {
    expect(clampRect({ x: -50, y: 9999, w: 100, h: 50 }, 500, 400, 10)).toEqual({
      x: 10,
      y: 340,
      w: 100,
      h: 50,
    });
    const snapped = snapToNearestAnchor({ x: 382, y: 332, w: 100, h: 50 }, 500, 400, 10, 20);
    expect(snapped.anchor).toBe('bottom-right');
    expect(snapped.rect).toEqual({ x: 390, y: 340, w: 100, h: 50 });

    const vt = computeViewportTransform({
      viewportWidth: 1000,
      viewportHeight: 800,
      sourceWidth: 2000,
      sourceHeight: 1000,
      zoom: 'fit',
      panX: 0,
      panY: 0,
      padPx: 0,
    });
    expect(vt.scale).toBeCloseTo(0.5);
    expect(vt.offsetX).toBeCloseTo(0);
    expect(vt.offsetY).toBeCloseTo(150);
  });
});
