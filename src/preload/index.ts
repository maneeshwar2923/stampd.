import { contextBridge, ipcRenderer } from 'electron';
import type {
  ExportPreflight,
  ExportResult,
  ExportSettings,
  JobProgressEvent,
  LogoAssetInfo,
  Orientation,
  PhotoItem,
  Preset,
} from '../shared/types';

export interface StampdBridgeApi {
  getInitialState: () => Promise<{
    brand: {
      displayName: string;
      id: string;
      tagline: string;
      outputFolderSuffix: string;
      version: string;
    };
    presets: Preset[];
    activePresetId: string;
    modelStatus: { available: boolean; name?: string; message: string };
    source: { id: string | null; name: string } | null;
    destination: { id: string | null; name: string } | null;
  }>;
  chooseSource: () => Promise<{
    id: string;
    name: string;
    suggestedDestinationName: string;
    suggestedDestinationId: string;
  } | null>;
  closeSource: () => Promise<void>;
  loadDroppedSource: (folderNameOrPath: string) => Promise<{
    id: string;
    name: string;
    suggestedDestinationName: string;
    suggestedDestinationId: string;
  } | null>;
  chooseLogo: (existingLogoId?: string) => Promise<LogoAssetInfo | null>;
  getLogoFullDataUrl: (logoId: string, trimAlpha: boolean) => Promise<string | null>;
  chooseDestination: () => Promise<{
    id: string;
    name: string;
    safe: boolean;
    reason: string | null;
  } | null>;
  chooseModelManifest: () => Promise<{ available: boolean; message: string } | null>;
  setExcludedDirs: (dirs: string[]) => Promise<void>;
  scan: (sourceId: string) => Promise<{ jobId: string; total: number }>;
  getItems: () => Promise<PhotoItem[]>;
  getPreview: (
    itemId: string,
    mode: 'thumbnail' | 'preview',
  ) => Promise<{ dataUrl: string; width: number; height: number } | null>;
  analyse: (params?: {
    itemIds?: string[];
    orientations?: Orientation[];
    forceUnlocked?: boolean;
  }) => Promise<{ jobId: string; analysed: number; cancelled: boolean }>;
  updateOverride: (payload: Record<string, unknown>) => Promise<PhotoItem>;
  applyEditToSelected: (sourceItemId: string, targetItemIds: string[]) => Promise<PhotoItem[]>;
  savePreset: (preset: Preset) => Promise<Preset[]>;
  deletePreset: (presetId: string) => Promise<Preset[]>;
  duplicatePreset: (presetId: string, newName: string) => Promise<Preset[]>;
  setActivePreset: (presetId: string) => Promise<Preset>;
  importPreset: () => Promise<Preset | null>;
  exportPreset: (presetId: string) => Promise<boolean>;
  preflightExport: (settings: ExportSettings, selectedIds?: string[]) => Promise<ExportPreflight>;
  exportBatch: (params: {
    settings: ExportSettings;
    selectedIds?: string[];
    retryFailedOnly?: boolean;
  }) => Promise<ExportResult>;
  pauseExport: () => Promise<void>;
  resumeExport: () => Promise<void>;
  revealOutput: () => Promise<void>;
  cancel: (jobId?: string) => Promise<void>;
  clearHistory: () => Promise<void>;
  checkForUpdates: () => Promise<{ state: string; version?: string; progress?: number; message: string }>;
  downloadUpdate: () => Promise<void>;
  installUpdate: () => Promise<void>;
  onUpdateStatus: (
    handler: (ev: { state: string; version?: string; progress?: number; message: string }) => void,
  ) => () => void;
  onProgress: (handler: (event: JobProgressEvent) => void) => () => void;
}

const api: StampdBridgeApi = {
  getInitialState: () => ipcRenderer.invoke('stampd:getInitialState'),
  chooseSource: () => ipcRenderer.invoke('stampd:chooseSource'),
  closeSource: () => ipcRenderer.invoke('stampd:closeSource'),
  loadDroppedSource: (p) => ipcRenderer.invoke('stampd:loadDroppedSource', p),
  chooseLogo: (existingLogoId) => ipcRenderer.invoke('stampd:chooseLogo', existingLogoId),
  getLogoFullDataUrl: (logoId, trimAlpha) =>
    ipcRenderer.invoke('stampd:getLogoFullDataUrl', logoId, trimAlpha),
  chooseDestination: () => ipcRenderer.invoke('stampd:chooseDestination'),
  chooseModelManifest: () => ipcRenderer.invoke('stampd:chooseModelManifest'),
  setExcludedDirs: (dirs) => ipcRenderer.invoke('stampd:setExcludedDirs', dirs),
  scan: (sourceId) => ipcRenderer.invoke('stampd:scan', sourceId),
  getItems: () => ipcRenderer.invoke('stampd:getItems'),
  getPreview: (itemId, mode) => ipcRenderer.invoke('stampd:getPreview', itemId, mode),
  analyse: (params) => ipcRenderer.invoke('stampd:analyse', params),
  updateOverride: (payload) => ipcRenderer.invoke('stampd:updateOverride', payload),
  applyEditToSelected: (src, targets) =>
    ipcRenderer.invoke('stampd:applyEditToSelected', src, targets),
  savePreset: (preset) => ipcRenderer.invoke('stampd:savePreset', preset),
  deletePreset: (presetId) => ipcRenderer.invoke('stampd:deletePreset', presetId),
  duplicatePreset: (presetId, newName) =>
    ipcRenderer.invoke('stampd:duplicatePreset', presetId, newName),
  setActivePreset: (presetId) => ipcRenderer.invoke('stampd:setActivePreset', presetId),
  importPreset: () => ipcRenderer.invoke('stampd:importPreset'),
  exportPreset: (presetId) => ipcRenderer.invoke('stampd:exportPreset', presetId),
  preflightExport: (settings, selectedIds) =>
    ipcRenderer.invoke('stampd:preflightExport', settings, selectedIds),
  exportBatch: (params) => ipcRenderer.invoke('stampd:exportBatch', params),
  pauseExport: () => ipcRenderer.invoke('stampd:pauseExport'),
  resumeExport: () => ipcRenderer.invoke('stampd:resumeExport'),
  revealOutput: () => ipcRenderer.invoke('stampd:revealOutput'),
  cancel: (jobId) => ipcRenderer.invoke('stampd:cancel', jobId),
  clearHistory: () => ipcRenderer.invoke('stampd:clearHistory'),
  checkForUpdates: () => ipcRenderer.invoke('stampd:checkForUpdates'),
  downloadUpdate: () => ipcRenderer.invoke('stampd:downloadUpdate'),
  installUpdate: () => ipcRenderer.invoke('stampd:installUpdate'),
  onUpdateStatus: (handler) => {
    const listener = (
      _e: Electron.IpcRendererEvent,
      payload: { state: string; version?: string; progress?: number; message: string },
    ) => handler(payload);
    ipcRenderer.on('stampd:updateStatus', listener);
    return () => ipcRenderer.removeListener('stampd:updateStatus', listener);
  },
  onProgress: (handler) => {
    const listener = (_e: Electron.IpcRendererEvent, payload: JobProgressEvent) => {
      handler(payload);
    };
    ipcRenderer.on('stampd:progress', listener);
    return () => ipcRenderer.removeListener('stampd:progress', listener);
  },
};

contextBridge.exposeInMainWorld('stampd', api);
