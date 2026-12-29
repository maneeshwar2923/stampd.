import fs from 'node:fs/promises';
import path from 'node:path';
import crypto from 'node:crypto';
import { Worker } from 'node:worker_threads';
import sharp from 'sharp';
import { BRAND } from '../shared/brand';
import { WORKER_DEFAULTS } from '../shared/defaults';
import {
  ExportSettingsSchema,
  PresetSchema,
  UpdateOverrideSchema,
} from '../shared/schemas';
import {
  computeAnchoredRect,
  normalizedToRect,
  rectToNormalized,
  resolveLogoSizing,
} from '../shared/geometry';
import { computeFileSha256, detectFileFormat, sanitizeSvg } from '../imaging/fileType';
import { measureLogoTrimBox, rewriteSvgViewBox } from '../imaging/alphaTrim';
import { OnnxSegmentationAdapter } from '../placement/masks';
import { LocalStorage } from './storage';
import {
  planExportTargets,
  safeJoinUnderRoot,
  validateDestinationPath,
} from './destination';
import type {
  ExportPreflight,
  ExportResult,
  ExportSettings,
  JobManifest,
  JobProgressEvent,
  LogoAssetInfo,
  ManifestRecord,
  NormalizedRect,
  Orientation,
  PhotoItem,
  Preset,
  ScanOptions,
  SourceStructureSummary,
  WarningCode,
} from '../shared/types';
import type { ScanWorkerMessage } from '../workers/scanWorker';
import type { AnalysisLogoInput, AnalysisResultMessage, AnalysisTask } from '../workers/analysisWorker';
import type { ExportTask, ExportTaskResult } from '../workers/exportWorker';

interface InternalLogoRecord {
  info: LogoAssetInfo;
  filePath: string;
  isSvg: boolean;
  svgViewBox?: { minX: number; minY: number; width: number; height: number };
}

class ThumbnailLru {
  private map = new Map<string, { dataUrl: string; bytes: number }>();
  private totalBytes = 0;

  get(key: string): string | undefined {
    const hit = this.map.get(key);
    if (!hit) return undefined;
    this.map.delete(key);
    this.map.set(key, hit);
    return hit.dataUrl;
  }

  set(key: string, dataUrl: string): void {
    const existing = this.map.get(key);
    if (existing) {
      this.totalBytes -= existing.bytes;
      this.map.delete(key);
    }
    const bytes = dataUrl.length;
    if (bytes > WORKER_DEFAULTS.thumbnailLruMaxBytes) return;
    while (
      this.map.size >= WORKER_DEFAULTS.thumbnailLruMaxEntries ||
      this.totalBytes + bytes > WORKER_DEFAULTS.thumbnailLruMaxBytes
    ) {
      const oldest = this.map.keys().next().value;
      if (!oldest) break;
      const old = this.map.get(oldest);
      if (old) this.totalBytes -= old.bytes;
      this.map.delete(oldest);
    }
    this.map.set(key, { dataUrl, bytes });
    this.totalBytes += bytes;
  }

  clear(): void {
    this.map.clear();
    this.totalBytes = 0;
  }
}

export class StampdController {
  private storage: LocalStorage;
  private emitProgress: (event: JobProgressEvent) => void;
  private workerDir: string;

  private sourceId: string | null = null;
  private sourceRoot: string | null = null;
  private destinationId: string | null = null;
  private destinationRoot: string | null = null;
  private excludedDirs: string[] = [];
  private stripSubfolderSegment: string | null = null;
  private queueMode = false;

  private items = new Map<string, PhotoItem>();
  private itemPaths = new Map<string, string>();
  private logos = new Map<string, InternalLogoRecord>();
  private presets: Preset[] = [];
  private activePresetId = 'preset-default';

  private thumbnails = new ThumbnailLru();
  private analysisRevision = 0;
  private activeScanWorker: Worker | null = null;
  private activeAnalysisJobId: string | null = null;
  private activeExportJobId: string | null = null;
  private exportPaused = false;
  private exportCancelled = false;
  private analysisCancelled = false;
  private bgExportQueue: Array<{
    itemId: string;
    propertyName: string;
    targetRelativePath: string;
    settings: ExportSettings;
  }> = [];
  private bgExportRunning = false;
  private bgExportTotal = 0;
  private bgExportDone = 0;

  private modelManifestPath: string | null = null;
  private modelStatus: { available: boolean; name?: string; message: string } = {
    available: false,
    message: 'Texture and contrast only',
  };

  constructor(options: {
    userDataDir: string;
    workerDir: string;
    emitProgress: (event: JobProgressEvent) => void;
  }) {
    this.storage = new LocalStorage(options.userDataDir);
    this.workerDir = options.workerDir;
    this.emitProgress = options.emitProgress;
  }

  async init(): Promise<void> {
    sharp.cache({
      memory: WORKER_DEFAULTS.libvipsCacheMemoryMb,
      items: WORKER_DEFAULTS.libvipsCacheItems,
      files: 20,
    });
    this.presets = await this.storage.loadPresets();
    if (this.presets.length > 0 && !this.presets.some((p) => p.id === this.activePresetId)) {
      this.activePresetId = this.presets[0]!.id;
    }
  }

  getActivePreset(): Preset {
    const found = this.presets.find((p) => p.id === this.activePresetId);
    if (found) return found;
    return this.presets[0]!;
  }

  getInitialState() {
    return {
      brand: BRAND,
      presets: this.presets,
      activePresetId: this.activePresetId,
      modelStatus: this.modelStatus,
      source: this.sourceRoot
        ? { id: this.sourceId, name: path.basename(this.sourceRoot) }
        : null,
      destination: this.destinationRoot
        ? { id: this.destinationId, name: path.basename(this.destinationRoot) }
        : null,
    };
  }

  async registerSourceFolder(folderPath: string): Promise<{
    id: string;
    name: string;
    suggestedDestinationName: string;
    suggestedDestinationId: string;
  }> {
    const resolved = path.resolve(folderPath);
    const stat = await fs.stat(resolved);
    if (!stat.isDirectory()) {
      throw new Error('Selected path is not a folder.');
    }

    this.sourceId = `src-${crypto.randomBytes(6).toString('hex')}`;
    this.sourceRoot = resolved;
    this.excludedDirs = [];
    this.stripSubfolderSegment = null;
    this.queueMode = false;
    this.bgExportQueue = [];
    this.bgExportRunning = false;
    this.bgExportTotal = 0;
    this.bgExportDone = 0;
    this.thumbnails.clear();
    this.items.clear();
    this.itemPaths.clear();

    // Default to sibling folder named after source plus " — stampd"
    const baseName = path.basename(resolved);
    const parentDir = path.dirname(resolved);
    const suggestedDestPath = path.join(parentDir, `${baseName}${BRAND.outputFolderSuffix}`);
    this.destinationId = `dst-${crypto.randomBytes(6).toString('hex')}`;
    this.destinationRoot = suggestedDestPath;

    return {
      id: this.sourceId,
      name: baseName,
      suggestedDestinationName: path.basename(suggestedDestPath),
      suggestedDestinationId: this.destinationId,
    };
  }

  async registerDestinationFolder(folderPath: string): Promise<{
    id: string;
    name: string;
    safe: boolean;
    reason: string | null;
  }> {
    const resolved = path.resolve(folderPath);
    if (this.sourceRoot) {
      const check = await validateDestinationPath(this.sourceRoot, resolved);
      if (!check.safe) {
        return {
          id: this.destinationId ?? '',
          name: path.basename(resolved),
          safe: false,
          reason: check.reason,
        };
      }
    }
    this.destinationId = `dst-${crypto.randomBytes(6).toString('hex')}`;
    this.destinationRoot = resolved;
    return {
      id: this.destinationId,
      name: path.basename(resolved),
      safe: true,
      reason: null,
    };
  }

  closeSource(): void {
    this.cancel();
    this.sourceId = null;
    this.sourceRoot = null;
    this.destinationId = null;
    this.destinationRoot = null;
    this.excludedDirs = [];
    this.stripSubfolderSegment = null;
    this.queueMode = false;
    this.bgExportQueue = [];
    this.bgExportRunning = false;
    this.bgExportTotal = 0;
    this.bgExportDone = 0;
    this.thumbnails.clear();
    this.items.clear();
    this.itemPaths.clear();
    this.analysisRevision++;
  }

  getSourceName(): string | null {
    return this.sourceRoot ? path.basename(this.sourceRoot) : null;
  }

  getDestinationPath(): string | null {
    return this.destinationRoot;
  }

  async loadLogoFile(filePath: string, existingLogoId?: string): Promise<LogoAssetInfo> {
    const resolved = path.resolve(filePath);
    const stat = await fs.stat(resolved);
    if (!stat.isFile()) {
      throw new Error('Selected logo is not a file.');
    }

    const detected = await detectFileFormat(resolved);
    if (!detected.format) {
      throw new Error(detected.reason ?? 'Unsupported logo file format.');
    }

    const digest = await computeFileSha256(resolved);
    const buf = await fs.readFile(resolved);
    const measured = await measureLogoTrimBox(detected.format === 'svg' ? buf : resolved);

    // Build crisp preview data URL (bounded to 512px) for checkerboard/white/dark display
    let previewDataUrl: string;
    if (detected.format === 'svg') {
      const san = sanitizeSvg(buf);
      if (!san.safe || !san.sanitized || !san.viewBox) {
        throw new Error(`Invalid SVG: ${san.errors.join(' ')}`);
      }
      const trimmedSvg = rewriteSvgViewBox(san.sanitized, san.viewBox, measured.trimBox);
      const pngBuf = await sharp(Buffer.from(trimmedSvg, 'utf8'), { density: 192 })
        .resize(512, 512, { fit: 'inside', withoutEnlargement: true })
        .png()
        .toBuffer();
      previewDataUrl = `data:image/png;base64,${pngBuf.toString('base64')}`;
    } else {
      const pngBuf = await sharp(resolved, { failOn: 'error' })
        .rotate()
        .extract({
          left: measured.trimBox.left,
          top: measured.trimBox.top,
          width: measured.trimBox.width,
          height: measured.trimBox.height,
        })
        .resize(512, 512, { fit: 'inside', withoutEnlargement: true })
        .png()
        .toBuffer();
      previewDataUrl = `data:image/png;base64,${pngBuf.toString('base64')}`;
    }

    let qualityWarning: string | undefined;
    if (!measured.isSvg && measured.trimBox.width < 600) {
      qualityWarning = `Small raster logo (${measured.trimBox.width} px visible width) may be capped or soft on high-resolution images.`;
    } else if (measured.isOpaque) {
      qualityWarning = 'Logo has no transparency — opaque background will be preserved intact.';
    } else if (measured.hasMissingFonts) {
      qualityWarning = 'SVG references fonts that may not be installed offline.';
    }

    const id = existingLogoId ?? `logo-${crypto.randomBytes(6).toString('hex')}`;
    const info: LogoAssetInfo = {
      id,
      fileName: path.basename(resolved),
      format: detected.format,
      digest,
      byteSize: stat.size,
      originalWidth: measured.originalWidth,
      originalHeight: measured.originalHeight,
      trimBox: measured.trimBox,
      hasAlpha: measured.hasAlpha,
      isOpaque: measured.isOpaque,
      hasMissingFonts: measured.hasMissingFonts,
      qualityWarning,
      status: 'ok',
      previewDataUrl,
    };

    this.logos.set(id, {
      info,
      filePath: resolved,
      isSvg: detected.format === 'svg',
      svgViewBox: measured.svgViewBox,
    });

    // If logo bytes changed for an existing ID, mark affected plans (even locked!) as outdated
    let invalidatedAny = false;
    for (const item of this.items.values()) {
      if (item.plan && item.plan.logoId === id && item.plan.logoDigest !== digest) {
        item.plan.isOutdated = true;
        item.outdatedReason = 'Logo artwork changed — revalidation required';
        if (item.status === 'ready' || item.status === 'manual') {
          item.status = 'needs-review';
        }
        invalidatedAny = true;
      }
    }
    if (invalidatedAny) {
      this.analysisRevision++;
    }

    return info;
  }

  getLogoInfo(logoId: string): LogoAssetInfo | null {
    return this.logos.get(logoId)?.info ?? null;
  }

  async getLogoFullDataUrl(logoId: string, trimAlpha: boolean): Promise<string | null> {
    const rec = this.logos.get(logoId);
    if (!rec) return null;
    try {
      let pipe: sharp.Sharp;
      if (rec.isSvg) {
        const raw = await fs.readFile(rec.filePath);
        const san = sanitizeSvg(raw);
        if (!san.safe || !san.sanitized || !san.viewBox) return null;
        const svgText =
          trimAlpha && rec.svgViewBox
            ? rewriteSvgViewBox(san.sanitized, rec.svgViewBox, rec.info.trimBox)
            : san.sanitized;
        pipe = sharp(Buffer.from(svgText, 'utf8'), { density: 288 });
      } else {
        pipe = sharp(rec.filePath, { failOn: 'none' }).rotate();
        if (trimAlpha) {
          pipe = pipe.extract({
            left: rec.info.trimBox.left,
            top: rec.info.trimBox.top,
            width: rec.info.trimBox.width,
            height: rec.info.trimBox.height,
          });
        }
      }
      const buf = await pipe
        .resize(1200, 1200, { fit: 'inside', withoutEnlargement: true })
        .png()
        .toBuffer();
      return `data:image/png;base64,${buf.toString('base64')}`;
    } catch {
      return null;
    }
  }

  async setExcludedDirs(excludedDirs: string[]): Promise<void> {
    this.excludedDirs = excludedDirs;
  }

  /**
   * Fast shallow (depth 2) inspection to detect multi-property folders
   * and repeated inner subfolder names (e.g. "edited", "raw").
   */
  async inspectSourceStructure(sourceId: string): Promise<SourceStructureSummary> {
    if (!this.sourceRoot || sourceId !== this.sourceId) {
      throw new Error('Invalid source selection ID.');
    }

    const topEntries = await fs.readdir(this.sourceRoot, { withFileTypes: true });
    const topLevelSubfolders: string[] = [];
    let hasRootImages = false;
    const subCounts = new Map<string, { name: string; count: number; hasImages: boolean }>();
    const imgExtRe = /\.(jpe?g|png|webp|tiff?)$/i;

    for (const entry of topEntries) {
      const lower = entry.name.toLowerCase();
      if (lower.startsWith('.') || lower === 'thumbs.db' || lower === 'desktop.ini') continue;
      if (entry.isFile() && imgExtRe.test(entry.name)) {
        hasRootImages = true;
      } else if (entry.isDirectory()) {
        topLevelSubfolders.push(entry.name);
        try {
          const innerEntries = await fs.readdir(path.join(this.sourceRoot, entry.name), {
            withFileTypes: true,
          });
          const seenInProp = new Set<string>();
          for (const inner of innerEntries) {
            if (!inner.isDirectory()) continue;
            const iLower = inner.name.toLowerCase();
            if (iLower.startsWith('.') || seenInProp.has(iLower)) continue;
            seenInProp.add(iLower);
            let hasImgs = false;
            try {
              const deep = await fs.readdir(path.join(this.sourceRoot, entry.name, inner.name));
              hasImgs = deep.some((f) => imgExtRe.test(f));
            } catch {
              hasImgs = false;
            }
            const prev = subCounts.get(iLower);
            if (prev) {
              prev.count++;
              prev.hasImages = prev.hasImages || hasImgs;
            } else {
              subCounts.set(iLower, { name: inner.name, count: 1, hasImages: hasImgs });
            }
          }
        } catch {
          // Skip unreadable subfolder cleanly
        }
      }
    }

    topLevelSubfolders.sort((a, b) => a.localeCompare(b));
    const commonSubfolders = Array.from(subCounts.values())
      .map((s) => ({ name: s.name, propertyCount: s.count, hasImages: s.hasImages }))
      .sort((a, b) => b.propertyCount - a.propertyCount || a.name.localeCompare(b.name));

    const isLikelyQueue =
      topLevelSubfolders.length >= 2 &&
      (!hasRootImages || commonSubfolders.some((s) => s.propertyCount >= 2));

    return {
      topLevelSubfolders,
      hasRootImages,
      commonSubfolders,
      isLikelyQueue,
    };
  }

  async startScan(
    sourceId: string,
    scanOptions?: Partial<ScanOptions>,
  ): Promise<{ jobId: string; total: number }> {
    if (!this.sourceRoot || sourceId !== this.sourceId) {
      throw new Error('Invalid source selection ID.');
    }

    this.cancelScan();
    this.queueMode = Boolean(scanOptions?.queueMode);
    this.stripSubfolderSegment = scanOptions?.stripSubfolderSegment ?? null;
    const jobId = `scan-${crypto.randomBytes(4).toString('hex')}`;
    const sourceRoot = this.sourceRoot;
    const excludedLogoPaths = Array.from(this.logos.values()).map((l) => l.filePath);

    // Load previous manifest for resuming / restoring locks & manual overrides
    const priorManifest = await this.storage.loadManifest(sourceRoot);
    const priorByRel = new Map<string, ManifestRecord>();
    if (priorManifest) {
      for (const r of priorManifest.items) {
        priorByRel.set(r.relativePath.toLowerCase(), r);
      }
    }

    this.items.clear();
    this.itemPaths.clear();
    this.emitProgress({
      jobId,
      kind: 'scan',
      phase: 'started',
      current: 0,
      total: 0,
      message: 'Scanning folder tree…',
    });

    const workerPath = path.join(this.workerDir, 'scanWorker.cjs');
    const worker = new Worker(workerPath, {
      workerData: {
        sourceRoot,
        excludedDirs: this.excludedDirs,
        excludedLogoPaths,
        queueMode: this.queueMode,
        includeFolderNames: scanOptions?.includeFolderNames ?? [],
        excludeFolderNames: scanOptions?.excludeFolderNames ?? [],
      },
    });
    this.activeScanWorker = worker;

    return new Promise((resolve, reject) => {
      let count = 0;

      worker.on('message', (msg: ScanWorkerMessage) => {
        if (msg.type === 'item' && msg.item) {
          const item = msg.item;
          const prior = priorByRel.get(item.relativePath.toLowerCase());
          if (prior) {
            item.excluded = prior.excluded;
            item.exclusionZones = prior.exclusionZones ?? [];
            item.exportStatus = prior.exportStatus ?? 'none';
            item.exportRelativePath = prior.exportRelativePath ?? null;
            if (prior.sourceDigest && item.sourceDigest && prior.sourceDigest !== item.sourceDigest) {
              item.outdatedReason = 'Source file bytes changed since last review';
            }
          }

          this.items.set(item.id, item);
          this.itemPaths.set(item.id, safeJoinUnderRoot(sourceRoot, item.relativePath));
          count++;

          this.emitProgress({
            jobId,
            kind: 'scan',
            phase: 'item',
            current: count,
            total: count,
            message: `Scanned ${count} file${count === 1 ? '' : 's'}…`,
            item,
          });
        } else if (msg.type === 'done') {
          this.activeScanWorker = null;
          this.emitProgress({
            jobId,
            kind: 'scan',
            phase: 'completed',
            current: count,
            total: count,
            message: `Scan complete — ${count} item${count === 1 ? '' : 's'} found`,
          });
          resolve({ jobId, total: count });
        } else if (msg.type === 'error') {
          this.activeScanWorker = null;
          this.emitProgress({
            jobId,
            kind: 'scan',
            phase: 'error',
            current: count,
            total: count,
            message: msg.error ?? 'Scan failed.',
          });
          reject(new Error(msg.error ?? 'Scan failed.'));
        }
      });

      worker.on('error', (err) => {
        this.activeScanWorker = null;
        reject(err);
      });
    });
  }

  cancelScan(): void {
    if (this.activeScanWorker) {
      this.activeScanWorker.terminate().catch(() => {});
      this.activeScanWorker = null;
    }
  }

  getItems(): PhotoItem[] {
    return Array.from(this.items.values());
  }

  async getPreview(
    itemId: string,
    mode: 'thumbnail' | 'preview',
  ): Promise<{ dataUrl: string; width: number; height: number } | null> {
    const filePath = this.itemPaths.get(itemId);
    const item = this.items.get(itemId);
    if (!filePath || !item || item.status === 'unsupported') return null;

    const maxEdge =
      mode === 'thumbnail' ? WORKER_DEFAULTS.thumbnailMaxSize : WORKER_DEFAULTS.maxPreviewEdge;
    const cacheKey = `${itemId}|${item.modifiedMs}|${mode}`;

    if (mode === 'thumbnail') {
      const hit = this.thumbnails.get(cacheKey);
      if (hit) return { dataUrl: hit, width: item.uprightWidth, height: item.uprightHeight };
    }

    try {
      const buf = await sharp(filePath, { failOn: 'none', limitInputPixels: false })
        .rotate()
        .resize(maxEdge, maxEdge, { fit: 'inside', withoutEnlargement: true })
        .toColorspace('srgb')
        .jpeg({ quality: mode === 'thumbnail' ? 76 : 90, chromaSubsampling: mode === 'thumbnail' ? '4:2:0' : '4:4:4' })
        .toBuffer();

      const dataUrl = `data:image/jpeg;base64,${buf.toString('base64')}`;
      if (mode === 'thumbnail') {
        this.thumbnails.set(cacheKey, dataUrl);
      }
      return { dataUrl, width: item.uprightWidth, height: item.uprightHeight };
    } catch {
      return null;
    }
  }

  /**
   * Resolve the effective logo record for a given orientation tab.
   */
  private resolveLogoForOrientation(preset: Preset, orientation: Orientation): InternalLogoRecord | null {
    const settings = preset.orientations[orientation];
    const overrideId = settings.logoOverrideId;
    if (overrideId) {
      return this.logos.get(overrideId) ?? null;
    }
    const sharedId = preset.sharedLogoAsset?.id;
    if (sharedId) {
      return this.logos.get(sharedId) ?? null;
    }
    // Fallback to first loaded logo ONLY if preset had no bound asset ref
    if (!preset.sharedLogoAsset && this.logos.size > 0) {
      return this.logos.values().next().value ?? null;
    }
    return null;
  }

  private toAnalysisLogoInput(rec: InternalLogoRecord): AnalysisLogoInput {
    return {
      id: rec.info.id,
      filePath: rec.filePath,
      digest: rec.info.digest,
      isSvg: rec.isSvg,
      originalWidth: rec.info.originalWidth,
      originalHeight: rec.info.originalHeight,
      trimBox: rec.info.trimBox,
      svgViewBox: rec.svgViewBox,
    };
  }

  async analyseBatch(params?: {
    itemIds?: string[];
    orientations?: Orientation[];
    forceUnlocked?: boolean;
  }): Promise<{ jobId: string; analysed: number; cancelled: boolean }> {
    const preset = this.getActivePreset();
    const revision = ++this.analysisRevision;
    const jobId = `ana-${crypto.randomBytes(4).toString('hex')}`;
    this.activeAnalysisJobId = jobId;
    this.analysisCancelled = false;

    const candidates = Array.from(this.items.values()).filter((item) => {
      if (item.status === 'unsupported' || !item.sourceDigest) return false;
      if (params?.itemIds && !params.itemIds.includes(item.id)) return false;
      if (params?.orientations && !params.orientations.includes(item.orientation)) return false;
      // Preserve locked frames unless source or logo bytes changed
      if (item.plan?.locked && !item.outdatedReason) return false;
      return true;
    });

    if (candidates.length === 0) {
      this.emitProgress({
        jobId,
        kind: 'analyse',
        phase: 'completed',
        current: 0,
        total: 0,
        message: 'No images require analysis.',
      });
      return { jobId, analysed: 0, cancelled: false };
    }

    this.emitProgress({
      jobId,
      kind: 'analyse',
      phase: 'started',
      current: 0,
      total: candidates.length,
      message: `Analysing ${candidates.length} photo${candidates.length === 1 ? '' : 's'}…`,
    });

    const workerPath = path.join(this.workerDir, 'analysisWorker.cjs');
    const concurrency = Math.min(WORKER_DEFAULTS.initialAnalysisConcurrency, candidates.length);
    const workers = Array.from({ length: concurrency }, () => new Worker(workerPath));

    let nextIdx = 0;
    let completed = 0;
    let analysed = 0;

    const runWorker = (worker: Worker): Promise<void> =>
      new Promise((resolve) => {
        const dispatch = () => {
          if (this.analysisCancelled || revision !== this.analysisRevision) {
            worker.terminate().catch(() => {});
            resolve();
            return;
          }
          if (nextIdx >= candidates.length) {
            worker.terminate().catch(() => {});
            resolve();
            return;
          }

          const item = candidates[nextIdx++]!;
          const logoRec = this.resolveLogoForOrientation(preset, item.orientation);
          const sourcePath = this.itemPaths.get(item.id);
          if (!logoRec || !sourcePath || !item.sourceDigest) {
            completed++;
            item.status = 'needs-review';
            item.errorMessage = logoRec ? 'Missing source file.' : 'No logo selected for this orientation.';
            this.emitProgress({
              jobId,
              kind: 'analyse',
              phase: 'item',
              current: completed,
              total: candidates.length,
              message: `Analysed ${completed} / ${candidates.length}`,
              item: { id: item.id, status: item.status, errorMessage: item.errorMessage },
            });
            dispatch();
            return;
          }

          const settings = preset.orientations[item.orientation];
          const lightRec = settings.logoVariantLightId
            ? this.logos.get(settings.logoVariantLightId)
            : null;
          const darkRec = settings.logoVariantDarkId
            ? this.logos.get(settings.logoVariantDarkId)
            : null;

          const taskId = `${revision}-${item.id}`;
          const task: AnalysisTask = {
            taskId,
            itemId: item.id,
            sourcePath,
            sourceDigest: item.sourceDigest,
            orientation: item.orientation,
            presetId: preset.id,
            presetRevision: preset.revision,
            settings,
            logo: this.toAnalysisLogoInput(logoRec),
            lightLogo: lightRec ? this.toAnalysisLogoInput(lightRec) : null,
            darkLogo: darkRec ? this.toAnalysisLogoInput(darkRec) : null,
            exclusionZones: item.exclusionZones,
            modelManifestPath: this.modelManifestPath,
          };

          item.status = 'analysing';
          const onMsg = (msg: AnalysisResultMessage) => {
            if (msg.taskId !== taskId) return;
            worker.off('message', onMsg);

            // Drop stale worker results if revision changed
            if (revision !== this.analysisRevision) {
              worker.terminate().catch(() => {});
              resolve();
              return;
            }

            completed++;
            if (msg.ok && msg.plan) {
              analysed++;
              item.plan = msg.plan;
              item.outdatedReason = null;
              item.errorMessage = null;
              item.status = item.excluded
                ? 'excluded'
                : msg.plan.autoApproved
                  ? 'ready'
                  : 'needs-review';
            } else {
              item.status = 'needs-review';
              item.errorMessage = msg.error ?? 'Analysis failed.';
            }

            this.emitProgress({
              jobId,
              kind: 'analyse',
              phase: 'item',
              current: completed,
              total: candidates.length,
              message: `Analysed ${completed} / ${candidates.length}`,
              item: {
                id: item.id,
                status: item.status,
                plan: item.plan,
                errorMessage: item.errorMessage,
                outdatedReason: item.outdatedReason,
              },
            });

            dispatch();
          };

          worker.on('message', onMsg);
          worker.postMessage(task);
        };

        dispatch();
      });

    await Promise.all(workers.map(runWorker));
    await this.persistManifest();

    const cancelled = this.analysisCancelled;
    this.activeAnalysisJobId = null;

    this.emitProgress({
      jobId,
      kind: 'analyse',
      phase: cancelled ? 'cancelled' : 'completed',
      current: completed,
      total: candidates.length,
      message: cancelled
        ? `Analysis cancelled (${completed} / ${candidates.length})`
        : `Analysis complete — ${analysed} photo${analysed === 1 ? '' : 's'} scored`,
    });

    return { jobId, analysed, cancelled };
  }

  async updateOverride(rawPayload: unknown): Promise<PhotoItem> {
    const parsed = UpdateOverrideSchema.parse(rawPayload);
    const item = this.items.get(parsed.itemId);
    if (!item) throw new Error('Photo item not found.');

    const preset = this.getActivePreset();
    const settings = preset.orientations[item.orientation];
    const logoRec = this.resolveLogoForOrientation(preset, item.orientation);

    if (parsed.resetToPreset) {
      item.exclusionZones = parsed.exclusionZones ?? [];
      if (item.plan) {
        item.plan.locked = false;
        item.plan.isManualOverride = false;
        item.plan.manualApproved = false;
      }
      await this.analyseBatch({ itemIds: [item.id], forceUnlocked: true });
      await this.persistManifest();
      return this.items.get(item.id)!;
    }

    if (parsed.excluded !== undefined) {
      item.excluded = parsed.excluded;
      item.status = parsed.excluded
        ? 'excluded'
        : item.plan?.isManualOverride
          ? 'manual'
          : item.plan?.autoApproved || item.plan?.manualApproved
            ? 'ready'
            : 'needs-review';
    }

    if (parsed.exclusionZones !== undefined) {
      item.exclusionZones = parsed.exclusionZones;
    }

    // Create a plan shell if user manually edits before running analysis
    if (!item.plan && logoRec) {
      const logoW = settings.trimAlpha ? logoRec.info.trimBox.width : logoRec.info.originalWidth;
      const logoH = settings.trimAlpha ? logoRec.info.trimBox.height : logoRec.info.originalHeight;
      const sizing = resolveLogoSizing({
        imageWidth: item.uprightWidth,
        imageHeight: item.uprightHeight,
        logoWidth: logoW,
        logoHeight: logoH,
        isVector: logoRec.isSvg,
        settings,
      });
      const rect = computeAnchoredRect({
        imageWidth: item.uprightWidth,
        imageHeight: item.uprightHeight,
        logoWidth: sizing.effectiveWidth,
        logoHeight: sizing.effectiveHeight,
        paddingPx: sizing.paddingPx,
        anchor: settings.anchor,
        customPoint: settings.customPoint,
      });
      item.plan = {
        itemId: item.id,
        sourceDigest: item.sourceDigest ?? '',
        logoId: logoRec.info.id,
        logoDigest: logoRec.info.digest,
        presetId: preset.id,
        presetRevision: preset.revision,
        analysisVersion: BRAND.analysisVersion,
        sourceWidth: item.uprightWidth,
        sourceHeight: item.uprightHeight,
        orientation: item.orientation,
        mode: settings.mode,
        rect,
        requestedWidth: sizing.requestedWidth,
        effectiveWidth: sizing.effectiveWidth,
        effectiveHeight: sizing.effectiveHeight,
        paddingPx: sizing.paddingPx,
        opacity: settings.opacity,
        anchor: settings.anchor,
        trimAlpha: settings.trimAlpha,
        variantUsed: 'default',
        scores: {
          N: 1,
          C: 1,
          P: null,
          A: 1,
          S: 1,
          total: 1,
          activeWeights: { N: 0.3, C: 0.35, P: 0, A: 0.25, S: 0.1 },
        },
        warningCodes: sizing.warnings,
        reasons: [],
        alternatives: [],
        semanticSource: 'none',
        autoApproved: false,
        manualApproved: false,
        locked: false,
        isManualOverride: false,
        isOutdated: false,
        createdAt: new Date().toISOString(),
        analysisMs: 0,
      };
    }

    if (item.plan) {
      if (parsed.rect) {
        item.plan.rect = parsed.rect;
        item.plan.effectiveWidth = parsed.rect.w;
        item.plan.effectiveHeight = parsed.rect.h;
        item.plan.isManualOverride = true;
        item.plan.locked = parsed.locked ?? true; // Lock edited frames by default
        item.plan.manualApproved = true;
        if (!item.excluded) item.status = 'manual';
      }
      if (parsed.opacity !== undefined) {
        item.plan.opacity = parsed.opacity;
        item.plan.isManualOverride = true;
        item.plan.locked = parsed.locked ?? true;
      }
      if (parsed.anchor !== undefined) {
        item.plan.anchor = parsed.anchor;
      }
      if (parsed.variantUsed !== undefined) {
        item.plan.variantUsed = parsed.variantUsed;
        item.plan.isManualOverride = true;
      }
      if (parsed.locked !== undefined) {
        item.plan.locked = parsed.locked;
      }
      if (parsed.manualApproved !== undefined) {
        item.plan.manualApproved = parsed.manualApproved;
        if (parsed.manualApproved && !item.excluded) {
          item.status = item.plan.isManualOverride ? 'manual' : 'ready';
          item.plan.isOutdated = false;
          item.outdatedReason = null;
        }
      }
    }

    await this.persistManifest();
    return item;
  }

  /**
   * Apply a source item's placement rectangle to selected items using normalized coordinates.
   */
  async applyEditToSelected(sourceItemId: string, targetItemIds: string[]): Promise<PhotoItem[]> {
    const source = this.items.get(sourceItemId);
    if (!source?.plan) throw new Error('Source photo has no placement plan to copy.');

    const norm: NormalizedRect = rectToNormalized(
      source.plan.rect,
      source.uprightWidth,
      source.uprightHeight,
    );

    const updated: PhotoItem[] = [];
    for (const targetId of targetItemIds) {
      if (targetId === sourceItemId) continue;
      const target = this.items.get(targetId);
      if (!target || target.status === 'unsupported') continue;

      const mappedRect = normalizedToRect(norm, target.uprightWidth, target.uprightHeight);
      const res = await this.updateOverride({
        itemId: targetId,
        rect: mappedRect,
        opacity: source.plan.opacity,
        anchor: 'custom',
        locked: true,
        manualApproved: true,
      });
      updated.push(res);
    }
    return updated;
  }

  async savePreset(rawPreset: unknown): Promise<Preset[]> {
    const parsed = PresetSchema.parse(rawPreset);
    const idx = this.presets.findIndex((p) => p.id === parsed.id);
    const prev = idx >= 0 ? this.presets[idx] : null;
    const next: Preset = {
      ...parsed,
      revision: (prev?.revision ?? parsed.revision) + (prev ? 1 : 0),
      updatedAt: new Date().toISOString(),
    };

    if (idx >= 0) {
      this.presets[idx] = next;
    } else {
      this.presets.push(next);
    }
    this.activePresetId = next.id;
    await this.storage.savePresets(this.presets);

    // Mark unlocked items whose orientation settings changed as needing reanalysis
    if (prev) {
      this.analysisRevision++;
      const changedOrientations: Orientation[] = [];
      for (const ori of ['landscape', 'portrait', 'square'] as Orientation[]) {
        if (JSON.stringify(prev.orientations[ori]) !== JSON.stringify(next.orientations[ori])) {
          changedOrientations.push(ori);
        }
      }
      const logoChanged = prev.sharedLogoAsset?.digest !== next.sharedLogoAsset?.digest;
      for (const item of this.items.values()) {
        if (!item.plan) continue;
        if (logoChanged || changedOrientations.includes(item.orientation)) {
          if (item.plan.locked && !logoChanged) {
            item.plan.isOutdated = true;
            item.outdatedReason = 'Preset updated (locked placement preserved)';
          } else if (logoChanged) {
            item.plan.isOutdated = true;
            item.outdatedReason = 'Logo changed — revalidation required';
            if (item.status === 'ready' || item.status === 'manual') {
              item.status = 'needs-review';
            }
          } else {
            item.plan.isOutdated = true;
            item.outdatedReason = 'Preset changed — ready to reanalyse';
          }
        }
      }
    }

    return this.presets;
  }

  async deletePreset(presetId: string): Promise<Preset[]> {
    if (this.presets.length <= 1) {
      throw new Error('At least one preset must remain.');
    }
    this.presets = this.presets.filter((p) => p.id !== presetId);
    if (this.activePresetId === presetId) {
      this.activePresetId = this.presets[0]!.id;
    }
    await this.storage.savePresets(this.presets);
    return this.presets;
  }

  setActivePreset(presetId: string): Preset {
    const found = this.presets.find((p) => p.id === presetId);
    if (!found) throw new Error('Preset not found.');
    this.activePresetId = presetId;
    return found;
  }

  async duplicatePreset(presetId: string, newName: string): Promise<Preset[]> {
    const orig = this.presets.find((p) => p.id === presetId);
    if (!orig) throw new Error('Preset not found.');
    const copy: Preset = {
      ...structuredClone(orig),
      id: `preset-${crypto.randomBytes(6).toString('hex')}`,
      name: newName.trim() || `${orig.name} Copy`,
      isBuiltIn: false,
      revision: 1,
      updatedAt: new Date().toISOString(),
    };
    this.presets.push(copy);
    this.activePresetId = copy.id;
    await this.storage.savePresets(this.presets);
    return this.presets;
  }

  async importPresetFromJson(jsonText: string): Promise<Preset> {
    const raw = JSON.parse(jsonText);
    const parsed = PresetSchema.parse(raw);
    const imported: Preset = {
      ...parsed,
      id: `preset-${crypto.randomBytes(6).toString('hex')}`,
      isBuiltIn: false,
      updatedAt: new Date().toISOString(),
    };
    this.presets.push(imported);
    this.activePresetId = imported.id;
    await this.storage.savePresets(this.presets);
    return imported;
  }

  exportPresetToJson(presetId: string): string {
    const preset = this.presets.find((p) => p.id === presetId);
    if (!preset) throw new Error('Preset not found.');
    return JSON.stringify(preset, null, 2);
  }

  async preflightExport(
    rawSettings: unknown,
    selectedIds?: string[],
    propertyName?: string,
  ): Promise<ExportPreflight> {
    const settings = ExportSettingsSchema.parse(rawSettings);
    if (!this.sourceRoot || !this.destinationRoot) {
      throw new Error('Choose source and destination folders first.');
    }

    const safety = await validateDestinationPath(this.sourceRoot, this.destinationRoot);
    const preset = this.getActivePreset();

    const pool = Array.from(this.items.values()).filter((i) => {
      if (propertyName && i.propertyName !== propertyName) return false;
      if (selectedIds && selectedIds.length > 0 && !selectedIds.includes(i.id)) return false;
      return true;
    });

    const exportable: PhotoItem[] = [];
    let pendingReviewCount = 0;
    let excludedCount = 0;
    let unsupportedCount = 0;
    let failedCount = 0;
    let missingLogoCount = 0;
    let gpsWarningCount = 0;
    let highBitDepthCount = 0;
    let alphaFlattenCount = 0;

    for (const item of pool) {
      if (item.status === 'unsupported') {
        unsupportedCount++;
        continue;
      }
      if (item.excluded) {
        excludedCount++;
        continue;
      }
      if (item.exportStatus === 'failed') failedCount++;

      const logoRec = this.resolveLogoForOrientation(preset, item.orientation);
      if (!logoRec) {
        missingLogoCount++;
        continue;
      }

      if (!item.plan || (!item.plan.autoApproved && !item.plan.manualApproved)) {
        pendingReviewCount++;
        continue;
      }

      if (item.hasGps && settings.metadataPolicy === 'preserve') gpsWarningCount++;
      if (item.bitDepth > 8 && (settings.format === 'jpeg' || settings.format === 'webp')) {
        highBitDepthCount++;
      }
      if (item.hasAlpha && settings.format === 'jpeg') alphaFlattenCount++;
      exportable.push(item);
    }

    const { targets, collisions } = await planExportTargets({
      items: exportable,
      destinationRoot: this.destinationRoot,
      exportFormat: settings.format,
      collisionPolicy: settings.collisionPolicy,
      stripSubfolderSegment: this.stripSubfolderSegment,
    });

    const sampleOutputs = Array.from(targets.values())
      .slice(0, 12)
      .map((t) => t.targetRelativePath);

    return {
      destinationName: path.basename(this.destinationRoot),
      readyCount: exportable.length,
      pendingReviewCount,
      excludedCount,
      unsupportedCount,
      failedCount,
      missingLogoCount,
      gpsWarningCount,
      highBitDepthCount,
      alphaFlattenCount,
      collisions,
      sampleOutputs,
      unsafeDestinationReason: safety.safe ? null : safety.reason,
    };
  }

  async exportBatch(params: {
    settings: ExportSettings;
    selectedIds?: string[];
    propertyName?: string;
    propertyNames?: string[];
    skipAlreadyExported?: boolean;
    retryFailedOnly?: boolean;
  }): Promise<ExportResult> {
    const settings = ExportSettingsSchema.parse(params.settings);
    if (!this.sourceRoot || !this.destinationRoot) {
      throw new Error('Choose source and destination folders before exporting.');
    }

    const safety = await validateDestinationPath(this.sourceRoot, this.destinationRoot);
    if (!safety.safe) {
      throw new Error(safety.reason ?? 'Unsafe destination path.');
    }

    const preset = this.getActivePreset();
    const jobId = `exp-${crypto.randomBytes(4).toString('hex')}`;
    this.activeExportJobId = jobId;
    this.exportPaused = false;
    this.exportCancelled = false;

    const startedAt = new Date().toISOString();
    const startMs = performance.now();

    const eligible = Array.from(this.items.values()).filter((item) => {
      if (item.status === 'unsupported' || item.excluded) return false;
      if (params.propertyName && item.propertyName !== params.propertyName) return false;
      if (params.propertyNames && params.propertyNames.length > 0 && !params.propertyNames.includes(item.propertyName)) {
        return false;
      }
      if (params.selectedIds && params.selectedIds.length > 0 && !params.selectedIds.includes(item.id)) {
        return false;
      }
      if (params.skipAlreadyExported && item.exportStatus === 'exported') return false;
      if (params.retryFailedOnly && item.exportStatus !== 'failed') return false;
      if (!item.plan) return false;
      if (!item.plan.autoApproved && !item.plan.manualApproved) return false;
      if (!this.resolveLogoForOrientation(preset, item.orientation)) return false;
      return true;
    });

    const { targets } = await planExportTargets({
      items: eligible,
      destinationRoot: this.destinationRoot,
      exportFormat: settings.format,
      collisionPolicy: settings.collisionPolicy,
      stripSubfolderSegment: this.stripSubfolderSegment,
    });

    await fs.mkdir(this.destinationRoot, { recursive: true });

    const warnings: string[] = [];
    const failures: Array<{ itemId: string; relativePath: string; error: string }> = [];
    let exported = 0;
    let skipped = 0;
    let failed = 0;
    let done = 0;
    let nextIdx = 0;

    this.emitProgress({
      jobId,
      kind: 'export',
      phase: 'started',
      current: 0,
      total: eligible.length,
      message: `Exporting ${eligible.length} photo${eligible.length === 1 ? '' : 's'}…`,
    });

    const workerPath = path.join(this.workerDir, 'exportWorker.cjs');
    const maxWorkers = Math.max(
      1,
      Math.min(WORKER_DEFAULTS.initialExportConcurrency, eligible.length),
    );

    // Check memory pressure dynamically
    const isMemoryPressured = () =>
      process.memoryUsage().rss > WORKER_DEFAULTS.memoryPressureThresholdBytes;

    let activeWorkers = 0;

    const runOne = (worker: Worker, workerIndex: number): Promise<void> =>
      new Promise((resolve) => {
        const dispatch = () => {
          if (this.exportCancelled) {
            worker.terminate().catch(() => {});
            resolve();
            return;
          }

          if (this.exportPaused) {
            setTimeout(dispatch, 150);
            return;
          }

          // Throttle to 1 worker under memory pressure
          if (workerIndex > 0 && isMemoryPressured() && activeWorkers >= 1) {
            setTimeout(dispatch, 200);
            return;
          }

          if (nextIdx >= eligible.length) {
            worker.terminate().catch(() => {});
            resolve();
            return;
          }

          const item = eligible[nextIdx++]!;
          const target = targets.get(item.id)!;

          // Respect skip policy on collisions
          if (target.collision && settings.collisionPolicy === 'skip') {
            done++;
            skipped++;
            item.exportStatus = 'skipped';
            item.exportRelativePath = target.targetRelativePath;
            this.emitProgress({
              jobId,
              kind: 'export',
              phase: 'item',
              current: done,
              total: eligible.length,
              message: `Skipped ${item.fileName} (collision)`,
              item: { id: item.id, exportStatus: 'skipped', exportRelativePath: item.exportRelativePath },
            });
            dispatch();
            return;
          }

          const logoRec = this.resolveLogoForOrientation(preset, item.orientation)!;
          const variantRec =
            item.plan!.variantUsed === 'light' && preset.orientations[item.orientation].logoVariantLightId
              ? (this.logos.get(preset.orientations[item.orientation].logoVariantLightId!) ?? logoRec)
              : item.plan!.variantUsed === 'dark' && preset.orientations[item.orientation].logoVariantDarkId
                ? (this.logos.get(preset.orientations[item.orientation].logoVariantDarkId!) ?? logoRec)
                : logoRec;

          const sourcePath = this.itemPaths.get(item.id)!;
          const destinationPath = safeJoinUnderRoot(this.destinationRoot!, target.targetRelativePath);
          const taskId = `${jobId}-${item.id}`;

          item.exportStatus = 'exporting';
          activeWorkers++;

          const task: ExportTask = {
            taskId,
            itemId: item.id,
            sourcePath,
            destinationPath,
            logoFilePath: variantRec.filePath,
            logoDigest: variantRec.info.digest,
            logoIsSvg: variantRec.isSvg,
            trimAlpha: item.plan!.trimAlpha,
            trimBox: variantRec.info.trimBox,
            svgViewBox: variantRec.svgViewBox,
            rect: item.plan!.rect,
            opacity: item.plan!.opacity,
            exportSettings: settings,
            secondaryText: preset.orientations[item.orientation].secondaryText,
          };

          const onMsg = (res: ExportTaskResult) => {
            if (res.taskId !== taskId) return;
            worker.off('message', onMsg);
            activeWorkers--;
            done++;

            if (res.ok) {
              exported++;
              item.exportStatus = 'exported';
              item.exportRelativePath = target.targetRelativePath;
              item.exportError = null;
              item.exportWarnings = res.warnings ?? [];
              item.exportMs = res.elapsedMs ?? null;
              if (res.warnings?.length) {
                for (const w of res.warnings) {
                  if (!warnings.includes(w)) warnings.push(w);
                }
              }
            } else {
              failed++;
              item.exportStatus = 'failed';
              item.exportError = res.error ?? 'Export failed.';
              failures.push({
                itemId: item.id,
                relativePath: item.relativePath,
                error: item.exportError,
              });
            }

            this.emitProgress({
              jobId,
              kind: 'export',
              phase: 'item',
              current: done,
              total: eligible.length,
              message: `Exported ${exported} / ${eligible.length}${failed > 0 ? ` (${failed} failed)` : ''}`,
              item: {
                id: item.id,
                exportStatus: item.exportStatus,
                exportRelativePath: item.exportRelativePath,
                exportError: item.exportError,
                exportWarnings: item.exportWarnings,
                exportMs: item.exportMs,
              },
            });

            dispatch();
          };

          worker.on('message', onMsg);
          worker.postMessage(task);
        };

        dispatch();
      });

    if (maxWorkers > 0) {
      const workers = Array.from({ length: maxWorkers }, () => new Worker(workerPath));
      await Promise.all(workers.map((w, idx) => runOne(w, idx)));
    }

    // Write local JSON or CSV report (relative paths only — private!)
    let reportPath: string | null = null;
    if (settings.writeReport && eligible.length > 0) {
      const ext = settings.reportFormat === 'csv' ? 'csv' : 'json';
      const reportFileName = `stampd-report-${new Date().toISOString().replace(/[:.]/g, '-')}.${ext}`;
      reportPath = path.join(this.destinationRoot, reportFileName);
      const reportRows = eligible.map((i) => ({
        relativePath: i.relativePath,
        targetRelativePath: i.exportRelativePath,
        orientation: i.orientation,
        mode: i.plan?.mode ?? null,
        rect: i.plan?.rect ?? null,
        score: i.plan?.scores.total ?? null,
        warnings: [...(i.plan?.warningCodes ?? []), ...i.exportWarnings],
        exportStatus: i.exportStatus,
        exportMs: i.exportMs,
        error: i.exportError,
      }));
      if (ext === 'json') {
        await fs.writeFile(
          reportPath,
          JSON.stringify(
            {
              app: BRAND.displayName,
              version: BRAND.version,
              startedAt,
              finishedAt: new Date().toISOString(),
              totals: { total: eligible.length, exported, skipped, failed, cancelled: this.exportCancelled },
              items: reportRows,
            },
            null,
            2,
          ),
          'utf8',
        );
      } else {
        const header = 'relativePath,targetRelativePath,orientation,mode,x,y,w,h,score,warnings,exportStatus,exportMs,error\n';
        const lines = reportRows.map((r) =>
          [
            csvCell(r.relativePath),
            csvCell(r.targetRelativePath ?? ''),
            csvCell(r.orientation),
            csvCell(r.mode ?? ''),
            r.rect?.x ?? '',
            r.rect?.y ?? '',
            r.rect?.w ?? '',
            r.rect?.h ?? '',
            r.score !== null ? r.score.toFixed(3) : '',
            csvCell(r.warnings.join(';')),
            csvCell(r.exportStatus),
            r.exportMs ?? '',
            csvCell(r.error ?? ''),
          ].join(','),
        );
        await fs.writeFile(reportPath, header + lines.join('\n'), 'utf8');
      }
    }

    await this.persistManifest();

    const result: ExportResult = {
      jobId,
      startedAt,
      finishedAt: new Date().toISOString(),
      elapsedMs: Math.round(performance.now() - startMs),
      total: eligible.length,
      exported,
      skipped,
      failed,
      cancelled: this.exportCancelled,
      destinationName: path.basename(this.destinationRoot),
      reportPath,
      warnings,
      failures,
    };

    this.activeExportJobId = null;
    this.emitProgress({
      jobId,
      kind: 'export',
      phase: this.exportCancelled ? 'cancelled' : 'completed',
      current: done,
      total: eligible.length,
      message: this.exportCancelled
        ? `Export cancelled — ${exported} saved`
        : `Export complete — ${exported} saved, ${skipped} skipped, ${failed} failed`,
      result,
      elapsedMs: result.elapsedMs,
    });

    return result;
  }

  /**
   * Queue ready items for a specific property onto the shared bounded background export pool
   * so the photographer can immediately continue reviewing the next property with zero wait.
   */
  async enqueuePropertyExport(params: {
    propertyName: string;
    settings: ExportSettings;
  }): Promise<{ queued: number }> {
    const settings = ExportSettingsSchema.parse(params.settings);
    if (!this.sourceRoot || !this.destinationRoot) {
      throw new Error('Choose source and destination folders before exporting.');
    }
    const safety = await validateDestinationPath(this.sourceRoot, this.destinationRoot);
    if (!safety.safe) throw new Error(safety.reason ?? 'Unsafe destination path.');

    const preset = this.getActivePreset();
    const candidates = Array.from(this.items.values()).filter((item) => {
      if (item.propertyName !== params.propertyName) return false;
      if (item.status === 'unsupported' || item.excluded) return false;
      if (item.exportStatus === 'exported' || item.exportStatus === 'queued' || item.exportStatus === 'exporting') {
        return false;
      }
      if (!item.plan || (!item.plan.autoApproved && !item.plan.manualApproved)) return false;
      if (!this.resolveLogoForOrientation(preset, item.orientation)) return false;
      return true;
    });

    if (candidates.length === 0) return { queued: 0 };

    const { targets } = await planExportTargets({
      items: candidates,
      destinationRoot: this.destinationRoot,
      exportFormat: settings.format,
      collisionPolicy: settings.collisionPolicy,
      stripSubfolderSegment: this.stripSubfolderSegment,
    });

    for (const item of candidates) {
      const target = targets.get(item.id);
      if (!target) continue;
      item.exportStatus = 'queued';
      this.bgExportQueue.push({
        itemId: item.id,
        propertyName: item.propertyName,
        targetRelativePath: target.targetRelativePath,
        settings,
      });
      this.bgExportTotal++;
      this.emitProgress({
        jobId: 'bg-export',
        kind: 'export',
        phase: 'item',
        current: this.bgExportDone,
        total: this.bgExportTotal,
        propertyName: item.propertyName,
        message: `Queued ${params.propertyName} (${this.bgExportDone} / ${this.bgExportTotal})`,
        item: { id: item.id, exportStatus: 'queued' },
      });
    }

    if (!this.bgExportRunning) {
      void this.drainBgExportQueue();
    }

    return { queued: candidates.length };
  }

  private async drainBgExportQueue(): Promise<void> {
    if (this.bgExportRunning || !this.destinationRoot) return;
    this.bgExportRunning = true;
    this.exportCancelled = false;
    this.activeExportJobId = 'bg-export';

    await fs.mkdir(this.destinationRoot, { recursive: true });
    const workerPath = path.join(this.workerDir, 'exportWorker.cjs');
    const maxWorkers = WORKER_DEFAULTS.initialExportConcurrency;
    let activeWorkers = 0;

    const runWorker = (worker: Worker, idx: number): Promise<void> =>
      new Promise((resolve) => {
        const next = () => {
          if (this.exportCancelled) {
            worker.terminate().catch(() => {});
            resolve();
            return;
          }
          if (this.exportPaused) {
            setTimeout(next, 150);
            return;
          }
          const isPressured = process.memoryUsage().rss > WORKER_DEFAULTS.memoryPressureThresholdBytes;
          if (idx > 0 && isPressured && activeWorkers >= 1) {
            setTimeout(next, 200);
            return;
          }
          const entry = this.bgExportQueue.shift();
          if (!entry) {
            worker.terminate().catch(() => {});
            resolve();
            return;
          }

          const item = this.items.get(entry.itemId);
          const sourcePath = this.itemPaths.get(entry.itemId);
          const preset = this.getActivePreset();
          const logoRec = item ? this.resolveLogoForOrientation(preset, item.orientation) : null;
          if (!item || !sourcePath || !item.plan || !logoRec || !this.destinationRoot) {
            this.bgExportDone++;
            next();
            return;
          }

          const destPath = safeJoinUnderRoot(this.destinationRoot, entry.targetRelativePath);
          const taskId = `bg-${crypto.randomBytes(4).toString('hex')}`;
          item.exportStatus = 'exporting';
          activeWorkers++;

          const task: ExportTask = {
            taskId,
            itemId: item.id,
            sourcePath,
            destinationPath: destPath,
            logoFilePath: logoRec.filePath,
            logoDigest: logoRec.info.digest,
            logoIsSvg: logoRec.isSvg,
            trimAlpha: item.plan.trimAlpha,
            trimBox: logoRec.info.trimBox,
            svgViewBox: logoRec.svgViewBox,
            rect: item.plan.rect,
            opacity: item.plan.opacity,
            exportSettings: entry.settings,
            secondaryText: preset.orientations[item.orientation].secondaryText,
          };

          const onMsg = (res: ExportTaskResult) => {
            if (res.taskId !== taskId) return;
            worker.off('message', onMsg);
            activeWorkers--;
            this.bgExportDone++;

            if (res.ok) {
              item.exportStatus = 'exported';
              item.exportRelativePath = entry.targetRelativePath;
              item.exportError = null;
              item.exportWarnings = res.warnings ?? [];
              item.exportMs = res.elapsedMs ?? null;
            } else {
              item.exportStatus = 'failed';
              item.exportError = res.error ?? 'Export failed.';
            }

            this.emitProgress({
              jobId: 'bg-export',
              kind: 'export',
              phase: 'item',
              current: this.bgExportDone,
              total: this.bgExportTotal,
              propertyName: item.propertyName,
              message: `Background export: ${this.bgExportDone} / ${this.bgExportTotal}${item.propertyName ? ` · ${item.propertyName}` : ''}`,
              item: {
                id: item.id,
                exportStatus: item.exportStatus,
                exportRelativePath: item.exportRelativePath,
                exportError: item.exportError,
                exportWarnings: item.exportWarnings,
                exportMs: item.exportMs,
              },
            });

            next();
          };

          worker.on('message', onMsg);
          worker.postMessage(task);
        };
        next();
      });

    const workers = Array.from({ length: maxWorkers }, () => new Worker(workerPath));
    await Promise.all(workers.map((w, i) => runWorker(w, i)));
    await this.persistManifest();

    const finalDone = this.bgExportDone;
    const finalTotal = this.bgExportTotal;
    this.bgExportRunning = false;
    this.activeExportJobId = null;
    this.bgExportTotal = 0;
    this.bgExportDone = 0;

    this.emitProgress({
      jobId: 'bg-export',
      kind: 'export',
      phase: this.exportCancelled ? 'cancelled' : 'completed',
      current: finalDone,
      total: finalTotal,
      message: this.exportCancelled
        ? `Background export cancelled (${finalDone} / ${finalTotal})`
        : `Background export complete — ${finalDone} saved`,
    });
  }

  pauseExport(): void {
    this.exportPaused = true;
    if (this.activeExportJobId) {
      this.emitProgress({
        jobId: this.activeExportJobId,
        kind: 'export',
        phase: 'paused',
        current: 0,
        total: 0,
        message: 'Export paused',
      });
    }
  }

  resumeExport(): void {
    this.exportPaused = false;
  }

  cancel(jobId?: string): void {
    if (!jobId || jobId.startsWith('scan-')) {
      this.cancelScan();
    }
    if (!jobId || jobId === this.activeAnalysisJobId || jobId.startsWith('ana-')) {
      this.analysisCancelled = true;
    }
    if (!jobId || jobId === this.activeExportJobId || jobId.startsWith('exp-')) {
      this.exportCancelled = true;
      this.exportPaused = false;
    }
  }

  async loadModelManifest(manifestPath: string): Promise<{ available: boolean; message: string }> {
    const adapter = new OnnxSegmentationAdapter();
    const status = await adapter.load(manifestPath);
    if (status.available && status.manifest) {
      this.modelManifestPath = manifestPath;
      this.modelStatus = {
        available: true,
        name: status.manifest.name,
        message: `Semantic model active: ${status.manifest.name}`,
      };
    } else {
      this.modelManifestPath = null;
      this.modelStatus = {
        available: false,
        message: `Texture and contrast only (${status.error ?? 'model unavailable'})`,
      };
    }
    return this.modelStatus;
  }

  async clearLocalHistory(): Promise<void> {
    this.thumbnails.clear();
    await this.storage.clearManifests();
  }

  private async persistManifest(): Promise<void> {
    if (!this.sourceRoot) return;
    const preset = this.getActivePreset();
    const records: ManifestRecord[] = Array.from(this.items.values()).map((i) => ({
      relativePath: i.relativePath,
      sourceDigest: i.sourceDigest,
      uprightWidth: i.uprightWidth,
      uprightHeight: i.uprightHeight,
      exifOrientation: i.exifOrientation,
      presetId: i.plan?.presetId ?? preset.id,
      presetRevision: i.plan?.presetRevision ?? preset.revision,
      logoDigest: i.plan?.logoDigest ?? null,
      analysisVersion: BRAND.analysisVersion,
      mode: i.plan?.mode ?? preset.orientations[i.orientation].mode,
      rect: i.plan?.rect ?? null,
      scores: i.plan?.scores ?? null,
      warningCodes: (i.plan?.warningCodes ?? []) as WarningCode[],
      manualApproved: i.plan?.manualApproved ?? false,
      locked: i.plan?.locked ?? false,
      excluded: i.excluded,
      exclusionZones: i.exclusionZones,
      isManualOverride: i.plan?.isManualOverride ?? false,
      exportStatus: i.exportStatus,
      exportRelativePath: i.exportRelativePath,
      exportError: i.exportError,
    }));

    const manifest: JobManifest = {
      schemaVersion: BRAND.manifestSchemaVersion,
      appVersion: BRAND.version,
      analysisVersion: BRAND.analysisVersion,
      sourceKey: this.storage.getManifestKey(this.sourceRoot),
      destinationKey: this.destinationRoot
        ? this.storage.getManifestKey(this.destinationRoot)
        : null,
      presetId: preset.id,
      presetRevision: preset.revision,
      logoDigest: preset.sharedLogoAsset?.digest ?? null,
      updatedAt: new Date().toISOString(),
      items: records,
    };

    await this.storage.saveManifest(this.sourceRoot, manifest);
  }
}

function csvCell(val: string): string {
  if (val.includes(',') || val.includes('"') || val.includes('\n')) {
    return `"${val.replace(/"/g, '""')}"`;
  }
  return val;
}
