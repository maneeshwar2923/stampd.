import { test, expect, _electron as electron } from '@playwright/test';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import sharp from 'sharp';

test('A13: first-run tour opens, zero external requests, and usable 1280x720 layout', async () => {
  const externalRequests: string[] = [];

  const cleanEnv = { ...process.env } as Record<string, string>;
  delete cleanEnv.ELECTRON_RUN_AS_NODE;

  const app = await electron.launch({
    args: [path.resolve('.')],
    env: {
      ...cleanEnv,
      NODE_ENV: 'production',
    },
  });

  try {
    const page = await app.firstWindow();
    page.on('request', (req) => {
      const url = req.url();
      if (url.startsWith('http://') || url.startsWith('https://')) {
        externalRequests.push(url);
      }
    });

    await page.waitForLoadState('domcontentloaded');

    // First-run guided tour opens automatically or can be launched via Tour button
    const tourBtn = page.getByRole('button', { name: 'Start guided tour' });
    await expect(tourBtn).toBeVisible();
    const skipBtn = page.getByRole('button', { name: 'Skip tour' });
    if (await skipBtn.isVisible().catch(() => false)) {
      await skipBtn.click();
    }

    // Open Tour on demand and step through first slide
    await tourBtn.click();
    await expect(page.getByRole('dialog', { name: 'Guided tour' })).toBeVisible();
    await page.screenshot({ path: 'test-results/stampd-tour.png' });
    await page.getByRole('button', { name: 'Skip tour' }).click();
    await expect(page.getByRole('dialog', { name: 'Guided tour' })).toBeHidden();

    await expect(page.getByLabel('stampd.')).toBeVisible();
    await expect(page.getByRole('button', { name: 'Open folder' }).first()).toBeVisible();
    await expect(page.getByRole('tab', { name: 'Landscape' })).toBeVisible();
    await expect(page.getByRole('tab', { name: 'Portrait' })).toBeVisible();
    await expect(page.getByRole('tab', { name: 'Square' })).toBeVisible();

    // Switch independent orientation tabs
    await page.getByRole('tab', { name: 'Portrait' }).click();
    await expect(page.getByRole('tab', { name: 'Portrait' })).toHaveAttribute('aria-selected', 'true');

    // Verify 1280x720 layout keeps key actions reachable
    await page.setViewportSize({ width: 1280, height: 720 });
    await expect(page.getByRole('button', { name: /^Export/ })).toBeVisible();
    await expect(page.getByRole('banner').getByRole('button', { name: 'Choose logo' })).toBeVisible();

    // Verify honest fallback label when no ONNX model weights are installed
    await expect(page.getByText(/Texture and contrast only/i)).toBeVisible();

    // Zero remote/external requests
    expect(externalRequests).toEqual([]);

    // Capture empty-state screenshot to verify button sizing & Clash Display wordmark
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.screenshot({ path: 'test-results/stampd-empty-v102.png' });
  } finally {
    await app.close();
  }
});

test('Regression: 96 imported photos open placement setup, then keep preview & inspector visible with zero overflow', async () => {
  const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'stampd-e2e-96-'));
  try {
    const sampleBuf = await sharp({
      create: { width: 800, height: 533, channels: 3, background: { r: 210, g: 205, b: 195 } },
    })
      .jpeg({ quality: 85 })
      .toBuffer();

    await Promise.all(
      Array.from({ length: 96 }, (_, i) =>
        fs.writeFile(path.join(tmpDir, `DSC${String(i + 1).padStart(4, '0')}.jpg`), sampleBuf),
      ),
    );

    const cleanEnv = { ...process.env } as Record<string, string>;
    delete cleanEnv.ELECTRON_RUN_AS_NODE;

    const app = await electron.launch({
      args: [path.resolve('.')],
      env: { ...cleanEnv, NODE_ENV: 'production' },
    });

    try {
      const page = await app.firstWindow();
      await page.waitForLoadState('domcontentloaded');
      await page.setViewportSize({ width: 1440, height: 900 });

      const skipBtn = page.getByRole('button', { name: 'Skip tour' });
      if (await skipBtn.isVisible().catch(() => false)) {
        await skipBtn.click();
      }

      // Import the 96-photo folder via the real IPC bridge
      const res = await page.evaluate(async (folderPath: string) => {
        const w = globalThis as unknown as {
          stampd: { loadDroppedSource: (p: string) => Promise<{ id: string } | null> };
        };
        const reg = await w.stampd.loadDroppedSource(folderPath);
        if (!reg) throw new Error('Failed to register source folder');
        return reg;
      }, tmpDir);

      await page.evaluate(async (id: string) => {
        const w = globalThis as unknown as {
          stampd: { scan: (s: string) => Promise<unknown> };
        };
        await w.stampd.scan(id);
      }, res.id);

      // Big post-import Landscape/Portrait placement setup modal opens automatically!
      const setupDialog = page.getByRole('dialog', { name: 'Watermark placement setup' });
      await expect(setupDialog).toBeVisible({ timeout: 15000 });
      await page.screenshot({ path: 'test-results/stampd-setup-modal.png' });

      // Close setup modal and verify main workspace stays strictly within viewport
      await page.getByRole('button', { name: 'Skip for now' }).click();
      await expect(setupDialog).toBeHidden();

      const previewImg = page.locator('.preview-image-layer img');
      await expect(previewImg).toBeVisible({ timeout: 15000 });

      const boxes = await page.evaluate(() => {
        type RectBox = { left: number; right: number; width: number };
        const g = globalThis as unknown as {
          innerWidth: number;
          document: {
            documentElement: { scrollWidth: number };
            querySelector: (s: string) => { getBoundingClientRect: () => RectBox } | null;
            querySelectorAll: (s: string) => ArrayLike<{
              textContent: string | null;
              getBoundingClientRect: () => RectBox;
            }>;
          };
        };
        const docScrollW = g.document.documentElement.scrollWidth;
        const winW = g.innerWidth;
        const inspector = g.document.querySelector('.inspector')?.getBoundingClientRect();
        const exportBtn = Array.from(g.document.querySelectorAll('header button')).find(
          (b) => /^Export/.test(b.textContent?.trim() ?? ''),
        )?.getBoundingClientRect();
        const img = g.document.querySelector('.preview-image-layer img')?.getBoundingClientRect();
        return { docScrollW, winW, inspector, exportBtn, img };
      });

      expect(boxes.docScrollW).toBeLessThanOrEqual(boxes.winW);
      expect(boxes.inspector).toBeTruthy();
      expect(boxes.inspector!.right).toBeLessThanOrEqual(boxes.winW + 1);
      expect(boxes.exportBtn).toBeTruthy();
      expect(boxes.exportBtn!.right).toBeLessThanOrEqual(boxes.winW + 1);
      expect(boxes.img).toBeTruthy();
      expect(boxes.img!.left).toBeGreaterThanOrEqual(0);
      expect(boxes.img!.right).toBeLessThanOrEqual(boxes.winW);
      expect(boxes.img!.width).toBeGreaterThan(200);

      await expect(page.getByText(/96 photos imported/i)).toBeVisible();

      // Verify Needs review filter actually switches away from active Ready/Pending photo
      await page.getByRole('button', { name: /Needs review/i }).click();
      await expect(page.getByText('No photographs match this filter')).toBeVisible();
      await page.getByRole('button', { name: 'Show all photos' }).click();
      await expect(previewImg).toBeVisible();

      // Verify Portrait (0) filter shows empty state and resets cleanly
      await page.getByLabel('Filter by orientation').selectOption('portrait');
      await expect(page.getByText('No photographs match this filter')).toBeVisible();
      await page.getByRole('button', { name: 'Show all photos' }).click();
      await expect(previewImg).toBeVisible();

      await page.screenshot({ path: 'test-results/stampd-96-loaded.png' });
    } finally {
      await app.close();
    }
  } finally {
    await fs.rm(tmpDir, { recursive: true, force: true }).catch(() => {});
  }
});

test('v1.1.0 Property Queue: import options detects edited/raw and renders live queue sidebar', async () => {
  const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'stampd-e2e-queue-'));
  try {
    const sampleBuf = await sharp({
      create: { width: 800, height: 533, channels: 3, background: { r: 215, g: 210, b: 200 } },
    })
      .jpeg({ quality: 85 })
      .toBuffer();

    const props = ['bluebellsflamingo', 'bluebellszen', 'FF21-KORA', 'mojo aspire'];
    for (const p of props) {
      await fs.mkdir(path.join(tmpDir, p, 'edited'), { recursive: true });
      await fs.mkdir(path.join(tmpDir, p, 'raw'), { recursive: true });
      await fs.writeFile(path.join(tmpDir, p, 'edited', '01.jpg'), sampleBuf);
      await fs.writeFile(path.join(tmpDir, p, 'edited', '02.jpg'), sampleBuf);
      await fs.writeFile(path.join(tmpDir, p, 'raw', '01.raw'), Buffer.from('RAW'));
    }

    const cleanEnv = { ...process.env } as Record<string, string>;
    delete cleanEnv.ELECTRON_RUN_AS_NODE;

    const app = await electron.launch({
      args: [path.resolve('.')],
      env: { ...cleanEnv, NODE_ENV: 'production' },
    });

    try {
      const page = await app.firstWindow();
      await page.waitForLoadState('domcontentloaded');
      await page.setViewportSize({ width: 1440, height: 900 });

      const skipBtn = page.getByRole('button', { name: 'Skip tour' });
      if (await skipBtn.isVisible().catch(() => false)) {
        await skipBtn.click();
      }

      // Inspect structure directly through real IPC bridge
      const reg = await page.evaluate(async (folderPath: string) => {
        const w = globalThis as unknown as {
          stampd: {
            loadDroppedSource: (p: string) => Promise<{ id: string; name: string } | null>;
            inspectSourceStructure: (id: string) => Promise<{
              isLikelyQueue: boolean;
              topLevelSubfolders: string[];
              commonSubfolders: Array<{ name: string; propertyCount: number; hasImages: boolean }>;
            }>;
          };
        };
        const r = await w.stampd.loadDroppedSource(folderPath);
        if (!r) throw new Error('Failed to load folder');
        const st = await w.stampd.inspectSourceStructure(r.id);
        return { r, st };
      }, tmpDir);

      expect(reg.st.isLikelyQueue).toBe(true);
      expect(reg.st.topLevelSubfolders.length).toBe(4);
      expect(reg.st.commonSubfolders.some((s) => s.name === 'edited')).toBe(true);
      expect(reg.st.commonSubfolders.some((s) => s.name === 'raw')).toBe(true);

      // Scan with edited-only / skip-raw options
      await page.evaluate(async (id: string) => {
        const w = globalThis as unknown as {
          stampd: { scan: (s: string, o: Record<string, unknown>) => Promise<unknown> };
        };
        await w.stampd.scan(id, {
          queueMode: true,
          includeFolderNames: ['edited'],
          excludeFolderNames: ['raw'],
          stripSubfolderSegment: 'edited',
        });
      }, reg.r.id);

      const setupDialog = page.getByRole('dialog', { name: 'Watermark placement setup' });
      await expect(setupDialog).toBeVisible({ timeout: 15000 });
      await page.getByRole('button', { name: 'Skip for now' }).click();

      // Only 8 edited photos (4 properties * 2) should be loaded — ZERO raw files!
      await expect(page.getByRole('button', { name: /^All\s*8$/i })).toBeVisible();
      const queue = page.getByRole('complementary', { name: 'Property queue' });
      await expect(queue).toBeVisible();
      await expect(queue.getByText('bluebellsflamingo')).toBeVisible();
      await expect(queue.getByText('FF21-KORA')).toBeVisible();
      await expect(queue.getByText('mojo aspire')).toBeVisible();
      await page.screenshot({ path: 'test-results/stampd-property-queue.png' });
    } finally {
      await app.close();
    }
  } finally {
    await fs.rm(tmpDir, { recursive: true, force: true }).catch(() => {});
  }
});
