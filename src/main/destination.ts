import fs from 'node:fs/promises';
import path from 'node:path';
import type {
  CollisionPolicy,
  ExportCollision,
  ExportFormat,
  ImageFormat,
  PhotoItem,
} from '../shared/types';
import { getExtensionForFormat, resolveOutputFormat } from '../imaging/composite';

/**
 * Safely resolve canonical real path, falling back to path.resolve if target does not yet exist.
 */
export async function resolveCanonical(targetPath: string): Promise<string> {
  const abs = path.resolve(targetPath);
  try {
    return await fs.realpath(abs);
  } catch {
    // Walk up until existing parent is found, then re-append tail
    const parent = path.dirname(abs);
    if (parent === abs) return abs;
    const realParent = await resolveCanonical(parent);
    return path.join(realParent, path.basename(abs));
  }
}

/**
 * Reject unsafe destination paths that equal, sit inside, or contain the source root.
 */
export async function validateDestinationPath(
  sourceRoot: string,
  destinationRoot: string,
): Promise<{ safe: boolean; reason: string | null }> {
  const srcCanon = (await resolveCanonical(sourceRoot)).replace(/[\\/]+$/, '');
  const dstCanon = (await resolveCanonical(destinationRoot)).replace(/[\\/]+$/, '');

  const normSrc = process.platform === 'win32' ? srcCanon.toLowerCase() : srcCanon;
  const normDst = process.platform === 'win32' ? dstCanon.toLowerCase() : dstCanon;
  const sep = path.sep;

  if (normSrc === normDst) {
    return {
      safe: false,
      reason: 'Destination cannot be the same folder as the source photographs.',
    };
  }
  if (normDst.startsWith(normSrc + sep)) {
    return {
      safe: false,
      reason: 'Destination cannot be inside the source folder tree.',
    };
  }
  if (normSrc.startsWith(normDst + sep)) {
    return {
      safe: false,
      reason: 'Destination cannot be a parent folder containing the source folder.',
    };
  }
  return { safe: true, reason: null };
}

/**
 * Prevent path traversal when joining a relative path onto a root directory.
 */
export function safeJoinUnderRoot(rootDir: string, relativePath: string): string {
  const normalizedRel = relativePath.replace(/\\/g, '/').replace(/^\/+/, '');
  if (normalizedRel.includes('..') && normalizedRel.split('/').includes('..')) {
    throw new Error(`Unsafe relative path traversal rejected: ${relativePath}`);
  }
  const absRoot = path.resolve(rootDir);
  const absTarget = path.resolve(absRoot, normalizedRel);
  const cmpRoot = process.platform === 'win32' ? absRoot.toLowerCase() : absRoot;
  const cmpTarget = process.platform === 'win32' ? absTarget.toLowerCase() : absTarget;
  if (!cmpTarget.startsWith(cmpRoot + path.sep) && cmpTarget !== cmpRoot) {
    throw new Error(`Resolved path escapes root directory: ${relativePath}`);
  }
  return absTarget;
}

/**
 * Compute target relative path preserving subfolder hierarchy and handling extension changes.
 */
export function computeTargetRelativePath(
  item: Pick<PhotoItem, 'relativePath' | 'detectedFormat' | 'extension'>,
  exportFormat: ExportFormat,
  stripSubfolderSegment?: string | null,
): string {
  const sourceFormat: ImageFormat = item.detectedFormat ?? 'jpeg';
  const outFormat = resolveOutputFormat(exportFormat, sourceFormat);
  const desiredExt =
    exportFormat === 'match-source'
      ? item.extension || getExtensionForFormat(outFormat)
      : getExtensionForFormat(outFormat);

  const normalized = item.relativePath.replace(/\\/g, '/');
  const slashIdx = normalized.lastIndexOf('/');
  const rawDir = slashIdx >= 0 ? normalized.slice(0, slashIdx) : '';
  const base = slashIdx >= 0 ? normalized.slice(slashIdx + 1) : normalized;

  // Optionally strip a wrapper folder segment (e.g. "edited") while keeping property & nested subfolders
  let dir = rawDir;
  if (rawDir && stripSubfolderSegment && stripSubfolderSegment.trim()) {
    const targetSeg = stripSubfolderSegment.trim().toLowerCase();
    const parts = rawDir.split('/');
    const idx = parts.findIndex((p, i) => i > 0 && p.toLowerCase() === targetSeg);
    if (idx >= 0) {
      parts.splice(idx, 1);
      dir = parts.join('/');
    } else if (parts.length === 1 && parts[0]?.toLowerCase() === targetSeg) {
      dir = '';
    }
  }

  const dotIdx = base.lastIndexOf('.');
  const stem = dotIdx > 0 ? base.slice(0, dotIdx) : base;
  const newName = `${stem}${desiredExt}`;
  return dir ? `${dir}/${newName}` : newName;
}

export interface PlannedTarget {
  itemId: string;
  relativePath: string;
  targetRelativePath: string;
  collision: ExportCollision | null;
}

/**
 * Preflight output targets for case-insensitive, extension-conversion, and existing-file collisions.
 */
export async function planExportTargets(params: {
  items: PhotoItem[];
  destinationRoot: string;
  exportFormat: ExportFormat;
  collisionPolicy: CollisionPolicy;
  stripSubfolderSegment?: string | null;
}): Promise<{ targets: Map<string, PlannedTarget>; collisions: ExportCollision[] }> {
  const { items, destinationRoot, exportFormat, collisionPolicy, stripSubfolderSegment } = params;
  const targets = new Map<string, PlannedTarget>();
  const collisions: ExportCollision[] = [];
  const usedKeys = new Map<string, string>(); // lowercase relPath -> original itemId

  const addSuffix = (relPath: string, n: number): string => {
    const slashIdx = relPath.lastIndexOf('/');
    const dir = slashIdx >= 0 ? relPath.slice(0, slashIdx) : '';
    const base = slashIdx >= 0 ? relPath.slice(slashIdx + 1) : relPath;
    const dotIdx = base.lastIndexOf('.');
    const stem = dotIdx > 0 ? base.slice(0, dotIdx) : base;
    const ext = dotIdx > 0 ? base.slice(dotIdx) : '';
    const suffixed = `${stem}-${n}${ext}`;
    return dir ? `${dir}/${suffixed}` : suffixed;
  };

  // Sort deterministically by relativePath
  const ordered = [...items].sort((a, b) => a.relativePath.localeCompare(b.relativePath));

  for (const item of ordered) {
    const rawTarget = computeTargetRelativePath(item, exportFormat, stripSubfolderSegment);
    const key = rawTarget.toLowerCase();
    let finalTarget = rawTarget;
    let collisionReason: ExportCollision['reason'] | null = null;

    if (usedKeys.has(key)) {
      collisionReason =
        exportFormat === 'match-source' ? 'case-insensitive' : 'extension-conversion';
    } else {
      try {
        const absTarget = safeJoinUnderRoot(destinationRoot, rawTarget);
        await fs.access(absTarget);
        collisionReason = 'existing-file';
      } catch {
        // Doesn't exist yet -> safe
      }
    }

    if (collisionReason) {
      if (collisionPolicy === 'suffix') {
        let counter = 2;
        while (counter < 10000) {
          const candidate = addSuffix(rawTarget, counter);
          const candKey = candidate.toLowerCase();
          if (!usedKeys.has(candKey)) {
            let exists = false;
            try {
              await fs.access(safeJoinUnderRoot(destinationRoot, candidate));
              exists = true;
            } catch {
              exists = false;
            }
            if (!exists) {
              finalTarget = candidate;
              break;
            }
          }
          counter++;
        }
      }

      const col: ExportCollision = {
        itemId: item.id,
        relativePath: item.relativePath,
        targetRelativePath: rawTarget,
        reason: collisionReason,
        resolution: collisionPolicy,
        resolvedRelativePath: collisionPolicy === 'skip' ? rawTarget : finalTarget,
      };
      collisions.push(col);
      usedKeys.set(finalTarget.toLowerCase(), item.id);
      targets.set(item.id, {
        itemId: item.id,
        relativePath: item.relativePath,
        targetRelativePath: col.resolvedRelativePath,
        collision: col,
      });
    } else {
      usedKeys.set(key, item.id);
      targets.set(item.id, {
        itemId: item.id,
        relativePath: item.relativePath,
        targetRelativePath: rawTarget,
        collision: null,
      });
    }
  }

  return { targets, collisions };
}
