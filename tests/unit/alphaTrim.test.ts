import { describe, expect, it } from 'vitest';
import sharp from 'sharp';
import { computeTrimBoxFromRaw, measureLogoTrimBox } from '../../src/imaging/alphaTrim';
import { sanitizeSvg } from '../../src/imaging/fileType';
import {
  createDetachedAlphaLogo,
  createSyntheticPaddedLogo,
} from '../fixtures';

describe('A02: alpha trimming & SVG sanitization', () => {
  it('trims synthetic 2048px padded logo to exact [140,740,1937,1197) => 1797x457', async () => {
    const logoBuf = await createSyntheticPaddedLogo();
    const measured = await measureLogoTrimBox(logoBuf);
    expect(measured.originalWidth).toBe(2048);
    expect(measured.originalHeight).toBe(2048);
    expect(measured.trimBox).toEqual({
      left: 140,
      top: 740,
      right: 1937,
      bottom: 1197,
      width: 1797,
      height: 457,
    });
    expect(measured.hasAlpha).toBe(true);
    expect(measured.isOpaque).toBe(false);
  });

  it('preserves a detached single pixel with alpha = 1', async () => {
    const logoBuf = await createDetachedAlphaLogo();
    const measured = await measureLogoTrimBox(logoBuf);
    expect(measured.trimBox.left).toBe(20);
    expect(measured.trimBox.top).toBe(20);
    expect(measured.trimBox.right).toBe(89); // inclusive x=88 => exclusive 89
    expect(measured.trimBox.bottom).toBe(73); // inclusive y=72 => exclusive 73
  });

  it('rejects fully transparent images', async () => {
    const empty = await sharp({
      create: { width: 64, height: 64, channels: 4, background: { r: 0, g: 0, b: 0, alpha: 0 } },
    })
      .png()
      .toBuffer();
    await expect(measureLogoTrimBox(empty)).rejects.toThrow(/transparent/i);
  });

  it('keeps opaque JPEG background intact without trimming', async () => {
    const opaqueJpg = await sharp({
      create: { width: 300, height: 150, channels: 3, background: { r: 255, g: 255, b: 255 } },
    })
      .jpeg()
      .toBuffer();
    const measured = await measureLogoTrimBox(opaqueJpg);
    expect(measured.isOpaque).toBe(true);
    expect(measured.trimBox).toEqual({ left: 0, top: 0, right: 300, bottom: 150, width: 300, height: 150 });
  });

  it('raw trim helper rejects zero-alpha buffers directly', () => {
    const data = new Uint8Array(4 * 4 * 4);
    expect(computeTrimBoxFromRaw(data, 4, 4, 4).trimBox).toBeNull();
  });

  it('sanitizes SVGs and rejects scripts, foreignObject, and external refs', () => {
    const badScript = '<svg viewBox="0 0 100 100"><script>alert(1)</script></svg>';
    expect(sanitizeSvg(badScript).safe).toBe(false);

    const badForeign = '<svg viewBox="0 0 100 100"><foreignObject width="10" height="10"/></svg>';
    expect(sanitizeSvg(badForeign).safe).toBe(false);

    const badExt = '<svg viewBox="0 0 100 100"><image href="https://example.com/a.png"/></svg>';
    expect(sanitizeSvg(badExt).safe).toBe(false);

    const good = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 200 80"><rect x="10" y="10" width="180" height="60" fill="#111"/></svg>';
    const res = sanitizeSvg(good);
    expect(res.safe).toBe(true);
    expect(res.viewBox).toEqual({ minX: 0, minY: 0, width: 200, height: 80 });
  });
});
