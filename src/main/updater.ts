import { autoUpdater } from 'electron-updater';
import { app, BrowserWindow } from 'electron';

export interface UpdateStatusEvent {
  state: 'idle' | 'checking' | 'available' | 'up-to-date' | 'downloading' | 'downloaded' | 'error';
  version?: string;
  progress?: number;
  message: string;
}

/**
 * Strictly opt-in auto-updater backed by GitHub Releases.
 * Never checks automatically on launch so stampd. stays 100% offline-first.
 */
export function setupUpdater(getWindow: () => BrowserWindow | null) {
  autoUpdater.autoDownload = false;
  autoUpdater.autoInstallOnAppQuit = true;

  const send = (ev: UpdateStatusEvent) => {
    const win = getWindow();
    if (win && !win.isDestroyed()) {
      win.webContents.send('stampd:updateStatus', ev);
    }
  };

  autoUpdater.on('checking-for-update', () => {
    send({ state: 'checking', message: 'Checking for updates…' });
  });

  autoUpdater.on('update-available', (info) => {
    send({
      state: 'available',
      version: info.version,
      message: `Update v${info.version} available`,
    });
  });

  autoUpdater.on('update-not-available', () => {
    send({ state: 'up-to-date', version: app.getVersion(), message: `Up to date (v${app.getVersion()})` });
  });

  autoUpdater.on('download-progress', (p) => {
    const pct = Math.round(p.percent ?? 0);
    send({ state: 'downloading', progress: pct, message: `Downloading update… ${pct}%` });
  });

  autoUpdater.on('update-downloaded', (info) => {
    send({
      state: 'downloaded',
      version: info.version,
      message: `v${info.version} ready — restart to install`,
    });
  });

  autoUpdater.on('error', (err) => {
    send({
      state: 'error',
      message: err?.message ?? 'Unable to check for updates.',
    });
  });

  return {
    async check(): Promise<UpdateStatusEvent> {
      if (!app.isPackaged) {
        const msg: UpdateStatusEvent = {
          state: 'error',
          message: 'Updates apply to the installed release build.',
        };
        send(msg);
        return msg;
      }
      try {
        await autoUpdater.checkForUpdates();
        return { state: 'checking', message: 'Checking for updates…' };
      } catch (err) {
        const msg: UpdateStatusEvent = {
          state: 'error',
          message: err instanceof Error ? err.message : 'Unable to reach update server.',
        };
        send(msg);
        return msg;
      }
    },
    async download(): Promise<void> {
      await autoUpdater.downloadUpdate();
    },
    install(): void {
      autoUpdater.quitAndInstall(false, true);
    },
  };
}
