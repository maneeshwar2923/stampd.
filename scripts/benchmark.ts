/**
 * A14 stress benchmark harness (deterministic synthetic images).
 * Run with: npm run bench
 * Accepts optional --count=500 (default 60 for quick local verification).
 */
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import sharp from 'sharp';
import { StampdController } from '../src/main/controller';
import { createDefaultPreset, DEFAULT_EXPORT_SETTINGS } from '../src/shared/defaults';

const countArg = process.argv.find((a) => a.startsWith('--count='));
const totalImages = countArg ? Math.max(1, Number(countArg.split('=')[1]) || 60) : 60;

async function main() {
  const tmp = await fs.mkdtemp(path.join(os.tmpdir(), 'stampd-bench-'));
  const srcRoot = path.join(tmp, 'src');
  const dstRoot = path.join(tmp, 'out');
  const logoPath = path.join(tmp, 'logo.png');
  await fs.mkdir(srcRoot, { recursive: true });

  await sharp({
    create: { width: 1200, height: 320, channels: 4, background: { r: 24, g: 26, b: 30, alpha: 1 } },
  })
    .png()
    .toFile(logoPath);

  console.log(`Generating ${totalImages} synthetic mixed-resolution fixtures...`);
  for (let i = 0; i < totalImages; i++) {
    const isPortrait = i % 3 === 0;
    const isHighRes = i % 10 === 0; // 24 MP sample (6000x4000)
    const w = isHighRes ? (isPortrait ? 4000 : 6000) : isPortrait ? 1200 : 1600;
    const h = isHighRes ? (isPortrait ? 6000 : 4000) : isPortrait ? 1600 : 1200;
    await sharp({
      create: { width: w, height: h, channels: 3, background: { r: 225, g: 225, b: 220 } },
    })
      .jpeg({ quality: 88 })
      .toFile(path.join(srcRoot, `img-${String(i + 1).padStart(4, '0')}.jpg`));
  }

  const ctrl = new StampdController({
    userDataDir: path.join(tmp, 'userData'),
    workerDir: path.resolve('dist-electron'),
    emitProgress: () => {},
  });
  await ctrl.init();
  const src = await ctrl.registerSourceFolder(srcRoot);
  await ctrl.registerDestinationFolder(dstRoot);
  const logo = await ctrl.loadLogoFile(logoPath);

  const preset = createDefaultPreset();
  preset.sharedLogoAsset = {
    id: logo.id,
    fileName: logo.fileName,
    digest: logo.digest,
    hintName: logo.fileName,
    originalWidth: logo.originalWidth,
    originalHeight: logo.originalHeight,
    trimBox: logo.trimBox,
  };
  await ctrl.savePreset(preset);

  const t0 = performance.now();
  await ctrl.startScan(src.id);
  const scanMs = Math.round(performance.now() - t0);

  const t1 = performance.now();
  await ctrl.analyseBatch();
  const analyseMs = Math.round(performance.now() - t1);

  const items = ctrl.getItems();
  const anaLatencies = items
    .map((i) => i.plan?.analysisMs ?? 0)
    .filter((n) => n > 0)
    .sort((a, b) => a - b);
  const medianAna = anaLatencies[Math.floor(anaLatencies.length / 2)] ?? 0;

  for (const item of items) {
    if (item.status !== 'unsupported') {
      await ctrl.updateOverride({ itemId: item.id, manualApproved: true });
    }
  }

  const t2 = performance.now();
  const exp = await ctrl.exportBatch({
    settings: { ...DEFAULT_EXPORT_SETTINGS, format: 'jpeg', jpegQuality: 100, jpegChromaSubsampling: '4:4:4' },
  });
  const exportMs = Math.round(performance.now() - t2);

  const expLatencies = ctrl
    .getItems()
    .map((i) => i.exportMs ?? 0)
    .filter((n) => n > 0)
    .sort((a, b) => a - b);
  const medianExp = expLatencies[Math.floor(expLatencies.length / 2)] ?? 0;

  const peakRssMb = Math.round(process.memoryUsage().rss / (1024 * 1024));

  console.log(
    JSON.stringify(
      {
        totalImages,
        scanMs,
        analyseMs,
        exportMs,
        medianAnalysisMs: medianAna,
        medianExportMs: medianExp,
        exported: exp.exported,
        failed: exp.failed,
        rssMb: peakRssMb,
      },
      null,
      2,
    ),
  );

  await fs.rm(tmp, { recursive: true, force: true });
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
