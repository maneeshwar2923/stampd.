import { app, BrowserWindow, dialog, ipcMain, session, shell } from 'electron';
import fs from 'node:fs/promises';
import path from 'node:path';
import { z } from 'zod';
import { BRAND } from '../shared/brand';
import { StampdController } from './controller';
import { setupUpdater } from './updater';
import type { JobProgressEvent } from '../shared/types';

let mainWindow: BrowserWindow | null = null;
let controller: StampdController | null = null;

function resolveAppIconPath(): string {
  if (app.isPackaged) {
    return path.join(process.resourcesPath, 'resources', process.platform === 'win32' ? 'icon.ico' : 'icon.png');
  }
  return path.resolve('resources', process.platform === 'win32' ? 'icon.ico' : 'icon.png');
}

function createWindow(): BrowserWindow {
  const iconPath = resolveAppIconPath();
  const win = new BrowserWindow({
    width: 1440,
    height: 900,
    minWidth: 1024,
    minHeight: 640,
    backgroundColor: '#16191B',
    title: BRAND.displayName,
    icon: iconPath,
    autoHideMenuBar: true,
    show: false,
    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'),
      contextIsolation: true,
      sandbox: true,
      nodeIntegration: false,
      webSecurity: true,
      allowRunningInsecureContent: false,
    },
  });

  // Restrict navigation and popups to local app origin only
  win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  win.webContents.on('will-navigate', (event, url) => {
    const isDev = Boolean(process.env.VITE_DEV_SERVER_URL);
    if (isDev && url.startsWith(process.env.VITE_DEV_SERVER_URL!)) return;
    if (url.startsWith('file://')) return;
    event.preventDefault();
  });

  win.once('ready-to-show', () => win.show());

  const devUrl = process.env.VITE_DEV_SERVER_URL;
  if (devUrl) {
    win.loadURL(devUrl);
  } else {
    const indexPath = path.join(__dirname, '../dist/index.html');
    win.loadFile(indexPath);
  }

  return win;
}

function registerNetworkPolicy(): void {
  // Enforce strict offline CSP and block remote network requests in production builds
  session.defaultSession.webRequest.onBeforeRequest((details, callback) => {
    const url = details.url;
    const isDev = Boolean(process.env.VITE_DEV_SERVER_URL);
    if (
      url.startsWith('file://') ||
      url.startsWith('data:') ||
      url.startsWith('blob:') ||
      url.startsWith('devtools://') ||
      (isDev && (url.startsWith('http://127.0.0.1:5173') || url.startsWith('ws://127.0.0.1:5173')))
    ) {
      callback({});
      return;
    }
    callback({ cancel: true });
  });
}

function registerIpc(ctrl: StampdController): void {
  ipcMain.handle('stampd:getInitialState', () => ctrl.getInitialState());

  ipcMain.handle('stampd:chooseSource', async () => {
    if (!mainWindow) return null;
    const res = await dialog.showOpenDialog(mainWindow, {
      title: 'Choose photograph folder',
      properties: ['openDirectory'],
    });
    if (res.canceled || !res.filePaths[0]) return null;
    return ctrl.registerSourceFolder(res.filePaths[0]);
  });

  ipcMain.handle('stampd:closeSource', () => {
    ctrl.closeSource();
  });

  ipcMain.handle('stampd:loadDroppedSource', async (_e, folderPath: unknown) => {
    const p = z.string().min(1).parse(folderPath);
    return ctrl.registerSourceFolder(p);
  });

  ipcMain.handle('stampd:chooseLogo', async (_e, existingLogoId?: unknown) => {
    if (!mainWindow) return null;
    const validExisting = existingLogoId ? z.string().min(1).parse(existingLogoId) : undefined;
    const res = await dialog.showOpenDialog(mainWindow, {
      title: 'Choose watermark logo',
      properties: ['openFile'],
      filters: [
        { name: 'Images & SVG', extensions: ['png', 'webp', 'svg', 'jpg', 'jpeg', 'tif', 'tiff'] },
      ],
    });
    if (res.canceled || !res.filePaths[0]) return null;
    return ctrl.loadLogoFile(res.filePaths[0], validExisting);
  });

  ipcMain.handle('stampd:getLogoFullDataUrl', (_e, logoId: unknown, trimAlpha: unknown) =>
    ctrl.getLogoFullDataUrl(z.string().min(1).parse(logoId), z.boolean().parse(trimAlpha)),
  );

  ipcMain.handle('stampd:chooseDestination', async () => {
    if (!mainWindow) return null;
    const res = await dialog.showOpenDialog(mainWindow, {
      title: 'Choose destination folder',
      properties: ['openDirectory', 'createDirectory'],
    });
    if (res.canceled || !res.filePaths[0]) return null;
    return ctrl.registerDestinationFolder(res.filePaths[0]);
  });

  ipcMain.handle('stampd:chooseModelManifest', async () => {
    if (!mainWindow) return null;
    const res = await dialog.showOpenDialog(mainWindow, {
      title: 'Select local ONNX model manifest',
      properties: ['openFile'],
      filters: [{ name: 'JSON manifest', extensions: ['json'] }],
    });
    if (res.canceled || !res.filePaths[0]) return null;
    return ctrl.loadModelManifest(res.filePaths[0]);
  });

  ipcMain.handle('stampd:setExcludedDirs', (_e, dirs: unknown) =>
    ctrl.setExcludedDirs(z.array(z.string()).parse(dirs)),
  );

  ipcMain.handle('stampd:inspectSourceStructure', (_e, sourceId: unknown) =>
    ctrl.inspectSourceStructure(z.string().min(1).parse(sourceId)),
  );

  ipcMain.handle('stampd:scan', (_e, sourceId: unknown, options?: unknown) =>
    ctrl.startScan(
      z.string().min(1).parse(sourceId),
      options
        ? z
            .object({
              queueMode: z.boolean().optional(),
              includeFolderNames: z.array(z.string()).optional(),
              excludeFolderNames: z.array(z.string()).optional(),
              stripSubfolderSegment: z.string().nullable().optional(),
            })
            .parse(options)
        : undefined,
    ),
  );

  ipcMain.handle('stampd:getItems', () => ctrl.getItems());

  ipcMain.handle('stampd:getPreview', (_e, itemId: unknown, mode: unknown) =>
    ctrl.getPreview(z.string().min(1).parse(itemId), z.enum(['thumbnail', 'preview']).parse(mode)),
  );

  ipcMain.handle('stampd:analyse', (_e, params?: unknown) =>
    ctrl.analyseBatch(
      params
        ? z
            .object({
              itemIds: z.array(z.string()).optional(),
              orientations: z.array(z.enum(['landscape', 'portrait', 'square'])).optional(),
              forceUnlocked: z.boolean().optional(),
            })
            .parse(params)
        : undefined,
    ),
  );

  ipcMain.handle('stampd:updateOverride', (_e, payload: unknown) => ctrl.updateOverride(payload));

  ipcMain.handle('stampd:applyEditToSelected', (_e, srcId: unknown, targets: unknown) =>
    ctrl.applyEditToSelected(z.string().min(1).parse(srcId), z.array(z.string()).parse(targets)),
  );

  ipcMain.handle('stampd:savePreset', (_e, preset: unknown) => ctrl.savePreset(preset));
  ipcMain.handle('stampd:deletePreset', (_e, id: unknown) =>
    ctrl.deletePreset(z.string().min(1).parse(id)),
  );
  ipcMain.handle('stampd:duplicatePreset', (_e, id: unknown, newName: unknown) =>
    ctrl.duplicatePreset(z.string().min(1).parse(id), z.string().min(1).max(80).parse(newName)),
  );
  ipcMain.handle('stampd:setActivePreset', (_e, id: unknown) =>
    ctrl.setActivePreset(z.string().min(1).parse(id)),
  );

  ipcMain.handle('stampd:importPreset', async () => {
    if (!mainWindow) return null;
    const res = await dialog.showOpenDialog(mainWindow, {
      title: 'Import preset JSON',
      properties: ['openFile'],
      filters: [{ name: 'stampd preset', extensions: ['json'] }],
    });
    if (res.canceled || !res.filePaths[0]) return null;
    const text = await fs.readFile(res.filePaths[0], 'utf8');
    return ctrl.importPresetFromJson(text);
  });

  ipcMain.handle('stampd:exportPreset', async (_e, presetId: unknown) => {
    if (!mainWindow) return false;
    const id = z.string().min(1).parse(presetId);
    const json = ctrl.exportPresetToJson(id);
    const res = await dialog.showSaveDialog(mainWindow, {
      title: 'Export preset JSON',
      defaultPath: `preset${BRAND.presetFileExtension}`,
      filters: [{ name: 'stampd preset', extensions: ['json'] }],
    });
    if (res.canceled || !res.filePath) return false;
    await fs.writeFile(res.filePath, json, 'utf8');
    return true;
  });

  ipcMain.handle(
    'stampd:preflightExport',
    (_e, settings: unknown, selectedIds?: unknown, propertyName?: unknown) =>
      ctrl.preflightExport(
        settings,
        selectedIds ? z.array(z.string()).parse(selectedIds) : undefined,
        propertyName ? z.string().min(1).parse(propertyName) : undefined,
      ),
  );

  ipcMain.handle('stampd:exportBatch', (_e, params: unknown) =>
    ctrl.exportBatch(
      z
        .object({
          settings: z.any(),
          selectedIds: z.array(z.string()).optional(),
          propertyName: z.string().optional(),
          propertyNames: z.array(z.string()).optional(),
          skipAlreadyExported: z.boolean().optional(),
          retryFailedOnly: z.boolean().optional(),
        })
        .parse(params) as Parameters<StampdController['exportBatch']>[0],
    ),
  );

  ipcMain.handle('stampd:enqueuePropertyExport', (_e, params: unknown) =>
    ctrl.enqueuePropertyExport(
      z
        .object({
          propertyName: z.string().min(1),
          settings: z.any(),
        })
        .parse(params) as Parameters<StampdController['enqueuePropertyExport']>[0],
    ),
  );

  ipcMain.handle('stampd:pauseExport', () => ctrl.pauseExport());
  ipcMain.handle('stampd:resumeExport', () => ctrl.resumeExport());

  ipcMain.handle('stampd:revealOutput', async () => {
    const dest = ctrl.getDestinationPath();
    if (dest) {
      await shell.openPath(dest);
    }
  });

  ipcMain.handle('stampd:cancel', (_e, jobId?: unknown) =>
    ctrl.cancel(jobId ? z.string().parse(jobId) : undefined),
  );

  ipcMain.handle('stampd:clearHistory', () => ctrl.clearLocalHistory());
}

app.setAppUserModelId(BRAND.appId);

app.whenReady().then(async () => {
  registerNetworkPolicy();

  const emitProgress = (event: JobProgressEvent) => {
    if (mainWindow && !mainWindow.isDestroyed()) {
      mainWindow.webContents.send('stampd:progress', event);
    }
  };

  controller = new StampdController({
    userDataDir: app.getPath('userData'),
    workerDir: __dirname,
    emitProgress,
  });
  await controller.init();

  registerIpc(controller);
  const updater = setupUpdater(() => mainWindow);
  ipcMain.handle('stampd:checkForUpdates', () => updater.check());
  ipcMain.handle('stampd:downloadUpdate', () => updater.download());
  ipcMain.handle('stampd:installUpdate', () => updater.install());

  mainWindow = createWindow();

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) {
      mainWindow = createWindow();
    }
  });
});

app.on('window-all-closed', () => {
  controller?.cancel();
  if (process.platform !== 'darwin') {
    app.quit();
  }
});
