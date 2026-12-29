import { parentPort } from 'node:worker_threads';
import sharp from 'sharp';
import { WORKER_DEFAULTS } from '../shared/defaults';
import { exportSingleImage } from '../imaging/composite';
import type {
  ExportSettings,
  Rect,
  SecondaryTextSettings,
  TrimBox,
  WarningCode,
} from '../shared/types';

sharp.concurrency(1);
sharp.cache({
  memory: Math.floor(WORKER_DEFAULTS.libvipsCacheMemoryMb / 2),
  items: Math.floor(WORKER_DEFAULTS.libvipsCacheItems / 2),
  files: 10,
});

export interface ExportTask {
  taskId: string;
  itemId: string;
  sourcePath: string;
  destinationPath: string;
  logoFilePath: string;
  logoDigest: string;
  logoIsSvg: boolean;
  trimAlpha: boolean;
  trimBox: TrimBox;
  svgViewBox?: { minX: number; minY: number; width: number; height: number };
  rect: Rect;
  opacity: number;
  exportSettings: ExportSettings;
  secondaryText?: SecondaryTextSettings;
}

export interface ExportTaskResult {
  taskId: string;
  itemId: string;
  ok: boolean;
  outputBytes?: number;
  warnings?: WarningCode[];
  elapsedMs?: number;
  error?: string;
}

parentPort?.on('message', async (task: ExportTask) => {
  try {
    const res = await exportSingleImage({
      sourcePath: task.sourcePath,
      destinationPath: task.destinationPath,
      logoSpec: {
        input: task.logoFilePath,
        digest: task.logoDigest,
        isSvg: task.logoIsSvg,
        trimAlpha: task.trimAlpha,
        trimBox: task.trimBox,
        svgViewBox: task.svgViewBox,
        targetWidth: task.rect.w,
        targetHeight: task.rect.h,
        opacity: task.opacity,
      },
      rect: task.rect,
      exportSettings: task.exportSettings,
      secondaryText: task.secondaryText,
    });

    parentPort?.postMessage({
      taskId: task.taskId,
      itemId: task.itemId,
      ok: true,
      outputBytes: res.outputBytes,
      warnings: res.warnings,
      elapsedMs: res.elapsedMs,
    } satisfies ExportTaskResult);
  } catch (err) {
    parentPort?.postMessage({
      taskId: task.taskId,
      itemId: task.itemId,
      ok: false,
      error: err instanceof Error ? err.message : String(err),
    } satisfies ExportTaskResult);
  }
});
