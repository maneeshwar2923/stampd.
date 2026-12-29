import { parentPort, workerData } from 'node:worker_threads';
import fs from 'node:fs/promises';
import path from 'node:path';
import crypto from 'node:crypto';
import {
  IGNORED_FILE_NAMES,
  IGNORED_FILE_PREFIXES,
  SUPPORTED_PHOTO_EXTENSIONS,
} from '../shared/defaults';
import { classifyOrientation, getUprightDimensions } from '../shared/geometry';
import { computeFileSha256, detectFileFormat } from '../imaging/fileType';
import { inspectImageMetadata } from '../imaging/metadata';
import type { PhotoItem } from '../shared/types';

export interface ScanWorkerData {
  sourceRoot: string;
  excludedDirs: string[];
  excludedLogoPaths: string[];
  queueMode?: boolean;
  includeFolderNames?: string[];
  excludeFolderNames?: string[];
}

export interface ScanWorkerMessage {
  type: 'item' | 'progress' | 'done' | 'error';
  item?: PhotoItem;
  scanned?: number;
  error?: string;
}

const data = workerData as ScanWorkerData;

async function run(): Promise<void> {
  if (!parentPort) return;

  const sourceRoot = path.resolve(data.sourceRoot);
  const visitedDirs = new Set<string>();
  const excludedDirsNorm = new Set(
    data.excludedDirs.map((d) => d.replace(/\\/g, '/').toLowerCase()),
  );
  const includeNamesNorm = new Set(
    (data.includeFolderNames ?? []).map((n) => n.trim().toLowerCase()).filter(Boolean),
  );
  const excludeNamesNorm = new Set(
    (data.excludeFolderNames ?? []).map((n) => n.trim().toLowerCase()).filter(Boolean),
  );
  const excludedLogosNorm = new Set(
    data.excludedLogoPaths.map((p) => path.resolve(p).toLowerCase()),
  );
  const queueMode = Boolean(data.queueMode);

  let scanned = 0;

  function shouldIncludeFile(relPath: string): boolean {
    if (includeNamesNorm.size === 0) return true;
    const segments = relPath.replace(/\\/g, '/').split('/').slice(0, -1); // folder segments only
    // In queue mode, ignore top-level property folder when matching subfolder filters
    const checkSegments = queueMode ? segments.slice(1) : segments;
    return checkSegments.some((seg) => includeNamesNorm.has(seg.toLowerCase()));
  }

  function getPropertyName(relPath: string): string {
    if (!queueMode) return '';
    const segments = relPath.replace(/\\/g, '/').split('/');
    return segments.length > 1 ? (segments[0] ?? '') : '';
  }

  async function walk(dir: string): Promise<void> {
    let realDir: string;
    try {
      realDir = await fs.realpath(dir);
    } catch {
      return;
    }

    const dirKey = process.platform === 'win32' ? realDir.toLowerCase() : realDir;
    if (visitedDirs.has(dirKey)) return; // Loop protection
    visitedDirs.add(dirKey);

    let entries: import('node:fs').Dirent[];
    try {
      entries = await fs.readdir(dir, { withFileTypes: true });
    } catch (err) {
      parentPort?.postMessage({
        type: 'progress',
        scanned,
        error: `Cannot read folder ${path.relative(sourceRoot, dir)}: ${err instanceof Error ? err.message : 'permission denied'}`,
      } satisfies ScanWorkerMessage);
      return;
    }

    // Sort deterministically
    entries.sort((a, b) => a.name.localeCompare(b.name));

    for (const entry of entries) {
      const fullPath = path.join(dir, entry.name);
      const lowerName = entry.name.toLowerCase();

      if (IGNORED_FILE_NAMES.has(lowerName)) continue;
      if (IGNORED_FILE_PREFIXES.some((p) => lowerName.startsWith(p))) continue;

      // Skip symlinks and junctions explicitly
      let lstat: import('node:fs').Stats;
      try {
        lstat = await fs.lstat(fullPath);
      } catch {
        continue;
      }
      if (lstat.isSymbolicLink()) continue;

      const relPath = path.relative(sourceRoot, fullPath).replace(/\\/g, '/');

      if (lstat.isDirectory()) {
        if (lowerName === '.stampd-cache' || lowerName === '.stampd-manifests') continue;
        if (excludedDirsNorm.has(relPath.toLowerCase())) continue;
        if (excludeNamesNorm.has(lowerName)) continue;
        await walk(fullPath);
        continue;
      }

      if (!lstat.isFile()) continue;

      // Apply include-subfolder filter (e.g. only "edited" inside each property)
      if (!shouldIncludeFile(relPath)) continue;

      // Skip selected logo file if it resides inside source folder
      if (excludedLogosNorm.has(path.resolve(fullPath).toLowerCase())) continue;

      const ext = path.extname(entry.name);
      const extLower = ext.toLowerCase();
      const folderPath = path.dirname(relPath).replace(/\\/g, '/');
      const normalizedFolder = folderPath === '.' ? '' : folderPath;
      const propertyName = getPropertyName(relPath);

      const id = crypto
        .createHash('sha256')
        .update(relPath.toLowerCase())
        .digest('hex')
        .slice(0, 16);

      // Quick magic-byte format detection
      const detected = await detectFileFormat(fullPath);

      // Skip non-image sidecar files unless they carry a photo extension
      if (!SUPPORTED_PHOTO_EXTENSIONS.has(extLower) && !detected.format) {
        continue;
      }

      scanned++;

      if (!detected.format || detected.format === 'svg') {
        parentPort?.postMessage({
          type: 'item',
          scanned,
          item: {
            id,
            relativePath: relPath,
            folderPath: normalizedFolder,
            propertyName,
            fileName: entry.name,
            extension: ext,
            detectedFormat: detected.format,
            byteSize: lstat.size,
            modifiedMs: lstat.mtimeMs,
            sourceDigest: null,
            storedWidth: 0,
            storedHeight: 0,
            uprightWidth: 0,
            uprightHeight: 0,
            exifOrientation: 1,
            orientation: 'landscape',
            hasAlpha: false,
            hasGps: false,
            bitDepth: 8,
            colorSpace: 'unknown',
            iccDescription: null,
            status: 'unsupported',
            errorMessage:
              detected.format === 'svg'
                ? 'SVG is supported for logos only, not source photographs.'
                : (detected.reason ?? 'Unsupported file format.'),
            excluded: false,
            exclusionZones: [],
            plan: null,
            exportStatus: 'none',
            exportRelativePath: null,
            exportError: null,
            exportWarnings: [],
            exportMs: null,
            outdatedReason: null,
          },
        } satisfies ScanWorkerMessage);
        continue;
      }

      try {
        const meta = await inspectImageMetadata(fullPath);

        if (meta.pages > 1) {
          parentPort?.postMessage({
            type: 'item',
            scanned,
            item: {
              id,
              relativePath: relPath,
              folderPath: normalizedFolder,
              propertyName,
              fileName: entry.name,
              extension: ext,
              detectedFormat: detected.format,
              byteSize: lstat.size,
              modifiedMs: lstat.mtimeMs,
              sourceDigest: null,
              storedWidth: meta.width,
              storedHeight: meta.height,
              uprightWidth: meta.width,
              uprightHeight: meta.height,
              exifOrientation: meta.exifOrientation,
              orientation: classifyOrientation(meta.width, meta.height),
              hasAlpha: meta.hasAlpha,
              hasGps: meta.hasGps,
              bitDepth: meta.bitDepth,
              colorSpace: meta.colorSpace,
              iccDescription: meta.iccDescription,
              status: 'unsupported',
              errorMessage: `Animated or multipage image (${meta.pages} frames) is not supported.`,
              excluded: false,
              exclusionZones: [],
              plan: null,
              exportStatus: 'none',
              exportRelativePath: null,
              exportError: null,
              exportWarnings: [],
              exportMs: null,
              outdatedReason: null,
            },
          } satisfies ScanWorkerMessage);
          continue;
        }

        if (meta.width <= 0 || meta.height <= 0) {
          throw new Error('Zero or invalid image dimensions.');
        }

        const upright = getUprightDimensions(meta.width, meta.height, meta.exifOrientation);
        const sourceDigest = await computeFileSha256(fullPath);

        parentPort?.postMessage({
          type: 'item',
          scanned,
          item: {
            id,
            relativePath: relPath,
            folderPath: normalizedFolder,
            propertyName,
            fileName: entry.name,
            extension: ext,
            detectedFormat: detected.format,
            byteSize: lstat.size,
            modifiedMs: lstat.mtimeMs,
            sourceDigest,
            storedWidth: meta.width,
            storedHeight: meta.height,
            uprightWidth: upright.width,
            uprightHeight: upright.height,
            exifOrientation: meta.exifOrientation,
            orientation: classifyOrientation(upright.width, upright.height),
            hasAlpha: meta.hasAlpha,
            hasGps: meta.hasGps,
            bitDepth: meta.bitDepth,
            colorSpace: meta.colorSpace,
            iccDescription: meta.iccDescription,
            status: 'pending',
            errorMessage: null,
            excluded: false,
            exclusionZones: [],
            plan: null,
            exportStatus: 'none',
            exportRelativePath: null,
            exportError: null,
            exportWarnings: [],
            exportMs: null,
            outdatedReason: null,
          },
        } satisfies ScanWorkerMessage);
      } catch (err) {
        parentPort?.postMessage({
          type: 'item',
          scanned,
          item: {
            id,
            relativePath: relPath,
            folderPath: normalizedFolder,
            propertyName,
            fileName: entry.name,
            extension: ext,
            detectedFormat: detected.format,
            byteSize: lstat.size,
            modifiedMs: lstat.mtimeMs,
            sourceDigest: null,
            storedWidth: 0,
            storedHeight: 0,
            uprightWidth: 0,
            uprightHeight: 0,
            exifOrientation: 1,
            orientation: 'landscape',
            hasAlpha: false,
            hasGps: false,
            bitDepth: 8,
            colorSpace: 'unknown',
            iccDescription: null,
            status: 'unsupported',
            errorMessage: `Corrupt or unreadable image: ${err instanceof Error ? err.message : 'decode error'}`,
            excluded: false,
            exclusionZones: [],
            plan: null,
            exportStatus: 'none',
            exportRelativePath: null,
            exportError: null,
            exportWarnings: [],
            exportMs: null,
            outdatedReason: null,
          },
        } satisfies ScanWorkerMessage);
      }
    }
  }

  await walk(sourceRoot);
  parentPort.postMessage({ type: 'done', scanned } satisfies ScanWorkerMessage);
}

run().catch((err) => {
  parentPort?.postMessage({
    type: 'error',
    error: err instanceof Error ? err.message : String(err),
  } satisfies ScanWorkerMessage);
});
