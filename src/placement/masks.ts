import fs from 'node:fs/promises';
import path from 'node:path';
import crypto from 'node:crypto';
import type { ManualExclusionZone, ModelManifest } from '../shared/types';
import { ModelManifestSchema } from '../shared/schemas';
import type { RgbaBitmap } from '../imaging/proxy';

/** Bitmask flags in proxy coordinates */
export const MASK_BIT = {
  NONE: 0,
  MANUAL: 1 << 0,
  FACE: 1 << 1,
  SIGN: 1 << 2,
  PROTECTED: 1 << 3,
} as const;

export interface ProtectionMaskSet {
  width: number;
  height: number;
  /** Combined bitmask per pixel in proxy coordinates */
  bits: Uint8Array;
  hasSemanticMasks: boolean;
  hasManualMasks: boolean;
  source: 'none' | 'manual' | 'onnx';
  modelName?: string;
  fallbackNotice?: string;
}

export function createEmptyMaskSet(width: number, height: number): ProtectionMaskSet {
  return {
    width,
    height,
    bits: new Uint8Array(width * height),
    hasSemanticMasks: false,
    hasManualMasks: false,
    source: 'none',
    fallbackNotice: 'Texture and contrast only',
  };
}

/**
 * Paint normalized manual exclusion zones into the proxy bitmask.
 */
export function applyManualExclusions(
  maskSet: ProtectionMaskSet,
  zones: ManualExclusionZone[],
): ProtectionMaskSet {
  if (zones.length === 0) return maskSet;

  const { width: w, height: h, bits } = maskSet;
  for (const zone of zones) {
    const x0 = Math.max(0, Math.floor(zone.rect.x * w));
    const y0 = Math.max(0, Math.floor(zone.rect.y * h));
    const x1 = Math.min(w, Math.ceil((zone.rect.x + zone.rect.w) * w));
    const y1 = Math.min(h, Math.ceil((zone.rect.y + zone.rect.h) * h));
    for (let y = y0; y < y1; y++) {
      const row = y * w;
      for (let x = x0; x < x1; x++) {
        bits[row + x] = (bits[row + x] ?? 0) | MASK_BIT.MANUAL;
      }
    }
  }

  return {
    ...maskSet,
    hasManualMasks: true,
    source: maskSet.hasSemanticMasks ? 'onnx' : 'manual',
  };
}

/**
 * Dilate a specific bit flag inside a mask by radiusPx using a square kernel
 * (fast two-pass separable dilation).
 */
export function dilateMaskBit(
  bits: Uint8Array,
  width: number,
  height: number,
  bit: number,
  radiusPx: number,
): void {
  if (radiusPx <= 0) return;

  const temp = new Uint8Array(width * height);
  // Horizontal pass
  for (let y = 0; y < height; y++) {
    const row = y * width;
    for (let x = 0; x < width; x++) {
      let found = 0;
      const x0 = Math.max(0, x - radiusPx);
      const x1 = Math.min(width - 1, x + radiusPx);
      for (let ix = x0; ix <= x1; ix++) {
        if ((bits[row + ix] ?? 0) & bit) {
          found = 1;
          break;
        }
      }
      temp[row + x] = found;
    }
  }

  // Vertical pass
  for (let y = 0; y < height; y++) {
    const y0 = Math.max(0, y - radiusPx);
    const y1 = Math.min(height - 1, y + radiusPx);
    const row = y * width;
    for (let x = 0; x < width; x++) {
      for (let iy = y0; iy <= y1; iy++) {
        if (temp[iy * width + x]) {
          bits[row + x] = (bits[row + x] ?? 0) | bit;
          break;
        }
      }
    }
  }
}

export interface OnnxLoadStatus {
  available: boolean;
  manifest?: ModelManifest;
  error?: string;
}

/**
 * Optional local ONNX Runtime CPU segmentation adapter.
 * Never downloads weights, never claims semantic recognition when unavailable,
 * verifies SHA-256 checksum against the manifest before running inference.
 */
export class OnnxSegmentationAdapter {
  private manifest: ModelManifest | null = null;
  private modelDir: string | null = null;
  private session: unknown = null;
  private ort: unknown = null;

  async load(manifestPath: string): Promise<OnnxLoadStatus> {
    try {
      const rawJson = await fs.readFile(manifestPath, 'utf8');
      const parsed = ModelManifestSchema.parse(JSON.parse(rawJson));
      const modelDir = path.dirname(manifestPath);
      const modelPath = path.resolve(modelDir, parsed.modelFile);

      // Guard against path traversal in model manifest
      if (!modelPath.startsWith(path.resolve(modelDir))) {
        return { available: false, error: 'Model file escapes manifest directory.' };
      }

      // Verify weights file exists and matches checksum
      const modelBytes = await fs.readFile(modelPath);
      const actualHash = crypto.createHash('sha256').update(modelBytes).digest('hex');
      if (actualHash.toLowerCase() !== parsed.sha256.toLowerCase()) {
        return {
          available: false,
          error: `Model checksum mismatch (expected ${parsed.sha256.slice(0, 12)}…, got ${actualHash.slice(0, 12)}…).`,
        };
      }

      // Dynamically load optional onnxruntime-node (not bundled if absent)
      let ortModule: {
        InferenceSession: { create: (buf: Buffer, opts: unknown) => Promise<unknown> };
        Tensor: unknown;
      };
      try {
        const pkgName = 'onnxruntime-node';
        ortModule = (await import(pkgName)) as unknown as typeof ortModule;
      } catch {
        return {
          available: false,
          manifest: parsed,
          error: 'Optional onnxruntime-node package is not installed.',
        };
      }

      this.session = await ortModule.InferenceSession.create(modelBytes, {
        executionProviders: ['cpu'],
      });
      this.ort = ortModule;
      this.manifest = parsed;
      this.modelDir = modelDir;
      return { available: true, manifest: parsed };
    } catch (err) {
      this.manifest = null;
      this.session = null;
      return {
        available: false,
        error: err instanceof Error ? err.message : 'Unable to load ONNX segmentation model.',
      };
    }
  }

  isReady(): boolean {
    return Boolean(this.session && this.manifest && this.ort && this.modelDir);
  }

  getManifest(): ModelManifest | null {
    return this.manifest;
  }

  /**
   * Run segmentation on a proxy bitmap with letterbox preprocessing and reversal.
   * Falls back cleanly to an empty mask set with honest notice if inference fails.
   */
  async segment(proxy: RgbaBitmap): Promise<ProtectionMaskSet> {
    if (!this.isReady() || !this.manifest || !this.session || !this.ort) {
      return createEmptyMaskSet(proxy.width, proxy.height);
    }

    try {
      const m = this.manifest;
      const size = m.inputSize;
      const scale = Math.min(size / proxy.width, size / proxy.height);
      const scaledW = Math.max(1, Math.round(proxy.width * scale));
      const scaledH = Math.max(1, Math.round(proxy.height * scale));
      const padX = Math.floor((size - scaledW) / 2);
      const padY = Math.floor((size - scaledH) / 2);

      // Prepare CHW float32 letterboxed input normalized [0, 1]
      const input = new Float32Array(3 * size * size);
      const planeSize = size * size;
      for (let dy = 0; dy < scaledH; dy++) {
        const sy = Math.min(proxy.height - 1, Math.floor(dy / scale));
        for (let dx = 0; dx < scaledW; dx++) {
          const sx = Math.min(proxy.width - 1, Math.floor(dx / scale));
          const pOff = (sy * proxy.width + sx) * 4;
          const outIdx = (dy + padY) * size + (dx + padX);
          input[outIdx] = (proxy.data[pOff] ?? 0) / 255;
          input[planeSize + outIdx] = (proxy.data[pOff + 1] ?? 0) / 255;
          input[2 * planeSize + outIdx] = (proxy.data[pOff + 2] ?? 0) / 255;
        }
      }

      const ortTyped = this.ort as {
        Tensor: new (type: string, data: Float32Array, dims: number[]) => unknown;
      };
      const sessionTyped = this.session as {
        run: (feeds: Record<string, unknown>) => Promise<Record<string, { data: ArrayLike<number>; dims: number[] }>>;
      };

      const tensor = new ortTyped.Tensor('float32', input, [1, 3, size, size]);
      const outputs = await sessionTyped.run({ [m.inputName]: tensor });
      const out = outputs[m.outputName];
      if (!out) {
        throw new Error(`Model output "${m.outputName}" not found.`);
      }

      const outMask = new Uint8Array(proxy.width * proxy.height);
      const categoryByIndex = new Map<number, { bit: number; minConf: number }>();
      for (const cls of Object.values(m.classes)) {
        const bit =
          cls.category === 'face'
            ? MASK_BIT.FACE
            : cls.category === 'sign'
              ? MASK_BIT.SIGN
              : cls.category === 'protected'
                ? MASK_BIT.PROTECTED
                : MASK_BIT.NONE;
        if (bit !== MASK_BIT.NONE) {
          categoryByIndex.set(cls.index, { bit, minConf: cls.minConfidence ?? 0.5 });
        }
      }

      // Map model output back through letterbox reversal into proxy coordinates
      if (m.outputLayout === 'indices') {
        const oh = out.dims[out.dims.length - 2] ?? size;
        const ow = out.dims[out.dims.length - 1] ?? size;
        for (let py = 0; py < proxy.height; py++) {
          const ly = Math.min(size - 1, Math.floor(py * scale) + padY);
          const oy = Math.min(oh - 1, Math.floor((ly / size) * oh));
          for (let px = 0; px < proxy.width; px++) {
            const lx = Math.min(size - 1, Math.floor(px * scale) + padX);
            const ox = Math.min(ow - 1, Math.floor((lx / size) * ow));
            const clsIdx = Number(out.data[oy * ow + ox] ?? -1);
            const mapped = categoryByIndex.get(clsIdx);
            if (mapped) {
              outMask[py * proxy.width + px] = (outMask[py * proxy.width + px] ?? 0) | mapped.bit;
            }
          }
        }
      } else {
        // CHW logits/probs [1, C, H, W]
        const channels = out.dims[1] ?? 1;
        const oh = out.dims[2] ?? size;
        const ow = out.dims[3] ?? size;
        const oPlane = oh * ow;
        for (let py = 0; py < proxy.height; py++) {
          const ly = Math.min(size - 1, Math.floor(py * scale) + padY);
          const oy = Math.min(oh - 1, Math.floor((ly / size) * oh));
          for (let px = 0; px < proxy.width; px++) {
            const lx = Math.min(size - 1, Math.floor(px * scale) + padX);
            const ox = Math.min(ow - 1, Math.floor((lx / size) * ow));
            const spatialIdx = oy * ow + ox;
            let bestCls = 0;
            let bestVal = -Infinity;
            for (let c = 0; c < channels; c++) {
              const v = Number(out.data[c * oPlane + spatialIdx] ?? -Infinity);
              if (v > bestVal) {
                bestVal = v;
                bestCls = c;
              }
            }
            const mapped = categoryByIndex.get(bestCls);
            if (mapped && bestVal >= mapped.minConf) {
              outMask[py * proxy.width + px] = (outMask[py * proxy.width + px] ?? 0) | mapped.bit;
            }
          }
        }
      }

      const dilation = m.dilationPx ?? 3;
      dilateMaskBit(outMask, proxy.width, proxy.height, MASK_BIT.FACE, dilation);
      dilateMaskBit(outMask, proxy.width, proxy.height, MASK_BIT.SIGN, dilation);
      dilateMaskBit(outMask, proxy.width, proxy.height, MASK_BIT.PROTECTED, dilation);

      return {
        width: proxy.width,
        height: proxy.height,
        bits: outMask,
        hasSemanticMasks: true,
        hasManualMasks: false,
        source: 'onnx',
        modelName: m.name,
      };
    } catch (err) {
      const fallback = createEmptyMaskSet(proxy.width, proxy.height);
      fallback.fallbackNotice = `Texture and contrast only (${err instanceof Error ? err.message : 'inference failed'})`;
      return fallback;
    }
  }
}
