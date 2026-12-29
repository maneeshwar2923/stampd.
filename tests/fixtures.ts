import sharp from 'sharp';
import fs from 'node:fs/promises';
import path from 'node:path';

/**
 * Deterministic synthetic test fixtures — never contains or reproduces client artwork or photos.
 */

/**
 * Create a synthetic 2048×2048 RGBA logo whose visible pixels occupy
 * exactly [140, 740, 1937, 1197) -> 1797 × 457 (matching spec A02).
 */
export async function createSyntheticPaddedLogo(
  color: { r: number; g: number; b: number } = { r: 24, g: 28, b: 34 },
  outPath?: string,
): Promise<Buffer> {
  const size = 2048;
  const buf = Buffer.alloc(size * size * 4, 0);

  // Fill core mark strictly inside [140, 740, 1937, 1197)
  // Leave hollow interior window to verify transparent holes don't inflate contrast!
  const fillRect = (x0: number, y0: number, x1: number, y1: number, a: number) => {
    for (let y = y0; y < y1; y++) {
      for (let x = x0; x < x1; x++) {
        const off = (y * size + x) * 4;
        buf[off] = color.r;
        buf[off + 1] = color.g;
        buf[off + 2] = color.b;
        buf[off + 3] = a;
      }
    }
  };

  // Left block + right block + thin bars leaving center gap
  fillRect(140, 740, 560, 1197, 255);
  fillRect(1420, 740, 1937, 1197, 255);
  fillRect(620, 820, 1360, 960, 255);
  fillRect(620, 1020, 1360, 1120, 200);

  // Single detached pixel with alpha = 1 inside exact bottom-right corner boundary (1936, 1196)
  // (already inside 1420..1937, 740..1197; let's also provide a separate helper for detached pixel)

  const png = await sharp(buf, { raw: { width: size, height: size, channels: 4 } })
    .png()
    .toBuffer();
  if (outPath) {
    await fs.mkdir(path.dirname(outPath), { recursive: true });
    await fs.writeFile(outPath, png);
  }
  return png;
}

/**
 * Create a synthetic logo with a detached 1-alpha pixel far from the main body.
 */
export async function createDetachedAlphaLogo(): Promise<Buffer> {
  const w = 100;
  const h = 80;
  const buf = Buffer.alloc(w * h * 4, 0);
  // Main block [20..50, 20..40)
  for (let y = 20; y < 40; y++) {
    for (let x = 20; x < 50; x++) {
      const off = (y * w + x) * 4;
      buf[off] = 200;
      buf[off + 1] = 200;
      buf[off + 2] = 200;
      buf[off + 3] = 255;
    }
  }
  // Detached single pixel at (88, 72) with alpha = 1
  const dOff = (72 * w + 88) * 4;
  buf[dOff] = 128;
  buf[dOff + 1] = 128;
  buf[dOff + 2] = 128;
  buf[dOff + 3] = 1;

  return sharp(buf, { raw: { width: w, height: h, channels: 4 } }).png().toBuffer();
}

/**
 * Create an asymmetric corner-labelled image for EXIF orientation transform testing (A01).
 * Upright visual layout:
 *   Top-Left:     RED   (255, 0, 0)
 *   Top-Right:    GREEN (0, 255, 0)
 *   Bottom-Left:  BLUE  (0, 0, 255)
 *   Bottom-Right: WHITE (255, 255, 255)
 * Center: mid-gray (120, 120, 120)
 */
export async function createCornerLabelledImage(
  uprightW: number,
  uprightH: number,
): Promise<Buffer> {
  const buf = Buffer.alloc(uprightW * uprightH * 3, 120);
  const quad = (x0: number, y0: number, x1: number, y1: number, r: number, g: number, b: number) => {
    for (let y = y0; y < y1; y++) {
      for (let x = x0; x < x1; x++) {
        const off = (y * uprightW + x) * 3;
        buf[off] = r;
        buf[off + 1] = g;
        buf[off + 2] = b;
      }
    }
  };
  const cw = Math.max(8, Math.floor(uprightW * 0.25));
  const ch = Math.max(8, Math.floor(uprightH * 0.25));
  quad(0, 0, cw, ch, 255, 0, 0); // TL = Red
  quad(uprightW - cw, 0, uprightW, ch, 0, 255, 0); // TR = Green
  quad(0, uprightH - ch, cw, uprightH, 0, 0, 255); // BL = Blue
  quad(uprightW - cw, uprightH - ch, uprightW, uprightH, 255, 255, 255); // BR = White
  return buf;
}

/**
 * Inverse-transform an upright RGB buffer into stored pixel orientation for EXIF tag 1..8.
 * Applying EXIF transform N to the returned stored pixels reproduces the upright buffer!
 */
export function applyInverseExifTransform(
  uprightRgb: Buffer,
  uprightW: number,
  uprightH: number,
  orientation: number,
): { stored: Buffer; storedW: number; storedH: number } {
  const swaps = orientation >= 5 && orientation <= 8;
  const storedW = swaps ? uprightH : uprightW;
  const storedH = swaps ? uprightW : uprightH;
  const stored = Buffer.alloc(storedW * storedH * 3);

  for (let sy = 0; sy < storedH; sy++) {
    for (let sx = 0; sx < storedW; sx++) {
      let ux = sx;
      let uy = sy;
      switch (orientation) {
        case 1:
          ux = sx;
          uy = sy;
          break;
        case 2: // flip horizontal
          ux = storedW - 1 - sx;
          uy = sy;
          break;
        case 3: // rotate 180
          ux = storedW - 1 - sx;
          uy = storedH - 1 - sy;
          break;
        case 4: // flip vertical
          ux = sx;
          uy = storedH - 1 - sy;
          break;
        case 5: // transpose
          ux = sy;
          uy = sx;
          break;
        case 6: // rotate 90 CW (stored -> upright: ux = storedH - 1 - sy, uy = sx)
          ux = storedH - 1 - sy;
          uy = sx;
          break;
        case 7: // transverse
          ux = storedH - 1 - sy;
          uy = storedW - 1 - sx;
          break;
        case 8: // rotate 270 CW (stored -> upright: ux = sy, uy = storedW - 1 - sx)
          ux = sy;
          uy = storedW - 1 - sx;
          break;
      }
      const srcOff = (uy * uprightW + ux) * 3;
      const dstOff = (sy * storedW + sx) * 3;
      stored[dstOff] = uprightRgb[srcOff] ?? 0;
      stored[dstOff + 1] = uprightRgb[srcOff + 1] ?? 0;
      stored[dstOff + 2] = uprightRgb[srcOff + 2] ?? 0;
    }
  }
  return { stored, storedW, storedH };
}

/**
 * Create a JPEG with a specified EXIF orientation tag (1..8) and optional GPS IFD + XMP GPS.
 */
export async function createOrientedJpeg(params: {
  uprightW: number;
  uprightH: number;
  orientation: number;
  includeGps?: boolean;
  includeCopyright?: string;
}): Promise<Buffer> {
  const upright = await createCornerLabelledImage(params.uprightW, params.uprightH);
  const { stored, storedW, storedH } = applyInverseExifTransform(
    upright,
    params.uprightW,
    params.uprightH,
    params.orientation,
  );

  // Build minimal valid JPEG with EXIF Orientation using Sharp withMetadata
  const pipe = sharp(stored, { raw: { width: storedW, height: storedH, channels: 3 } })
    .withMetadata({
      orientation: params.orientation,
      exif: {
        IFD0: {
          Make: 'TestCam',
          Model: 'StampdSim',
          Copyright: params.includeCopyright ?? 'Copyright 2026 Test',
        },
        ...(params.includeGps
          ? {
              IFD3: {
                GPSLatitudeRef: 'N',
                GPSLatitude: '12/1 58/1 0/1',
                GPSLongitudeRef: 'E',
                GPSLongitude: '77/1 35/1 0/1',
              },
            }
          : {}),
      },
    })
    .jpeg({ quality: 96, chromaSubsampling: '4:4:4' });

  return pipe.toBuffer();
}

/**
 * Create a split black/white test bitmap for placement contrast tests (A06).
 */
export function createSplitBackgroundBitmap(
  width: number,
  height: number,
  leftColor: number,
  rightColor: number,
): { width: number; height: number; data: Uint8Array } {
  const data = new Uint8Array(width * height * 4);
  const mid = Math.floor(width / 2);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const val = x < mid ? leftColor : rightColor;
      const off = (y * width + x) * 4;
      data[off] = val;
      data[off + 1] = val;
      data[off + 2] = val;
      data[off + 3] = 255;
    }
  }
  return { width, height, data };
}

/**
 * Create a solid bitmap with a high-frequency checkerboard busy patch in a rectangle (A05).
 */
export function createSceneWithBusyRegion(params: {
  width: number;
  height: number;
  bgValue: number;
  busyRect: { x: number; y: number; w: number; h: number };
}): { width: number; height: number; data: Uint8Array } {
  const { width, height, bgValue, busyRect } = params;
  const data = new Uint8Array(width * height * 4);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      let val = bgValue;
      if (
        x >= busyRect.x &&
        x < busyRect.x + busyRect.w &&
        y >= busyRect.y &&
        y < busyRect.y + busyRect.h
      ) {
        val = ((Math.floor(x / 4) + Math.floor(y / 4)) % 2 === 0) ? 20 : 235;
      }
      const off = (y * width + x) * 4;
      data[off] = val;
      data[off + 1] = val;
      data[off + 2] = val;
      data[off + 3] = 255;
    }
  }
  return { width, height, data };
}

export async function createSolidLogoBitmap(
  width: number,
  height: number,
  r: number,
  g: number,
  b: number,
  a = 255,
): Promise<{ width: number; height: number; data: Uint8Array }> {
  const data = new Uint8Array(width * height * 4);
  for (let i = 0; i < width * height; i++) {
    data[i * 4] = r;
    data[i * 4 + 1] = g;
    data[i * 4 + 2] = b;
    data[i * 4 + 3] = a;
  }
  return { width, height, data };
}
