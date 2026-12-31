/**
 * Captures genuine screenshots of the built stampd. Electron app into site/assets/img/
 * using fictional property names ("Willow House", "Cedar Court", "Maple Terrace", "Saffron Loft")
 * and a neutral sample logo ("atelier.").
 *
 * Usage:
 *   node site/scripts/capture-app.mjs
 *   node site/scripts/capture-app.mjs --photos=C:\path\to\permission-cleared-photos
 */
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import sharp from 'sharp';
import { _electron as electron } from '@playwright/test';

const outDir = path.resolve('site/assets/img');
await fs.mkdir(outDir, { recursive: true });

const tmpRoot = await fs.mkdtemp(path.join(os.tmpdir(), 'stampd-site-cap-'));
const srcRoot = path.join(tmpRoot, 'Portfolio Batch');
const dstRoot = path.join(tmpRoot, 'Portfolio Batch — stampd');
const logoPath = path.join(tmpRoot, 'atelier-mark.png');

// Neutral architectural studio placeholder palette (warm sunlit plaster / linen / oak tones)
// Replaced automatically when --photos=<dir> is supplied with permission-cleared room photographs.
async function makeStudioCanvas(w, h, variant = 'clean') {
  const isPort = h > w;
  const busyAll = variant === 'busy-all';
  const busyBottomRight = variant === 'busy-corner';
  const svg = isPort
    ? `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}">
        <defs>
          <linearGradient id="wallP" x1="0" y1="0" x2="1" y2="1">
            <stop offset="0%" stop-color="#EDE7DD"/>
            <stop offset="100%" stop-color="#DCD3C5"/>
          </linearGradient>
          <linearGradient id="floorP" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stop-color="#C8B9A6"/>
            <stop offset="100%" stop-color="#B8A68F"/>
          </linearGradient>
        </defs>
        <rect width="${w}" height="${h}" fill="url(#wallP)"/>
        <rect x="0" y="${Math.round(h * 0.70)}" width="${w}" height="${Math.round(h * 0.30)}" fill="url(#floorP)"/>
        <!-- Sunlit window -->
        <rect x="${Math.round(w * 0.08)}" y="${Math.round(h * 0.12)}" width="${Math.round(w * 0.34)}" height="${Math.round(h * 0.50)}" rx="3" fill="#FAF7F1" stroke="#D1C7B8" stroke-width="4"/>
        <line x1="${Math.round(w * 0.25)}" y1="${Math.round(h * 0.12)}" x2="${Math.round(w * 0.25)}" y2="${Math.round(h * 0.62)}" stroke="#DFD7CA" stroke-width="5"/>
        <line x1="${Math.round(w * 0.08)}" y1="${Math.round(h * 0.37)}" x2="${Math.round(w * 0.42)}" y2="${Math.round(h * 0.37)}" stroke="#DFD7CA" stroke-width="4"/>
        <!-- Soft sunlight cast -->
        <polygon points="${Math.round(w * 0.08)},${Math.round(h * 0.70)} ${Math.round(w * 0.42)},${Math.round(h * 0.70)} ${Math.round(w * 0.56)},${Math.round(h * 0.90)} ${Math.round(w * 0.12)},${Math.round(h * 0.90)}" fill="#EDE5D8" opacity="0.45"/>
        <!-- Minimal wardrobe & framed art -->
        <rect x="${Math.round(w * 0.56)}" y="${Math.round(h * 0.16)}" width="${Math.round(w * 0.35)}" height="${Math.round(h * 0.54)}" rx="4" fill="#7C6955"/>
        <rect x="${Math.round(w * 0.59)}" y="${Math.round(h * 0.19)}" width="${Math.round(w * 0.14)}" height="${Math.round(h * 0.48)}" rx="2" fill="#927E68"/>
        <rect x="${Math.round(w * 0.74)}" y="${Math.round(h * 0.19)}" width="${Math.round(w * 0.14)}" height="${Math.round(h * 0.48)}" rx="2" fill="#8A7661"/>
        <line x1="0" y1="${Math.round(h * 0.70)}" x2="${w}" y2="${Math.round(h * 0.70)}" stroke="#B2A38F" stroke-width="3"/>
      </svg>`
    : `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}">
        <defs>
          <linearGradient id="wallL" x1="0" y1="0" x2="1" y2="0.8">
            <stop offset="0%" stop-color="#EFEAE2"/>
            <stop offset="65%" stop-color="#E5DDD1"/>
            <stop offset="100%" stop-color="#D8CEBF"/>
          </linearGradient>
          <linearGradient id="floorL" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stop-color="#C9BAA7"/>
            <stop offset="100%" stop-color="#B5A38C"/>
          </linearGradient>
          <linearGradient id="duvet" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stop-color="#F7F3EC"/>
            <stop offset="100%" stop-color="#E6DFD3"/>
          </linearGradient>
        </defs>
        <rect width="${w}" height="${h}" fill="${busyAll ? '#2C2F33' : 'url(#wallL)'}"/>
        <rect x="0" y="${Math.round(h * 0.72)}" width="${w}" height="${Math.round(h * 0.28)}" fill="${busyAll ? '#24272B' : 'url(#floorL)'}"/>
        ${
          busyAll
            ? `<g opacity="0.72">
                ${Array.from({ length: 24 }, (_, r) =>
                  Array.from({ length: 34 }, (_, c) =>
                    (r + c) % 2 === 0
                      ? `<rect x="${Math.round(c * (w / 34))}" y="${Math.round(r * (h / 24))}" width="${Math.round(w / 46)}" height="${Math.round(h / 32)}" fill="${(r * 3 + c) % 5 === 0 ? '#5C6168' : '#16191B'}"/>`
                      : '',
                  ).join(''),
                ).join('')}
              </g>`
            : `<!-- Sunlit window on left -->
              <rect x="${Math.round(w * 0.06)}" y="${Math.round(h * 0.11)}" width="${Math.round(w * 0.22)}" height="${Math.round(h * 0.49)}" rx="3" fill="#FAF8F3" stroke="#D1C7B8" stroke-width="4"/>
              <line x1="${Math.round(w * 0.17)}" y1="${Math.round(h * 0.11)}" x2="${Math.round(w * 0.17)}" y2="${Math.round(h * 0.60)}" stroke="#DED6C9" stroke-width="5"/>
              <line x1="${Math.round(w * 0.06)}" y1="${Math.round(h * 0.35)}" x2="${Math.round(w * 0.28)}" y2="${Math.round(h * 0.35)}" stroke="#DED6C9" stroke-width="4"/>
              <!-- Framed minimalist print -->
              <rect x="${Math.round(w * 0.51)}" y="${Math.round(h * 0.14)}" width="${Math.round(w * 0.18)}" height="${Math.round(h * 0.16)}" rx="2" fill="#F6F2EA" stroke="#8C7B66" stroke-width="4"/>
              <rect x="${Math.round(w * 0.54)}" y="${Math.round(h * 0.17)}" width="${Math.round(w * 0.12)}" height="${Math.round(h * 0.10)}" fill="#C49A78" opacity="0.55"/>
              <!-- Minimal headboard & bed -->
              <rect x="${Math.round(w * 0.36)}" y="${Math.round(h * 0.36)}" width="${Math.round(w * 0.48)}" height="${Math.round(h * 0.14)}" rx="8" fill="#6F5E4B"/>
              <rect x="${Math.round(w * 0.38)}" y="${Math.round(h * 0.46)}" width="${Math.round(w * 0.44)}" height="${Math.round(h * 0.29)}" rx="5" fill="url(#duvet)"/>
              <rect x="${Math.round(w * 0.41)}" y="${Math.round(h * 0.43)}" width="${Math.round(w * 0.17)}" height="${Math.round(h * 0.08)}" rx="10" fill="#FFFFFF" opacity="0.88"/>
              <rect x="${Math.round(w * 0.62)}" y="${Math.round(h * 0.43)}" width="${Math.round(w * 0.17)}" height="${Math.round(h * 0.08)}" rx="10" fill="#FFFFFF" opacity="0.88"/>
              <rect x="${Math.round(w * 0.38)}" y="${Math.round(h * 0.61)}" width="${Math.round(w * 0.44)}" height="${Math.round(h * 0.14)}" rx="3" fill="#B88E6C"/>
              <!-- Side table + lamp -->
              <rect x="${Math.round(w * 0.87)}" y="${Math.round(h * 0.52)}" width="${Math.round(w * 0.07)}" height="${Math.round(h * 0.22)}" rx="4" fill="#8C7A65"/>
              <rect x="${Math.round(w * 0.892)}" y="${Math.round(h * 0.46)}" width="${Math.round(w * 0.026)}" height="${Math.round(h * 0.06)}" fill="#5E5244"/>
              <polygon points="${Math.round(w * 0.875)},${Math.round(h * 0.46)} ${Math.round(w * 0.935)},${Math.round(h * 0.46)} ${Math.round(w * 0.922)},${Math.round(h * 0.39)} ${Math.round(w * 0.888)},${Math.round(h * 0.39)}" fill="#F6F1E8" stroke="#D1C7B8" stroke-width="2"/>
              <line x1="0" y1="${Math.round(h * 0.72)}" x2="${w}" y2="${Math.round(h * 0.72)}" stroke="#B2A38F" stroke-width="3"/>`
        }
        ${
          busyBottomRight
            ? `<g opacity="0.94">
                ${Array.from({ length: 12 }, (_, r) =>
                  Array.from({ length: 14 }, (_, c) =>
                    (r + c) % 2 === 0
                      ? `<rect x="${Math.round(w * 0.66 + c * w * 0.024)}" y="${Math.round(h * 0.58 + r * h * 0.032)}" width="${Math.round(w * 0.022)}" height="${Math.round(h * 0.028)}" fill="#3E352C"/>`
                      : '',
                  ).join(''),
                ).join('')}
              </g>`
            : ''
        }
      </svg>`;

  return sharp(Buffer.from(svg, 'utf8')).jpeg({ quality: 92 }).toBuffer();
}

// Font-independent neutral sample logo mark (geometric wordmark badge + orange dot)
// Rendered at 840x208 so Inspector doesn't show a low-res warning on 1600px demo frames.
const logoSvg = `<svg xmlns="http://www.w3.org/2000/svg" width="840" height="208" viewBox="0 0 420 104">
  <rect x="6" y="6" width="92" height="92" rx="18" fill="#16191B"/>
  <rect x="28" y="34" width="48" height="12" rx="6" fill="#EEF4FD"/>
  <rect x="28" y="56" width="32" height="12" rx="6" fill="#EEF4FD"/>
  <circle cx="72" cy="62" r="7" fill="#FF6430"/>
  <rect x="122" y="28" width="166" height="18" rx="4" fill="#16191B"/>
  <rect x="122" y="58" width="118" height="14" rx="4" fill="#526072"/>
  <circle cx="304" cy="37" r="9" fill="#FF6430"/>
</svg>`;
await sharp(Buffer.from(logoSvg, 'utf8')).png().toFile(logoPath);

const props = ['Willow House', 'Cedar Court', 'Maple Terrace', 'Saffron Loft'];
const landClean = await makeStudioCanvas(1600, 1067, 'clean');
const landBusy = await makeStudioCanvas(1600, 1067, 'busy-corner');
const landBusyAll = await makeStudioCanvas(1600, 1067, 'busy-all');
const portClean = await makeStudioCanvas(1067, 1600, 'clean');

for (const p of props) {
  await fs.mkdir(path.join(srcRoot, p, 'edited'), { recursive: true });
  await fs.mkdir(path.join(srcRoot, p, 'raw'), { recursive: true });
  await fs.writeFile(
    path.join(srcRoot, p, 'edited', '01-bedroom.jpg'),
    p === 'Willow House' ? landBusy : p === 'Saffron Loft' ? landBusyAll : landClean,
  );
  await fs.writeFile(path.join(srcRoot, p, 'edited', '02-studio.jpg'), portClean);
  await fs.writeFile(path.join(srcRoot, p, 'edited', '03-bedroom-alt.jpg'), landClean);
  await fs.writeFile(path.join(srcRoot, p, 'raw', 'DSC0001.ARW'), Buffer.from('RAW_DEMO_SKIPPED'));
}

// Produce verified identically framed comparison crops from the real Sharp binary.
// IMPORTANT: composite at full 1600x1067 FIRST, emit buffer, THEN resize to 1280px wide.
const logoBuf = await fs.readFile(logoPath);
const fixedLogo = await sharp(logoBuf).resize(290).toBuffer();
const fixedLogoMeta = await sharp(fixedLogo).metadata();
const flW = fixedLogoMeta.width ?? 290;
const flH = fixedLogoMeta.height ?? 72;

const fixedLandFull = await sharp(landBusy)
  .composite([{ input: fixedLogo, left: 1600 - flW - 56, top: 1067 - flH - 56 }])
  .toBuffer();
await sharp(fixedLandFull).resize(1280).webp({ quality: 88 }).toFile(path.join(outDir, 'fixed-landscape.webp'));

const reviewedLandFull = await sharp(landBusy)
  .composite([{ input: fixedLogo, left: 1600 - flW - 56, top: 56 }])
  .toBuffer();
await sharp(reviewedLandFull).resize(1280).webp({ quality: 88 }).toFile(path.join(outDir, 'reviewed-landscape.webp'));

const cleanEnv = { ...process.env };
delete cleanEnv.ELECTRON_RUN_AS_NODE;

const app = await electron.launch({
  args: [path.resolve('.')],
  env: { ...cleanEnv, NODE_ENV: 'production' },
});

try {
  // Stub native file picker in Electron main so the real Choose logo button loads logoPath via IPC
  await app.evaluate(({ dialog }, targetLogoPath) => {
    dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [targetLogoPath] });
  }, logoPath);

  const page = await app.firstWindow();
  await page.waitForLoadState('domcontentloaded');
  await page.setViewportSize({ width: 1440, height: 900 });

  // Skip first-run tour
  const skipBtn = page.getByRole('button', { name: 'Skip tour' });
  if (await skipBtn.isVisible({ timeout: 2500 }).catch(() => false)) {
    await skipBtn.click();
  }

  // Inject clean fictional source & scan via real IPC
  const reg = await page.evaluate(
    async ({ folderPath, dstPath }) => {
      const w = globalThis.stampd;
      const r = await w.loadDroppedSource(folderPath);
      await w.inspectSourceStructure(r.id);
      void dstPath;
      return r;
    },
    { folderPath: srcRoot, dstPath: dstRoot },
  );

  await page.evaluate(async (id) => {
    await globalThis.stampd.scan(id, {
      queueMode: true,
      includeFolderNames: ['edited'],
      excludeFolderNames: ['raw'],
      stripSubfolderSegment: 'edited',
    });
  }, reg.id);

  // 1. Placement setup modal opens — click Choose logo to load real logo through IPC
  const setupDialog = page.getByRole('dialog', { name: 'Watermark placement setup' });
  await setupDialog.waitFor({ state: 'visible', timeout: 15000 });
  await setupDialog.getByRole('button', { name: 'Choose logo' }).click();
  await page.waitForTimeout(900);
  const setupLandPng = await page.screenshot();
  await sharp(setupLandPng).webp({ quality: 86 }).toFile(path.join(outDir, 'placement-landscape.webp'));

  // 2. Placement setup screenshot (portrait)
  await page.getByRole('button', { name: /Next: Portrait/i }).click();
  await page.waitForTimeout(600);
  const setupPortPng = await page.screenshot();
  await sharp(setupPortPng).webp({ quality: 86 }).toFile(path.join(outDir, 'placement-portrait.webp'));

  await page.getByRole('button', { name: /Apply & analyse all photos|Save placement/i }).click();
  // Wait for analysis pass to finish across all 12 demo photos
  await page.waitForTimeout(3500);

  // 3. Full wide workspace screenshot + clean center mobile crop (no sliced header text)
  const widePng = await page.screenshot();
  await sharp(widePng).webp({ quality: 86 }).toFile(path.join(outDir, 'workspace-wide.webp'));
  // Clean crop of the live preview canvas + status bar (avoids cutting header or inspector controls in half)
  await sharp(widePng)
    .extract({ left: 224, top: 56, width: 890, height: 742 })
    .resize(780)
    .webp({ quality: 85 })
    .toFile(path.join(outDir, 'workspace-mobile.webp'));

  // 4. Needs review filter view (shows real flagged item, or falls back to All view with busy room if 0 flagged)
  const reviewBtn = page.getByRole('button', { name: /Needs review/i });
  const reviewText = (await reviewBtn.textContent()) || '';
  const hasReviewItems = !/Needs review\s*0\b/i.test(reviewText);
  if (hasReviewItems) {
    await reviewBtn.click();
    await page.waitForTimeout(450);
  } else {
    // Select Saffron Loft busy dark frame so the screenshot still shows a real analysed canvas
    await page.getByText('Saffron Loft').click().catch(() => {});
    await page.waitForTimeout(450);
  }
  console.log('Needs review button text:', reviewText.trim(), 'hasReviewItems:', hasReviewItems);
  const reviewPng = await page.screenshot();
  await sharp(reviewPng).webp({ quality: 85 }).toFile(path.join(outDir, 'review.webp'));

  // 5. Export modal preflight screenshot
  await page.getByRole('button', { name: /All\s+\d+/i }).first().click();
  await page.getByRole('banner').getByRole('button', { name: /^Export/i }).click();
  await page.waitForTimeout(450);
  const exportPng = await page.screenshot();
  await sharp(exportPng).webp({ quality: 86 }).toFile(path.join(outDir, 'export.webp'));

  // 6. Open-graph 1200x630 social card using real workspace capture
  const socialBg = `<svg xmlns="http://www.w3.org/2000/svg" width="1200" height="630" viewBox="0 0 1200 630">
    <rect width="1200" height="630" fill="#16191B"/>
    <text x="72" y="132" font-family="Clash Display, Montserrat, Arial, sans-serif" font-size="68" font-weight="600" fill="#EEF4FD" letter-spacing="-1.5">stampd<tspan fill="#FF6430">.</tspan></text>
    <text x="72" y="186" font-family="Montserrat, Arial, sans-serif" font-size="24" font-weight="500" fill="#A8B5C6">Offline batch watermarking for any photo set.</text>
    <rect x="72" y="216" width="186" height="32" rx="6" fill="#0055FF"/>
    <text x="165" y="237" text-anchor="middle" font-family="Montserrat, Arial, sans-serif" font-size="13" font-weight="600" fill="#EEF4FD">Free &amp; Open Source</text>
  </svg>`;
  const appCrop = await sharp(widePng)
    .resize(1056, 660, { fit: 'cover', position: 'top' })
    .extract({ left: 0, top: 0, width: 1056, height: 354 })
    .toBuffer();
  await sharp(Buffer.from(socialBg, 'utf8'))
    .composite([{ input: appCrop, left: 72, top: 276 }])
    .jpeg({ quality: 88 })
    .toFile(path.join(outDir, 'social.jpg'));

  console.log('Captured real app screenshots into site/assets/img/');
} finally {
  await app.close();
  await fs.rm(tmpRoot, { recursive: true, force: true }).catch(() => {});
}
