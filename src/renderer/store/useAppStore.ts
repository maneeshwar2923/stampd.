import { create } from 'zustand';
import { DEFAULT_EXPORT_SETTINGS } from '../../shared/defaults';
import type {
  AppPhase,
  ExportResult,
  ExportSettings,
  JobProgressEvent,
  LogoAssetInfo,
  Orientation,
  OrientationSettings,
  PhotoItem,
  Preset,
  Rect,
  ScanOptions,
  SourceStructureSummary,
} from '../../shared/types';

export type ReviewFilter =
  | 'all'
  | 'ready'
  | 'needs-review'
  | 'manual'
  | 'excluded'
  | 'failed'
  | 'unsupported';

export type ViewMode = 'single' | 'grid';

interface UndoEntry {
  itemId: string;
  rect: Rect;
  opacity: number;
  locked: boolean;
}

interface AppState {
  brandName: string;
  phase: AppPhase;
  statusMessage: string;
  progressCurrent: number;
  progressTotal: number;
  activeJobId: string | null;

  source: { id: string; name: string } | null;
  destination: { id: string; name: string } | null;

  presets: Preset[];
  activePresetId: string;
  logos: Record<string, LogoAssetInfo>;
  modelStatus: { available: boolean; name?: string; message: string };

  items: PhotoItem[];
  activeItemId: string | null;
  selectedItemIds: string[];
  activeFolder: string; // '' = all folders
  activeOrientationTab: Orientation;
  filter: ReviewFilter;
  orientationFilter: Orientation | 'all';
  viewMode: ViewMode;
  treeCollapsed: boolean;
  showMaskOverlay: boolean;
  drawExclusionMode: boolean;

  exportSettings: ExportSettings;
  lastExportResult: ExportResult | null;
  showExportModal: boolean;
  showPresetModal: boolean;
  showPlacementSetup: boolean;
  showTutorial: boolean;
  showImportOptions: boolean;
  queueMode: boolean;
  propertyNames: string[];
  activeProperty: string; // '' = all properties
  excludedProperties: string[];
  pendingStructure: SourceStructureSummary | null;
  scanOptions: ScanOptions;

  undoStack: UndoEntry[];
  redoStack: UndoEntry[];

  // Actions
  hydrate: () => Promise<void>;
  handleProgress: (ev: JobProgressEvent) => void;
  setActiveOrientationTab: (ori: Orientation) => void;
  setActiveItemId: (id: string | null) => void;
  toggleSelectItem: (id: string, multi?: boolean) => void;
  setActiveFolder: (folder: string) => void;
  setFilter: (f: ReviewFilter) => void;
  setOrientationFilter: (o: Orientation | 'all') => void;
  setViewMode: (m: ViewMode) => void;
  setTreeCollapsed: (c: boolean) => void;
  setShowMaskOverlay: (v: boolean) => void;
  setDrawExclusionMode: (v: boolean) => void;
  setShowExportModal: (v: boolean) => void;
  setShowPresetModal: (v: boolean) => void;
  setShowPlacementSetup: (v: boolean) => void;
  setShowTutorial: (v: boolean) => void;
  setShowImportOptions: (v: boolean) => void;
  setPendingStructure: (s: SourceStructureSummary | null) => void;
  setScanOptions: (o: ScanOptions) => void;
  setActiveProperty: (p: string) => void;
  togglePropertyExcluded: (p: string) => void;
  setQueueState: (queueMode: boolean, propertyNames: string[]) => void;
  updateExportSettings: (patch: Partial<ExportSettings>) => void;
  setLogoInfo: (logo: LogoAssetInfo) => void;
  upsertItem: (item: PhotoItem) => void;
  setItems: (items: PhotoItem[]) => void;
  setSourceAndDest: (
    source: { id: string; name: string },
    destination: { id: string; name: string },
  ) => void;
  closeSource: () => Promise<void>;
  setDestination: (destination: { id: string; name: string }) => void;
  setPresets: (presets: Preset[], activeId?: string) => void;
  setModelStatus: (s: { available: boolean; name?: string; message: string }) => void;
  updateActiveOrientationSettings: (patch: Partial<OrientationSettings>) => Promise<void>;
  pushUndo: (entry: UndoEntry) => void;
  undo: () => Promise<void>;
  redo: () => Promise<void>;
}

export const useAppStore = create<AppState>((set, get) => ({
  brandName: 'stampd.',
  phase: 'empty',
  statusMessage: 'Choose a photograph folder to begin',
  progressCurrent: 0,
  progressTotal: 0,
  activeJobId: null,

  source: null,
  destination: null,

  presets: [],
  activePresetId: 'preset-default',
  logos: {},
  modelStatus: { available: false, message: 'Texture and contrast only' },

  items: [],
  activeItemId: null,
  selectedItemIds: [],
  activeFolder: '',
  activeOrientationTab: 'landscape',
  filter: 'all',
  orientationFilter: 'all',
  viewMode: 'single',
  treeCollapsed: typeof window !== 'undefined' ? window.innerWidth < 1300 : false,
  showMaskOverlay: false,
  drawExclusionMode: false,

  exportSettings: { ...DEFAULT_EXPORT_SETTINGS },
  lastExportResult: null,
  showExportModal: false,
  showPresetModal: false,
  showPlacementSetup: false,
  showTutorial: false,
  showImportOptions: false,
  queueMode: false,
  propertyNames: [],
  activeProperty: '',
  excludedProperties: [],
  pendingStructure: null,
  scanOptions: {
    queueMode: false,
    includeFolderNames: [],
    excludeFolderNames: ['raw'],
    stripSubfolderSegment: null,
  },

  undoStack: [],
  redoStack: [],

  hydrate: async () => {
    const state = await window.stampd.getInitialState();
    set({
      brandName: state.brand.displayName,
      presets: state.presets,
      activePresetId: state.activePresetId,
      modelStatus: state.modelStatus,
      source: state.source?.id ? { id: state.source.id, name: state.source.name } : null,
      destination: state.destination?.id
        ? { id: state.destination.id, name: state.destination.name }
        : null,
    });
  },

  handleProgress: (ev) => {
    set((prev) => {
      const next: Partial<AppState> = {
        activeJobId: ev.phase === 'completed' || ev.phase === 'cancelled' || ev.phase === 'error' ? null : ev.jobId,
        progressCurrent: ev.current,
        progressTotal: ev.total,
        statusMessage: ev.message,
      };

      if (ev.jobId === 'bg-export') {
        // Background property exports never lock the UI so the user can keep reviewing the next property
        if (ev.phase === 'completed') {
          next.activeJobId = null;
        }
      } else if (ev.phase === 'started' || ev.phase === 'progress') {
        next.phase = ev.kind === 'scan' ? 'scanning' : ev.kind === 'analyse' ? 'analysing' : 'exporting';
      } else if (ev.phase === 'cancelled') {
        next.phase = 'cancelled';
      } else if (ev.phase === 'error') {
        next.phase = 'error';
      } else if (ev.phase === 'completed') {
        if (ev.kind === 'export') {
          next.phase = 'completed';
          if (ev.result) next.lastExportResult = ev.result;
        } else {
          const hasReview = prev.items.some((i) => i.status === 'needs-review');
          next.phase = prev.items.length === 0 ? 'empty' : hasReview ? 'review' : 'ready';
          // Auto-open the big interactive Landscape / Portrait placement setup right after scanning a folder!
          if (ev.kind === 'scan' && prev.items.some((i) => i.status !== 'unsupported')) {
            next.showPlacementSetup = true;
          }
        }
      }

      if (ev.item) {
        const idx = prev.items.findIndex((i) => i.id === ev.item!.id);
        if (idx >= 0) {
          const copy = [...prev.items];
          copy[idx] = { ...copy[idx]!, ...ev.item } as PhotoItem;
          next.items = copy;
        } else if ('relativePath' in ev.item) {
          const newItem = ev.item as PhotoItem;
          next.items = [...prev.items, newItem];
          if (newItem.propertyName) {
            next.queueMode = true;
            if (!prev.propertyNames.includes(newItem.propertyName)) {
              next.propertyNames = [...prev.propertyNames, newItem.propertyName].sort((a, b) =>
                a.localeCompare(b),
              );
            }
          }
          if (!prev.activeItemId && newItem.status !== 'unsupported') {
            next.activeItemId = newItem.id;
            next.activeOrientationTab = newItem.orientation;
          }
        }
      }

      return next;
    });
  },

  setActiveOrientationTab: (ori) => {
    set((prev) => {
      // Switch preview to a matching photo if available (keep last state of each tab)
      const current = prev.items.find((i) => i.id === prev.activeItemId);
      if (current && current.orientation === ori) {
        return { activeOrientationTab: ori };
      }
      const match = prev.items.find((i) => i.orientation === ori && i.status !== 'unsupported');
      return {
        activeOrientationTab: ori,
        activeItemId: match ? match.id : prev.activeItemId,
      };
    });
  },

  setActiveItemId: (id) => {
    set((prev) => {
      const found = prev.items.find((i) => i.id === id);
      return {
        activeItemId: id,
        activeOrientationTab: found ? found.orientation : prev.activeOrientationTab,
      };
    });
  },

  toggleSelectItem: (id, multi = false) => {
    set((prev) => {
      if (!multi) {
        return { selectedItemIds: [id], activeItemId: id };
      }
      const exists = prev.selectedItemIds.includes(id);
      return {
        selectedItemIds: exists
          ? prev.selectedItemIds.filter((x) => x !== id)
          : [...prev.selectedItemIds, id],
        activeItemId: id,
      };
    });
  },

  setActiveFolder: (activeFolder) => set({ activeFolder }),
  setFilter: (filter) => set({ filter }),
  setOrientationFilter: (orientationFilter) => set({ orientationFilter }),
  setViewMode: (viewMode) => set({ viewMode }),
  setTreeCollapsed: (treeCollapsed) => set({ treeCollapsed }),
  setShowMaskOverlay: (showMaskOverlay) => set({ showMaskOverlay }),
  setDrawExclusionMode: (drawExclusionMode) => set({ drawExclusionMode }),
  setShowExportModal: (showExportModal) => set({ showExportModal }),
  setShowPresetModal: (showPresetModal) => set({ showPresetModal }),
  setShowPlacementSetup: (showPlacementSetup) => set({ showPlacementSetup }),
  setShowTutorial: (showTutorial) => set({ showTutorial }),
  setShowImportOptions: (showImportOptions) => set({ showImportOptions }),
  setPendingStructure: (pendingStructure) => set({ pendingStructure }),
  setScanOptions: (scanOptions) => set({ scanOptions }),
  setActiveProperty: (activeProperty) => set({ activeProperty, activeFolder: '' }),
  togglePropertyExcluded: (prop) =>
    set((prev) => ({
      excludedProperties: prev.excludedProperties.includes(prop)
        ? prev.excludedProperties.filter((p) => p !== prop)
        : [...prev.excludedProperties, prop],
    })),
  setQueueState: (queueMode, propertyNames) => set({ queueMode, propertyNames, activeProperty: '' }),
  updateExportSettings: (patch) =>
    set((prev) => ({ exportSettings: { ...prev.exportSettings, ...patch } })),

  setLogoInfo: (logo) =>
    set((prev) => ({ logos: { ...prev.logos, [logo.id]: logo } })),

  upsertItem: (item) =>
    set((prev) => {
      const idx = prev.items.findIndex((i) => i.id === item.id);
      if (idx < 0) return { items: [...prev.items, item] };
      const copy = [...prev.items];
      copy[idx] = item;
      return { items: copy };
    }),

  setItems: (items) => set({ items }),
  setSourceAndDest: (source, destination) =>
    set({
      source,
      destination,
      items: [],
      activeItemId: null,
      selectedItemIds: [],
      activeFolder: '',
      lastExportResult: null,
      showExportModal: false,
      undoStack: [],
      redoStack: [],
    }),
  closeSource: async () => {
    await window.stampd.closeSource();
    set({
      source: null,
      destination: null,
      items: [],
      activeItemId: null,
      selectedItemIds: [],
      activeFolder: '',
      phase: 'empty',
      statusMessage: 'Choose a photograph folder to begin',
      progressCurrent: 0,
      progressTotal: 0,
      activeJobId: null,
      lastExportResult: null,
      showExportModal: false,
      showPlacementSetup: false,
      showImportOptions: false,
      queueMode: false,
      propertyNames: [],
      activeProperty: '',
      excludedProperties: [],
      pendingStructure: null,
      undoStack: [],
      redoStack: [],
    });
  },
  setDestination: (destination) => set({ destination }),
  setPresets: (presets, activeId) =>
    set((prev) => ({ presets, activePresetId: activeId ?? prev.activePresetId })),
  setModelStatus: (modelStatus) => set({ modelStatus }),

  updateActiveOrientationSettings: async (patch) => {
    const state = get();
    const active = state.presets.find((p) => p.id === state.activePresetId);
    if (!active) return;

    const ori = state.activeOrientationTab;
    const updated: Preset = {
      ...active,
      orientations: {
        ...active.orientations,
        [ori]: {
          ...active.orientations[ori],
          ...patch,
        },
      },
    };
    const nextPresets = await window.stampd.savePreset(updated);
    set({ presets: nextPresets, activePresetId: updated.id });
  },

  pushUndo: (entry) =>
    set((prev) => ({
      undoStack: [...prev.undoStack.slice(-49), entry],
      redoStack: [],
    })),

  undo: async () => {
    const state = get();
    const last = state.undoStack[state.undoStack.length - 1];
    if (!last) return;
    const curItem = state.items.find((i) => i.id === last.itemId);
    if (!curItem?.plan) return;

    const redoEntry: UndoEntry = {
      itemId: last.itemId,
      rect: curItem.plan.rect,
      opacity: curItem.plan.opacity,
      locked: curItem.plan.locked,
    };

    const updated = await window.stampd.updateOverride({
      itemId: last.itemId,
      rect: last.rect,
      opacity: last.opacity,
      locked: last.locked,
    });

    set((prev) => ({
      undoStack: prev.undoStack.slice(0, -1),
      redoStack: [...prev.redoStack, redoEntry],
      items: prev.items.map((i) => (i.id === updated.id ? updated : i)),
    }));
  },

  redo: async () => {
    const state = get();
    const last = state.redoStack[state.redoStack.length - 1];
    if (!last) return;
    const curItem = state.items.find((i) => i.id === last.itemId);
    if (!curItem?.plan) return;

    const undoEntry: UndoEntry = {
      itemId: last.itemId,
      rect: curItem.plan.rect,
      opacity: curItem.plan.opacity,
      locked: curItem.plan.locked,
    };

    const updated = await window.stampd.updateOverride({
      itemId: last.itemId,
      rect: last.rect,
      opacity: last.opacity,
      locked: last.locked,
    });

    set((prev) => ({
      redoStack: prev.redoStack.slice(0, -1),
      undoStack: [...prev.undoStack, undoEntry],
      items: prev.items.map((i) => (i.id === updated.id ? updated : i)),
    }));
  },
}));
