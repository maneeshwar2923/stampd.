import { describe, expect, it, afterEach } from 'vitest';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import sharp from 'sharp';
import { exportSingleImage, compositeRgbaExact } from '../../src/imaging/composite';
import { inspectImageMetadata, sanitizeXmp, xmpContainsGps } from '../../src/imaging/metadata';
import { computeFileSha256 } from '../../src/imaging/fileType';
import { DEFAULT_EXPORT_SETTINGS, createDefaultPreset } from '../../src/shared/defaults';
import { LocalStorage } from '../../src/main/storage';
import { StampdController } from '../../src/main/controller';
import { planExportTargets, validateDestinationPath } from '../../src/main/destination';
import { createOrientedJpeg, createSyntheticPaddedLogo } from '../fixtures';

const tempDirs: string[] = [];

async function makeTempDir(prefix: string): Promise<string> {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), `stampd-${prefix}-`));
  tempDirs.push(dir);
  return dir;
}

afterEach(async () => {
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop()!;
    await fs.rm(dir, { recursive: true, force: true }).catch(() => {});
  }
});

describe('A01: all eight EXIF orientation transforms', () => {
  it('renders upright, classifies accurately, and resets exported orientation to 1', async () => {
    const tmp = await makeTempDir('exif');
    const logoBuf = await createSyntheticPaddedLogo({ r: 0, g: 0, b: 0 });
    const logoPath = path.join(tmp, 'logo.png');
    await fs.writeFile(logoPath, logoBuf);

    // Asymmetric 160x120 upright (so orientations 5-8 swap to 120x160 stored)
    for (const ori of [1, 2, 3, 4, 5, 6, 7, 8]) {
      const jpg = await createOrientedJpeg({ uprightW: 160, uprightH: 120, orientation: ori });
      const srcPath = path.join(tmp, `src-${ori}.jpg`);
      const dstPath = path.join(tmp, `out-${ori}.png`);
      await fs.writeFile(srcPath, jpg);

      const res = await exportSingleImage({
        sourcePath: srcPath,
        destinationPath: dstPath,
        logoSpec: {
          input: logoPath,
          digest: 'test-logo',
          isSvg: false,
          trimAlpha: true,
          trimBox: { left: 140, top: 740, right: 1937, bottom: 1197, width: 1797, height: 457 },
          targetWidth: 24,
          targetHeight: 6,
          opacity: 100,
        },
        rect: { x: 10, y: 10, w: 24, h: 6 },
        exportSettings: { ...DEFAULT_EXPORT_SETTINGS, format: 'png' },
      });

      expect(res.outputWidth).toBe(160);
      expect(res.outputHeight).toBe(120);

      const outMeta = await inspectImageMetadata(dstPath);
      expect(outMeta.exifOrientation).toBe(1);

      // Verify upright corners: TL=Red, TR=Green, BL=Blue, BR=White (avoiding logo at 10,10)
      const { data, info } = await sharp(dstPath).raw().toBuffer({ resolveWithObject: true });
      const px = (x: number, y: number) => {
        const off = (y * info.width + x) * info.channels;
        return [data[off] ?? 0, data[off + 1] ?? 0, data[off + 2] ?? 0] as const;
      };
      // TL corner away from watermark (2,2) -> red
      const tl = px(2, 2);
      expect(tl[0]).toBeGreaterThan(200);
      expect(tl[1]).toBeLessThan(60);
      // TR corner (155, 5) -> green
      const tr = px(155, 5);
      expect(tr[1]).toBeGreaterThan(200);
      expect(tr[0]).toBeLessThan(60);
      // BL corner (5, 115) -> blue
      const bl = px(5, 115);
      expect(bl[2]).toBeGreaterThan(200);
      expect(bl[0]).toBeLessThan(60);
      // BR corner (155, 115) -> white
      const br = px(155, 115);
      expect(br[0]).toBeGreaterThan(210);
      expect(br[1]).toBeGreaterThan(210);
      expect(br[2]).toBeGreaterThan(210);
    }
  });
});

describe('A10: lossless sample equality outside overlay & alpha blend accuracy', () => {
  it('guarantees exact sample equality outside the watermark on 8-bit sRGB PNG', async () => {
    const tmp = await makeTempDir('exact');
    const W = 200;
    const H = 140;
    // Deterministic gradient image
    const base = Buffer.alloc(W * H * 3);
    for (let y = 0; y < H; y++) {
      for (let x = 0; x < W; x++) {
        const off = (y * W + x) * 3;
        base[off] = (x * 7 + y * 3) % 256;
        base[off + 1] = (x * 11 + y * 5) % 256;
        base[off + 2] = (x * 13 + y * 2) % 256;
      }
    }
    const srcPath = path.join(tmp, 'src.png');
    await sharp(base, { raw: { width: W, height: H, channels: 3 } }).png().toFile(srcPath);

    // Semi-transparent 40x20 logo
    const logoRaw = Buffer.alloc(40 * 20 * 4);
    for (let i = 0; i < 40 * 20; i++) {
      logoRaw[i * 4] = 240;
      logoRaw[i * 4 + 1] = 200;
      logoRaw[i * 4 + 2] = 60;
      logoRaw[i * 4 + 3] = 128;
    }
    const logoPath = path.join(tmp, 'logo.png');
    await sharp(logoRaw, { raw: { width: 40, height: 20, channels: 4 } }).png().toFile(logoPath);

    const rect = { x: 140, y: 100, w: 40, h: 20 };
    const dstPath = path.join(tmp, 'out.png');

    await exportSingleImage({
      sourcePath: srcPath,
      destinationPath: dstPath,
      logoSpec: {
        input: logoPath,
        digest: 'semi',
        isSvg: false,
        trimAlpha: true,
        trimBox: { left: 0, top: 0, right: 40, bottom: 20, width: 40, height: 20 },
        targetWidth: rect.w,
        targetHeight: rect.h,
        opacity: 50,
      },
      rect,
      exportSettings: { ...DEFAULT_EXPORT_SETTINGS, format: 'png' },
    });

    const outRaw = await sharp(dstPath).raw().toBuffer();
    // Every single pixel outside [140..180, 100..120) must be BIT-EXACT
    for (let y = 0; y < H; y++) {
      for (let x = 0; x < W; x++) {
        if (x >= rect.x && x < rect.x + rect.w && y >= rect.y && y < rect.y + rect.h) continue;
        const off = (y * W + x) * 3;
        expect(outRaw[off]).toBe(base[off]);
        expect(outRaw[off + 1]).toBe(base[off + 1]);
        expect(outRaw[off + 2]).toBe(base[off + 2]);
      }
    }

    // Check reference blend helper inside overlay
    const refOut = compositeRgbaExact({
      base: new Uint8Array([0, 0, 0]),
      baseWidth: 1,
      baseHeight: 1,
      baseChannels: 3,
      overlay: new Uint8Array([255, 100, 0, 128]),
      overlayWidth: 1,
      overlayHeight: 1,
      x: 0,
      y: 0,
      opacity: 1,
    });
    expect(refOut[0]).toBe(128);
    expect(refOut[1]).toBe(50);
    expect(refOut[2]).toBe(0);
  });
});

describe('A11: metadata & GPS policy enforcement', () => {
  it('strips GPS from XMP and EXIF in remove-gps mode while preserving normal metadata', async () => {
    const tmp = await makeTempDir('meta');
    const srcBuf = await createOrientedJpeg({
      uprightW: 120,
      uprightH: 80,
      orientation: 1,
      includeGps: true,
      includeCopyright: 'Studio Test',
    });
    const srcPath = path.join(tmp, 'gps.jpg');
    const logoPath = path.join(tmp, 'logo.png');
    await fs.writeFile(srcPath, srcBuf);
    await sharp({
      create: { width: 20, height: 10, channels: 4, background: { r: 10, g: 10, b: 10, alpha: 1 } },
    })
      .png()
      .toFile(logoPath);

    const outPath = path.join(tmp, 'nogps.jpg');
    await exportSingleImage({
      sourcePath: srcPath,
      destinationPath: outPath,
      logoSpec: {
        input: logoPath,
        digest: 'g1',
        isSvg: false,
        trimAlpha: true,
        trimBox: { left: 0, top: 0, right: 20, bottom: 10, width: 20, height: 10 },
        targetWidth: 20,
        targetHeight: 10,
        opacity: 100,
      },
      rect: { x: 80, y: 60, w: 20, h: 10 },
      exportSettings: {
        ...DEFAULT_EXPORT_SETTINGS,
        format: 'jpeg',
        jpegQuality: 100,
        jpegChromaSubsampling: '4:4:4',
        metadataPolicy: 'remove-gps',
      },
    });

    const outMeta = await inspectImageMetadata(outPath);
    expect(outMeta.hasGps).toBe(false);
    expect(outMeta.width).toBe(120);
    expect(outMeta.height).toBe(80);

    // XMP sanitizer strips exif:GPS* attributes and elements while preserving Orientation=1
    const rawXmp = Buffer.from(
      '<x:xmpmeta><rdf:Description tiff:Orientation="6" exif:GPSLatitude="12,58.0N"><exif:GPSLongitude>77,35.0E</exif:GPSLongitude></rdf:Description></x:xmpmeta>',
    );
    expect(xmpContainsGps(rawXmp)).toBe(true);
    const cleaned = sanitizeXmp(rawXmp, { removeGps: true, uprightWidth: 120, uprightHeight: 80 });
    expect(xmpContainsGps(cleaned)).toBe(false);
    expect(cleaned.toString('utf8')).toContain('tiff:Orientation="1"');
  });
});

describe('A04, A09, A12, A15: presets, nested batch export, collisions & safety', () => {
  it('A04: persists independent landscape/portrait/square preset settings across restart', async () => {
    const tmp = await makeTempDir('preset');
    const storage1 = new LocalStorage(tmp);
    const presets = await storage1.loadPresets();
    const room = presets.find((p) => p.id === 'preset-default')!;
    expect(presets.length).toBe(1);
    expect(room.name).toBe('Default');
    room.orientations.portrait.anchor = 'top-left';
    room.orientations.landscape.anchor = 'bottom-right';
    room.orientations.landscape.widthValue = 19;
    await storage1.savePresets([room]);

    const storage2 = new LocalStorage(tmp);
    const reloaded = await storage2.loadPresets();
    const reloadedRoom = reloaded[0]!;
    expect(reloadedRoom.orientations.portrait.anchor).toBe('top-left');
    expect(reloadedRoom.orientations.portrait.widthValue).toBe(20);
    expect(reloadedRoom.orientations.landscape.anchor).toBe('bottom-right');
    expect(reloadedRoom.orientations.landscape.widthValue).toBe(19);
  });

  it('A09 + A15: nested Unicode folders, duplicate basenames, corrupt file, unchanged hashes, no-clobber & stale invalidation', async () => {
    const tmp = await makeTempDir('batch');
    const srcRoot = path.join(tmp, 'Shoot — HSR');
    const dstRoot = path.join(tmp, 'Shoot — HSR — stampd');
    const logoPath = path.join(tmp, 'mark.png');
    await fs.mkdir(path.join(srcRoot, 'Koramangala/Bedrooms'), { recursive: true });
    await fs.mkdir(path.join(srcRoot, 'HSR/Bedrooms'), { recursive: true });

    const imgA = path.join(srcRoot, 'Koramangala/Bedrooms/01.JPG');
    const imgB = path.join(srcRoot, 'HSR/Bedrooms/01.JPG');
    const corrupt = path.join(srcRoot, 'HSR/Bedrooms/corrupt.jpg');

    await sharp({
      create: { width: 400, height: 300, channels: 3, background: { r: 230, g: 230, b: 230 } },
    })
      .jpeg()
      .toFile(imgA);
    await sharp({
      create: { width: 300, height: 400, channels: 3, background: { r: 230, g: 230, b: 230 } },
    })
      .jpeg()
      .toFile(imgB);
    await fs.writeFile(corrupt, Buffer.from('not a real jpeg file at all'));
    await sharp({
      create: { width: 120, height: 40, channels: 4, background: { r: 20, g: 20, b: 20, alpha: 1 } },
    })
      .png()
      .toFile(logoPath);

    const hashABefore = await computeFileSha256(imgA);
    const hashBBefore = await computeFileSha256(imgB);

    // Unsafe overlapping destination rejected
    const unsafe = await validateDestinationPath(srcRoot, path.join(srcRoot, 'sub'));
    expect(unsafe.safe).toBe(false);

    const ctrl = new StampdController({
      userDataDir: path.join(tmp, 'userdata'),
      workerDir: path.resolve('dist-electron'),
      emitProgress: () => {},
    });
    await ctrl.init();

    const srcReg = await ctrl.registerSourceFolder(srcRoot);
    await ctrl.registerDestinationFolder(dstRoot);
    const logoInfo = await ctrl.loadLogoFile(logoPath);

    const preset = createDefaultPreset();
    preset.sharedLogoAsset = {
      id: logoInfo.id,
      fileName: logoInfo.fileName,
      digest: logoInfo.digest,
      hintName: logoInfo.fileName,
      originalWidth: logoInfo.originalWidth,
      originalHeight: logoInfo.originalHeight,
      trimBox: logoInfo.trimBox,
    };
    await ctrl.savePreset(preset);

    const scanRes = await ctrl.startScan(srcReg.id);
    expect(scanRes.total).toBe(3);

    const items = ctrl.getItems();
    const corruptItem = items.find((i) => i.fileName === 'corrupt.jpg');
    expect(corruptItem?.status).toBe('unsupported');

    await ctrl.analyseBatch();
    // Ensure both valid items ready
    for (const item of ctrl.getItems()) {
      if (item.status !== 'unsupported') {
        await ctrl.updateOverride({ itemId: item.id, manualApproved: true });
      }
    }

    const expRes = await ctrl.exportBatch({
      settings: { ...DEFAULT_EXPORT_SETTINGS, format: 'png', writeReport: true, reportFormat: 'json' },
    });
    expect(expRes.exported).toBe(2);
    expect(expRes.failed).toBe(0);
    expect(expRes.reportPath).toBeTruthy();

    // Verify nested outputs distinct & untouched source hashes
    await fs.access(path.join(dstRoot, 'Koramangala/Bedrooms/01.png'));
    await fs.access(path.join(dstRoot, 'HSR/Bedrooms/01.png'));
    expect(await computeFileSha256(imgA)).toBe(hashABefore);
    expect(await computeFileSha256(imgB)).toBe(hashBBefore);

    // Collision preflight detects existing files cleanly
    const { collisions } = await planExportTargets({
      items: ctrl.getItems().filter((i) => i.status !== 'unsupported'),
      destinationRoot: dstRoot,
      exportFormat: 'png',
      collisionPolicy: 'suffix',
    });
    expect(collisions.length).toBe(2);
    expect(collisions[0]!.resolvedRelativePath).toMatch(/-2\.png$/);

    // A15: Changing logo bytes invalidates even locked plans
    await sharp({
      create: { width: 120, height: 40, channels: 4, background: { r: 240, g: 240, b: 240, alpha: 1 } },
    })
      .png()
      .toFile(logoPath);
    await ctrl.loadLogoFile(logoPath, logoInfo.id);
    const afterLogoChange = ctrl.getItems().filter((i) => i.status !== 'unsupported');
    expect(afterLogoChange.every((i) => i.plan?.isOutdated === true)).toBe(true);
  });

  it('v1.1.0 Property Queue: detects edited/raw subfolders, skips raw, and strips wrapper cleanly on export', async () => {
    const tmp = await makeTempDir('queue');
    const srcRoot = path.join(tmp, 'Completed');
    const dstRoot = path.join(tmp, 'Completed — stampd');
    const logoPath = path.join(tmp, 'mark.png');

    for (const prop of ['AlphaStay', 'BetaStay']) {
      await fs.mkdir(path.join(srcRoot, prop, 'edited'), { recursive: true });
      await fs.mkdir(path.join(srcRoot, prop, 'raw'), { recursive: true });
      await sharp({
        create: { width: 400, height: 300, channels: 3, background: { r: 235, g: 235, b: 235 } },
      })
        .png()
        .toFile(path.join(srcRoot, prop, 'edited', '01.png'));
      // Raw files must be completely ignored!
      await fs.writeFile(path.join(srcRoot, prop, 'raw', 'DSC001.ARW'), Buffer.from('RAW_BYTES'));
      await sharp({
        create: { width: 400, height: 300, channels: 3, background: { r: 50, g: 50, b: 50 } },
      })
        .jpeg()
        .toFile(path.join(srcRoot, prop, 'raw', '01.jpg'));
    }

    await sharp({
      create: { width: 80, height: 24, channels: 4, background: { r: 20, g: 20, b: 20, alpha: 1 } },
    })
      .png()
      .toFile(logoPath);

    const ctrl = new StampdController({
      userDataDir: path.join(tmp, 'userdata'),
      workerDir: path.resolve('dist-electron'),
      emitProgress: () => {},
    });
    await ctrl.init();
    const srcReg = await ctrl.registerSourceFolder(srcRoot);
    await ctrl.registerDestinationFolder(dstRoot);

    const structure = await ctrl.inspectSourceStructure(srcReg.id);
    expect(structure.isLikelyQueue).toBe(true);
    expect(structure.topLevelSubfolders).toEqual(['AlphaStay', 'BetaStay']);
    expect(structure.commonSubfolders.some((s) => s.name === 'edited' && s.propertyCount === 2)).toBe(true);
    expect(structure.commonSubfolders.some((s) => s.name === 'raw' && s.propertyCount === 2)).toBe(true);

    const logoInfo = await ctrl.loadLogoFile(logoPath);
    const preset = createDefaultPreset();
    preset.sharedLogoAsset = {
      id: logoInfo.id,
      fileName: logoInfo.fileName,
      digest: logoInfo.digest,
      hintName: logoInfo.fileName,
      originalWidth: logoInfo.originalWidth,
      originalHeight: logoInfo.originalHeight,
      trimBox: logoInfo.trimBox,
    };
    await ctrl.savePreset(preset);

    const scanRes = await ctrl.startScan(srcReg.id, {
      queueMode: true,
      includeFolderNames: ['edited'],
      excludeFolderNames: ['raw'],
      stripSubfolderSegment: 'edited',
    });
    expect(scanRes.total).toBe(2);
    expect(ctrl.getItems().every((i) => i.relativePath.includes('/edited/'))).toBe(true);

    await ctrl.analyseBatch();
    for (const item of ctrl.getItems()) {
      await ctrl.updateOverride({ itemId: item.id, manualApproved: true });
    }

    const expRes = await ctrl.exportBatch({
      settings: { ...DEFAULT_EXPORT_SETTINGS, format: 'png', writeReport: false },
    });
    expect(expRes.exported).toBe(2);
    // Wrapper "edited/" stripped cleanly -> Output/AlphaStay/01.png and Output/BetaStay/01.png
    await fs.access(path.join(dstRoot, 'AlphaStay', '01.png'));
    await fs.access(path.join(dstRoot, 'BetaStay', '01.png'));
  });
});
