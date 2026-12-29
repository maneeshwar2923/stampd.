import { parentPort } from 'node:worker_threads';
import sharp from 'sharp';
import { BRAND } from '../shared/brand';
import { WORKER_DEFAULTS } from '../shared/defaults';
import { resolveLogoSizing } from '../shared/geometry';
import { buildAnalysisProxy, rasterizeLogoBitmap } from '../imaging/proxy';
import { extractProxyFeatures } from '../placement/features';
import {
  applyManualExclusions,
  createEmptyMaskSet,
  OnnxSegmentationAdapter,
} from '../placement/masks';
import { prepareLogoSample } from '../placement/scoring';
import { planPlacement } from '../placement/planner';
import type {
  ManualExclusionZone,
  Orientation,
  OrientationSettings,
  PlacementPlan,
  TrimBox,
} from '../shared/types';

sharp.concurrency(1);
sharp.cache({ memory: 64, items: 20, files: 10 });

export interface AnalysisLogoInput {
  id: string;
  filePath: string;
  digest: string;
  isSvg: boolean;
  originalWidth: number;
  originalHeight: number;
  trimBox: TrimBox;
  svgViewBox?: { minX: number; minY: number; width: number; height: number };
}

export interface AnalysisTask {
  taskId: string;
  itemId: string;
  sourcePath: string;
  sourceDigest: string;
  orientation: Orientation;
  presetId: string;
  presetRevision: number;
  settings: OrientationSettings;
  logo: AnalysisLogoInput;
  lightLogo?: AnalysisLogoInput | null;
  darkLogo?: AnalysisLogoInput | null;
  exclusionZones: ManualExclusionZone[];
  modelManifestPath?: string | null;
}

export interface AnalysisResultMessage {
  taskId: string;
  itemId: string;
  ok: boolean;
  plan?: PlacementPlan;
  error?: string;
}

const onnxAdapter = new OnnxSegmentationAdapter();
let loadedManifestPath: string | null = null;

async function handleTask(task: AnalysisTask): Promise<AnalysisResultMessage> {
  const start = performance.now();
  try {
    // Optionally load local ONNX model if configured
    if (task.modelManifestPath && task.modelManifestPath !== loadedManifestPath) {
      await onnxAdapter.load(task.modelManifestPath);
      loadedManifestPath = task.modelManifestPath;
    }

    const proxy = await buildAnalysisProxy(task.sourcePath);
    const features = extractProxyFeatures(proxy.bitmap);

    let masks = onnxAdapter.isReady()
      ? await onnxAdapter.segment(proxy.bitmap)
      : createEmptyMaskSet(proxy.bitmap.width, proxy.bitmap.height);

    if (task.exclusionZones.length > 0) {
      masks = applyManualExclusions(masks, task.exclusionZones);
    }

    const logoW = task.settings.trimAlpha ? task.logo.trimBox.width : task.logo.originalWidth;
    const logoH = task.settings.trimAlpha ? task.logo.trimBox.height : task.logo.originalHeight;

    const sizing = resolveLogoSizing({
      imageWidth: proxy.originalWidth,
      imageHeight: proxy.originalHeight,
      logoWidth: logoW,
      logoHeight: logoH,
      isVector: task.logo.isSvg,
      settings: task.settings,
    });
    if (sizing.error) {
      throw new Error(sizing.error);
    }

    const proxyLogoW = Math.max(1, Math.round(sizing.effectiveWidth * proxy.scaleX));
    const proxyLogoH = Math.max(1, Math.round(sizing.effectiveHeight * proxy.scaleY));

    const logoBitmap = await rasterizeLogoBitmap({
      logoInput: task.logo.filePath,
      isSvg: task.logo.isSvg,
      trimAlpha: task.settings.trimAlpha,
      trimBox: task.logo.trimBox,
      svgViewBox: task.logo.svgViewBox,
      targetWidth: proxyLogoW,
      targetHeight: proxyLogoH,
    });
    const logoSample = prepareLogoSample(logoBitmap);

    const lightSample = task.lightLogo
      ? prepareLogoSample(
          await rasterizeLogoBitmap({
            logoInput: task.lightLogo.filePath,
            isSvg: task.lightLogo.isSvg,
            trimAlpha: task.settings.trimAlpha,
            trimBox: task.lightLogo.trimBox,
            svgViewBox: task.lightLogo.svgViewBox,
            targetWidth: proxyLogoW,
            targetHeight: proxyLogoH,
          }),
        )
      : null;

    const darkSample = task.darkLogo
      ? prepareLogoSample(
          await rasterizeLogoBitmap({
            logoInput: task.darkLogo.filePath,
            isSvg: task.darkLogo.isSvg,
            trimAlpha: task.settings.trimAlpha,
            trimBox: task.darkLogo.trimBox,
            svgViewBox: task.darkLogo.svgViewBox,
            targetWidth: proxyLogoW,
            targetHeight: proxyLogoH,
          }),
        )
      : null;

    const placed = planPlacement({
      imageWidth: proxy.originalWidth,
      imageHeight: proxy.originalHeight,
      logoWidth: logoW,
      logoHeight: logoH,
      isVector: task.logo.isSvg,
      settings: task.settings,
      features,
      logoSample,
      lightLogoSample: lightSample,
      darkLogoSample: darkSample,
      masks,
    });

    const plan: PlacementPlan = {
      itemId: task.itemId,
      sourceDigest: task.sourceDigest,
      logoId: task.logo.id,
      logoDigest: task.logo.digest,
      presetId: task.presetId,
      presetRevision: task.presetRevision,
      analysisVersion: BRAND.analysisVersion,
      sourceWidth: proxy.originalWidth,
      sourceHeight: proxy.originalHeight,
      orientation: task.orientation,
      mode: task.settings.mode,
      rect: placed.rect,
      requestedWidth: placed.requestedWidth,
      effectiveWidth: placed.effectiveWidth,
      effectiveHeight: placed.effectiveHeight,
      paddingPx: placed.paddingPx,
      opacity: task.settings.opacity,
      anchor: placed.anchor,
      trimAlpha: task.settings.trimAlpha,
      variantUsed: placed.variantUsed,
      scores: placed.scores,
      warningCodes: placed.warningCodes,
      reasons: placed.reasons,
      alternatives: placed.alternatives,
      semanticSource: masks.source,
      semanticModelName: masks.modelName,
      fallbackNotice: masks.fallbackNotice,
      autoApproved: placed.autoApproved,
      manualApproved: false,
      locked: false,
      isManualOverride: false,
      isOutdated: false,
      createdAt: new Date().toISOString(),
      analysisMs: Math.round(performance.now() - start),
    };

    // Keep worker memory bounded
    void WORKER_DEFAULTS;
    return { taskId: task.taskId, itemId: task.itemId, ok: true, plan };
  } catch (err) {
    return {
      taskId: task.taskId,
      itemId: task.itemId,
      ok: false,
      error: err instanceof Error ? err.message : String(err),
    };
  }
}

parentPort?.on('message', (task: AnalysisTask) => {
  handleTask(task).then((res) => parentPort?.postMessage(res));
});
