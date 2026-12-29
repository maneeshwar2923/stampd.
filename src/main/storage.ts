import fs from 'node:fs/promises';
import path from 'node:path';
import crypto from 'node:crypto';
import { BRAND } from '../shared/brand';
import { createDefaultPreset } from '../shared/defaults';
import { PresetSchema } from '../shared/schemas';
import type { JobManifest, Preset } from '../shared/types';

export class LocalStorage {
  private presetsFile: string;
  private manifestsDir: string;

  constructor(baseDir: string) {
    this.presetsFile = path.join(baseDir, 'presets.json');
    this.manifestsDir = path.join(baseDir, BRAND.manifestDirName);
  }

  async ensureDirs(): Promise<void> {
    await fs.mkdir(path.dirname(this.presetsFile), { recursive: true });
    await fs.mkdir(this.manifestsDir, { recursive: true });
  }

  async loadPresets(): Promise<Preset[]> {
    await this.ensureDirs();
    try {
      const raw = await fs.readFile(this.presetsFile, 'utf8');
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed)) {
        const valid: Preset[] = [];
        let migratedLegacy = false;
        for (const item of parsed) {
          const res = PresetSchema.safeParse(item);
          if (!res.success) continue;
          // Automatically remove legacy built-in preset from earlier v1.0.0 installs
          if (res.data.id === 'preset-roomadda' && res.data.isBuiltIn) {
            migratedLegacy = true;
            continue;
          }
          valid.push(res.data);
        }
        if (valid.length > 0) {
          if (migratedLegacy) {
            await this.savePresets(valid);
          }
          return valid;
        }
      }
    } catch {
      // Seed defaults on first launch
    }
    const defaults = [createDefaultPreset()];
    await this.savePresets(defaults);
    return defaults;
  }

  async savePresets(presets: Preset[]): Promise<void> {
    await this.ensureDirs();
    const tmp = `${this.presetsFile}.${crypto.randomBytes(4).toString('hex')}.tmp`;
    await fs.writeFile(tmp, JSON.stringify(presets, null, 2), 'utf8');
    await fs.rename(tmp, this.presetsFile);
  }

  getManifestKey(sourceCanonicalPath: string): string {
    return crypto.createHash('sha256').update(sourceCanonicalPath.toLowerCase()).digest('hex').slice(0, 24);
  }

  async loadManifest(sourceCanonicalPath: string): Promise<JobManifest | null> {
    await this.ensureDirs();
    const key = this.getManifestKey(sourceCanonicalPath);
    const filePath = path.join(this.manifestsDir, `${key}.json`);
    try {
      const raw = await fs.readFile(filePath, 'utf8');
      return JSON.parse(raw) as JobManifest;
    } catch {
      return null;
    }
  }

  async saveManifest(sourceCanonicalPath: string, manifest: JobManifest): Promise<void> {
    await this.ensureDirs();
    const key = this.getManifestKey(sourceCanonicalPath);
    const filePath = path.join(this.manifestsDir, `${key}.json`);
    const tmp = `${filePath}.${crypto.randomBytes(4).toString('hex')}.tmp`;
    await fs.writeFile(tmp, JSON.stringify(manifest, null, 2), 'utf8');
    await fs.rename(tmp, filePath);
  }

  async clearManifests(): Promise<void> {
    await fs.rm(this.manifestsDir, { recursive: true, force: true });
    await fs.mkdir(this.manifestsDir, { recursive: true });
  }
}
