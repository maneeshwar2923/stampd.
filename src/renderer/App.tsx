import React, { useEffect, useMemo, useState } from 'react';
import { FolderOpen, HelpCircle, LayoutGrid, Square } from 'lucide-react';
import { useAppStore, type ReviewFilter } from './store/useAppStore';
import { TopBar } from './components/TopBar';
import { FolderTree } from './components/FolderTree';
import { PreviewCanvas } from './components/PreviewCanvas';
import { GridView } from './components/GridView';
import { Inspector } from './components/Inspector';
import { Filmstrip } from './components/Filmstrip';
import { ExportModal } from './components/ExportModal';
import { PresetModal } from './components/PresetModal';
import { PlacementSetupModal } from './components/PlacementSetupModal';
import { ImportOptionsModal } from './components/ImportOptionsModal';
import { GuidedTour, TOUR_STORAGE_KEY } from './components/GuidedTour';
import type { Orientation, ScanOptions } from '../shared/types';

export const App: React.FC = () => {
  const [draggingFolder, setDraggingFolder] = useState(false);

  const hydrate = useAppStore((s) => s.hydrate);
  const handleProgress = useAppStore((s) => s.handleProgress);
  const source = useAppStore((s) => s.source);
  const items = useAppStore((s) => s.items);
  const activeItemId = useAppStore((s) => s.activeItemId);
  const setActiveItemId = useAppStore((s) => s.setActiveItemId);
  const selectedItemIds = useAppStore((s) => s.selectedItemIds);
  const activeFolder = useAppStore((s) => s.activeFolder);
  const queueMode = useAppStore((s) => s.queueMode);
  const activeProperty = useAppStore((s) => s.activeProperty);
  const setActiveProperty = useAppStore((s) => s.setActiveProperty);
  const propertyNames = useAppStore((s) => s.propertyNames);
  const excludedProperties = useAppStore((s) => s.excludedProperties);
  const showImportOptions = useAppStore((s) => s.showImportOptions);
  const setShowImportOptions = useAppStore((s) => s.setShowImportOptions);
  const pendingStructure = useAppStore((s) => s.pendingStructure);
  const setPendingStructure = useAppStore((s) => s.setPendingStructure);
  const setQueueState = useAppStore((s) => s.setQueueState);
  const setScanOptions = useAppStore((s) => s.setScanOptions);
  const exportSettings = useAppStore((s) => s.exportSettings);
  const destination = useAppStore((s) => s.destination);
  const filter = useAppStore((s) => s.filter);
  const setFilter = useAppStore((s) => s.setFilter);
  const orientationFilter = useAppStore((s) => s.orientationFilter);
  const setOrientationFilter = useAppStore((s) => s.setOrientationFilter);
  const viewMode = useAppStore((s) => s.viewMode);
  const setViewMode = useAppStore((s) => s.setViewMode);
  const setSourceAndDest = useAppStore((s) => s.setSourceAndDest);
  const closeSource = useAppStore((s) => s.closeSource);
  const setLogoInfo = useAppStore((s) => s.setLogoInfo);
  const logos = useAppStore((s) => s.logos);
  const phase = useAppStore((s) => s.phase);
  const lastExportResult = useAppStore((s) => s.lastExportResult);
  const setShowExportModal = useAppStore((s) => s.setShowExportModal);
  const showPlacementSetup = useAppStore((s) => s.showPlacementSetup);
  const setShowPlacementSetup = useAppStore((s) => s.setShowPlacementSetup);
  const showTutorial = useAppStore((s) => s.showTutorial);
  const setShowTutorial = useAppStore((s) => s.setShowTutorial);
  const presets = useAppStore((s) => s.presets);
  const activePresetId = useAppStore((s) => s.activePresetId);
  const setPresets = useAppStore((s) => s.setPresets);
  const showExportModal = useAppStore((s) => s.showExportModal);
  const showPresetModal = useAppStore((s) => s.showPresetModal);
  const setTreeCollapsed = useAppStore((s) => s.setTreeCollapsed);
  const upsertItem = useAppStore((s) => s.upsertItem);
  const undo = useAppStore((s) => s.undo);
  const redo = useAppStore((s) => s.redo);
  const setDrawExclusionMode = useAppStore((s) => s.setDrawExclusionMode);

  useEffect(() => {
    hydrate();
    // Auto-launch step-by-step guided tour on first launch only
    try {
      if (!localStorage.getItem(TOUR_STORAGE_KEY)) {
        setShowTutorial(true);
      }
    } catch {
      // Ignore storage access errors
    }

    const unsub = window.stampd.onProgress(handleProgress);
    const onResize = () => {
      if (window.innerWidth < 1300) setTreeCollapsed(true);
    };
    window.addEventListener('resize', onResize);
    return () => {
      unsub();
      window.removeEventListener('resize', onResize);
    };
  }, [hydrate, handleProgress, setTreeCollapsed, setShowTutorial]);

  const folderItems = useMemo(() => {
    return items.filter((item) => {
      if (queueMode && activeProperty && item.propertyName !== activeProperty) {
        return false;
      }
      if (activeFolder && item.folderPath !== activeFolder && !item.folderPath.startsWith(`${activeFolder}/`)) {
        return false;
      }
      if (orientationFilter !== 'all' && item.orientation !== orientationFilter) {
        return false;
      }
      return true;
    });
  }, [items, queueMode, activeProperty, activeFolder, orientationFilter]);

  const statusCounts = useMemo(() => {
    const c = {
      all: folderItems.length,
      pending: 0,
      ready: 0,
      'needs-review': 0,
      manual: 0,
      excluded: 0,
      failed: 0,
      unsupported: 0,
    };
    for (const item of folderItems) {
      if (item.status === 'unsupported') {
        c.unsupported++;
      } else if (item.excluded) {
        c.excluded++;
      } else if (item.exportStatus === 'failed' || item.status === 'failed') {
        c.failed++;
      } else if (item.status === 'needs-review') {
        c['needs-review']++;
      } else if (item.status === 'manual') {
        c.manual++;
      } else if (item.status === 'ready') {
        c.ready++;
      } else {
        c.pending++;
      }
    }
    return c;
  }, [folderItems]);

  const orientationCounts = useMemo(() => {
    const c = { all: 0, landscape: 0, portrait: 0, square: 0 };
    for (const item of items) {
      if (activeFolder && item.folderPath !== activeFolder && !item.folderPath.startsWith(`${activeFolder}/`)) {
        continue;
      }
      c.all++;
      if (item.status !== 'unsupported') {
        c[item.orientation]++;
      }
    }
    return c;
  }, [items, activeFolder]);

  const filteredItems = useMemo(() => {
    return folderItems.filter((item) => {
      switch (filter) {
        case 'ready':
          return item.status === 'ready' && !item.excluded;
        case 'needs-review':
          return item.status === 'needs-review' && !item.excluded;
        case 'manual':
          return item.status === 'manual' && !item.excluded;
        case 'excluded':
          return item.excluded;
        case 'failed':
          return item.exportStatus === 'failed' || item.status === 'failed';
        case 'unsupported':
          return item.status === 'unsupported';
        default:
          return true;
      }
    });
  }, [folderItems, filter]);

  const activeIdx = filteredItems.findIndex((i) => i.id === activeItemId);
  // Strictly follow the active filter so switching filters always updates the preview
  const activeItem = activeIdx >= 0 ? filteredItems[activeIdx]! : (filteredItems[0] ?? null);

  // Keep activeItemId synced when filters narrow out the previously selected photo
  useEffect(() => {
    if (filteredItems.length === 0) {
      if (activeItemId !== null) setActiveItemId(null);
    } else if (activeIdx < 0) {
      setActiveItemId(filteredItems[0]!.id);
    }
  }, [filteredItems, activeIdx, activeItemId, setActiveItemId]);

  const handlePrev = () => {
    if (activeIdx > 0) setActiveItemId(filteredItems[activeIdx - 1]!.id);
  };
  const handleNext = () => {
    if (activeIdx >= 0 && activeIdx < filteredItems.length - 1) {
      setActiveItemId(filteredItems[activeIdx + 1]!.id);
    } else if (activeIdx < 0 && filteredItems.length > 0) {
      setActiveItemId(filteredItems[0]!.id);
    }
  };

  // Global keyboard shortcuts (never intercept typing inside form fields or modals!)
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      const tag = target?.tagName?.toLowerCase();
      if (tag === 'input' || tag === 'textarea' || tag === 'select' || target?.isContentEditable) {
        return;
      }
      if (showExportModal || showPresetModal || showPlacementSetup || showTutorial || showImportOptions) {
        return;
      }

      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z') {
        e.preventDefault();
        if (e.shiftKey) redo();
        else undo();
      } else if (e.key === 'Escape') {
        setDrawExclusionMode(false);
      } else if (e.key === 'Enter' && activeItem) {
        e.preventDefault();
        window.stampd.updateOverride({ itemId: activeItem.id, manualApproved: true }).then((u) => {
          upsertItem(u);
          handleNext();
        });
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  });

  const beginRegisteredSource = async (res: {
    id: string;
    name: string;
    suggestedDestinationId: string;
    suggestedDestinationName: string;
  }) => {
    setSourceAndDest(
      { id: res.id, name: res.name },
      { id: res.suggestedDestinationId, name: res.suggestedDestinationName },
    );
    const structure = await window.stampd.inspectSourceStructure(res.id);
    if (structure.isLikelyQueue) {
      setPendingStructure(structure);
      setShowImportOptions(true);
    } else {
      setQueueState(false, []);
      await window.stampd.scan(res.id);
    }
  };

  const handleConfirmImportOptions = async (options: ScanOptions) => {
    if (!source || !pendingStructure) return;
    setShowImportOptions(false);
    setScanOptions(options);
    setQueueState(options.queueMode, options.queueMode ? pendingStructure.topLevelSubfolders : []);
    await window.stampd.scan(source.id, options);
  };

  const handleExportAndNextProperty = async () => {
    if (!queueMode || !activeProperty) return;
    await window.stampd.enqueuePropertyExport({
      propertyName: activeProperty,
      settings: exportSettings,
    });
    // Jump right to the next unexported, non-excluded property
    const ordered = propertyNames.filter((p) => !excludedProperties.includes(p));
    const idx = ordered.indexOf(activeProperty);
    for (let offset = 1; offset <= ordered.length; offset++) {
      const nextProp = ordered[(idx + offset) % ordered.length];
      if (!nextProp || nextProp === activeProperty) continue;
      const propItems = items.filter((i) => i.propertyName === nextProp && i.status !== 'unsupported' && !i.excluded);
      if (propItems.some((i) => i.exportStatus !== 'exported' && i.exportStatus !== 'queued' && i.exportStatus !== 'exporting')) {
        setActiveProperty(nextProp);
        return;
      }
    }
  };

  const handleExportAllReadyProperties = async () => {
    const activeProps = propertyNames.filter((p) => !excludedProperties.includes(p));
    for (const p of activeProps) {
      await window.stampd.enqueuePropertyExport({
        propertyName: p,
        settings: exportSettings,
      });
    }
  };

  const handleOpenSource = async () => {
    const res = await window.stampd.chooseSource();
    if (!res) return;
    await beginRegisteredSource(res);
  };

  const handleCloseFolderAndOpenNext = async () => {
    await closeSource();
    await handleOpenSource();
  };

  const handleDrop = async (e: React.DragEvent) => {
    e.preventDefault();
    setDraggingFolder(false);
    const file = e.dataTransfer.files[0] as (File & { path?: string }) | undefined;
    if (!file?.path) return;
    try {
      const res = await window.stampd.loadDroppedSource(file.path);
      if (!res) return;
      await beginRegisteredSource(res);
    } catch {
      // Ignore dropped non-directory files gracefully
    }
  };

  const handleChooseLogo = async (overrideOrientation?: Orientation) => {
    const info = await window.stampd.chooseLogo();
    if (!info) return;
    setLogoInfo(info);

    const activePreset = presets.find((p) => p.id === activePresetId);
    if (!activePreset) return;

    if (overrideOrientation) {
      const nextPreset = {
        ...activePreset,
        orientations: {
          ...activePreset.orientations,
          [overrideOrientation]: {
            ...activePreset.orientations[overrideOrientation],
            logoOverrideId: info.id,
          },
        },
      };
      const nextList = await window.stampd.savePreset(nextPreset);
      setPresets(nextList, nextPreset.id);
    } else {
      const nextPreset = {
        ...activePreset,
        sharedLogoAsset: {
          id: info.id,
          fileName: info.fileName,
          digest: info.digest,
          hintName: info.fileName,
          originalWidth: info.originalWidth,
          originalHeight: info.originalHeight,
          trimBox: info.trimBox,
        },
      };
      const nextList = await window.stampd.savePreset(nextPreset);
      setPresets(nextList, nextPreset.id);
    }
  };

  const handleAnalyse = async (ori?: Orientation) => {
    await window.stampd.analyse(ori ? { orientations: [ori] } : undefined);
  };

  const handleApplyToSelected = async () => {
    if (!activeItem || selectedItemIds.length < 2) return;
    const confirmed = window.confirm(
      `Apply placement from "${activeItem.fileName}" to ${selectedItemIds.length - 1} other selected photo(s) using normalized coordinates?`,
    );
    if (!confirmed) return;
    const updated = await window.stampd.applyEditToSelected(activeItem.id, selectedItemIds);
    for (const u of updated) upsertItem(u);
  };

  const hasLogo = Object.keys(logos).length > 0;
  const supportedCount = items.filter((i) => i.status !== 'unsupported').length;
  const analysedCount = items.filter((i) => i.plan !== null).length;
  const reviewCount = items.filter((i) => i.status === 'needs-review' && !i.excluded).length;
  const isBusy = phase === 'scanning' || phase === 'analysing' || phase === 'exporting';
  const exportedCount = lastExportResult?.exported ?? 0;

  return (
    <div className="app-shell">
      <TopBar
        onOpenSource={handleOpenSource}
        onChooseLogo={() => handleChooseLogo()}
        onAnalyse={() => handleAnalyse()}
        onCancel={() => window.stampd.cancel()}
      />

      <div className="workspace-body">
        <FolderTree onExportAllReady={handleExportAllReadyProperties} />

        <main className="stage-pane">
          {supportedCount > 0 && !isBusy && !hasLogo && (
            <div className="next-step-bar" role="status">
              <span>
                {supportedCount} photo{supportedCount === 1 ? '' : 's'} imported. Choose a watermark logo to preview placement and analyse.
              </span>
              <div style={{ display: 'flex', gap: 6 }}>
                <button type="button" className="btn btn-sm" onClick={() => setShowPlacementSetup(true)}>
                  Quick setup
                </button>
                <button type="button" className="btn btn-sm btn-primary" onClick={() => handleChooseLogo()}>
                  Choose logo
                </button>
              </div>
            </div>
          )}

          {supportedCount > 0 && !isBusy && hasLogo && analysedCount === 0 && (
            <div className="next-step-bar" role="status">
              <span>
                {supportedCount} photo{supportedCount === 1 ? '' : 's'} imported. Adjust Landscape &amp; Portrait placement, then analyse.
              </span>
              <div style={{ display: 'flex', gap: 6 }}>
                <button type="button" className="btn btn-sm" onClick={() => setShowPlacementSetup(true)}>
                  Quick setup
                </button>
                <button type="button" className="btn btn-sm btn-primary" onClick={() => handleAnalyse()}>
                  Analyse {supportedCount} photo{supportedCount === 1 ? '' : 's'}
                </button>
              </div>
            </div>
          )}

          {queueMode && activeProperty && !isBusy && hasLogo && statusCounts.ready + statusCounts.manual > 0 && statusCounts['needs-review'] === 0 && (
            <div className="next-step-bar" role="status">
              <span>
                <strong>{activeProperty}</strong> is ready ({statusCounts.ready + statusCounts.manual} photo{statusCounts.ready + statusCounts.manual === 1 ? '' : 's'}). Export in background and jump straight to the next property.
              </span>
              <button type="button" className="btn btn-sm btn-primary" onClick={handleExportAndNextProperty}>
                Export &amp; next property
              </button>
            </div>
          )}

          {supportedCount > 0 && !isBusy && hasLogo && analysedCount > 0 && reviewCount === 0 && exportedCount === 0 && !(queueMode && activeProperty) && (
            <div className="next-step-bar" role="status">
              <span>
                All {analysedCount} photo{analysedCount === 1 ? '' : 's'} ready for export.
              </span>
              <button type="button" className="btn btn-sm btn-primary" onClick={() => setShowExportModal(true)}>
                Export copies
              </button>
            </div>
          )}

          {exportedCount > 0 && !isBusy && (
            <div className="next-step-bar" role="status">
              <span>
                Exported {exportedCount} photo{exportedCount === 1 ? '' : 's'} to <strong>{lastExportResult?.destinationName}</strong>. Ready for the next shoot?
              </span>
              <div style={{ display: 'flex', gap: 6 }}>
                <button type="button" className="btn btn-sm" onClick={() => closeSource()}>
                  Close folder
                </button>
                <button type="button" className="btn btn-sm btn-primary" onClick={handleCloseFolderAndOpenNext}>
                  Open next folder
                </button>
              </div>
            </div>
          )}

          {supportedCount > 0 && !isBusy && hasLogo && analysedCount > 0 && reviewCount > 0 && exportedCount === 0 && (
            <div className="next-step-bar review-bar" role="status">
              <span>
                <strong>{reviewCount}</strong> photo{reviewCount === 1 ? '' : 's'} flagged for review — check contrast or placement before exporting.
              </span>
              <div style={{ display: 'flex', gap: 6 }}>
                <button
                  type="button"
                  className="btn btn-sm btn-amber"
                  onClick={() => {
                    setFilter('needs-review');
                    setViewMode('single');
                  }}
                >
                  Review {reviewCount} flagged
                </button>
              </div>
            </div>
          )}

          {items.length > 0 && (
            <div className="stage-toolbar" style={{ padding: '5px 12px', gap: 8 }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: 4, overflowX: 'auto', minWidth: 0 }}>
                {(
                  [
                    { id: 'all', label: 'All', count: statusCounts.all },
                    { id: 'needs-review', label: 'Needs review', count: statusCounts['needs-review'], amber: true },
                    { id: 'ready', label: 'Ready', count: statusCounts.ready },
                    { id: 'manual', label: 'Manual', count: statusCounts.manual },
                    { id: 'excluded', label: 'Excluded', count: statusCounts.excluded },
                    { id: 'failed', label: 'Failed', count: statusCounts.failed },
                    { id: 'unsupported', label: 'Unsupported', count: statusCounts.unsupported },
                  ] as Array<{ id: ReviewFilter; label: string; count: number; amber?: boolean }>
                )
                  .filter((p) => p.id === 'all' || p.id === 'needs-review' || p.id === 'ready' || p.count > 0 || filter === p.id)
                  .map((p) => (
                    <button
                      key={p.id}
                      type="button"
                      className={`filter-pill ${filter === p.id ? 'active' : ''} ${p.amber && p.count > 0 ? 'has-warning' : ''}`}
                      onClick={() => setFilter(p.id)}
                      aria-pressed={filter === p.id}
                    >
                      <span>{p.label}</span>
                      <span className="tabular filter-pill-count">{p.count}</span>
                    </button>
                  ))}

                <select
                  className="control-select"
                  style={{ marginLeft: 4 }}
                  value={orientationFilter}
                  onChange={(e) => setOrientationFilter(e.target.value as Orientation | 'all')}
                  aria-label="Filter by orientation"
                >
                  <option value="all">All orientations ({orientationCounts.all})</option>
                  <option value="landscape">Landscape ({orientationCounts.landscape})</option>
                  <option value="portrait">Portrait ({orientationCounts.portrait})</option>
                  <option value="square">Square ({orientationCounts.square})</option>
                </select>
              </div>

              <div style={{ display: 'flex', gap: 2 }}>
                <button
                  type="button"
                  className={`btn-icon btn-ghost ${viewMode === 'single' ? 'active' : ''}`}
                  onClick={() => setViewMode('single')}
                  aria-label="Single photo review"
                  title="Single photo review"
                >
                  <Square size={14} />
                </button>
                <button
                  type="button"
                  className={`btn-icon btn-ghost ${viewMode === 'grid' ? 'active' : ''}`}
                  onClick={() => setViewMode('grid')}
                  aria-label="Grid view"
                  title="Grid view"
                >
                  <LayoutGrid size={14} />
                </button>
              </div>
            </div>
          )}

          <div className="stage-content">
            {!source && items.length === 0 ? (
              <div
                className={`empty-dropzone ${draggingFolder ? 'dragging' : ''}`}
                onDragOver={(e) => {
                  e.preventDefault();
                  setDraggingFolder(true);
                }}
                onDragLeave={() => setDraggingFolder(false)}
                onDrop={handleDrop}
              >
                <FolderOpen size={30} color="var(--text-muted)" />
                <h1 className="empty-title">Drop a shoot folder or open one</h1>
                <p className="empty-sub">
                  Offline batch watermarking for property photography. Originals remain untouched. Full-resolution exports preserve your subfolder hierarchy.
                </p>
                <div style={{ display: 'flex', gap: 10 }}>
                  <button type="button" className="btn btn-primary" onClick={handleOpenSource}>
                    <FolderOpen size={14} />
                    <span>Open folder</span>
                  </button>
                  <button type="button" className="btn" onClick={() => handleChooseLogo()}>
                    Choose logo
                  </button>
                  <button type="button" className="btn btn-ghost" onClick={() => setShowTutorial(true)}>
                    <HelpCircle size={14} />
                    <span>Take tour</span>
                  </button>
                </div>
              </div>
            ) : filteredItems.length === 0 ? (
              <div className="empty-dropzone">
                <p style={{ margin: 0, fontSize: 15, fontWeight: 500, color: 'var(--text-primary)' }}>
                  No photographs match this filter
                </p>
                <p className="empty-sub">
                  {filter === 'needs-review'
                    ? 'Nothing currently needs review in this view.'
                    : 'Try switching back to All photos or another orientation.'}
                </p>
                <button
                  type="button"
                  className="btn btn-sm"
                  onClick={() => {
                    setFilter('all');
                    setOrientationFilter('all');
                  }}
                >
                  Show all photos
                </button>
              </div>
            ) : viewMode === 'grid' ? (
              <GridView
                items={filteredItems}
                onOpenSingle={(id) => {
                  setActiveItemId(id);
                  setViewMode('single');
                }}
              />
            ) : (
              <PreviewCanvas
                item={activeItem}
                onPrev={handlePrev}
                onNext={handleNext}
                hasPrev={activeIdx > 0}
                hasNext={activeIdx >= 0 && activeIdx < filteredItems.length - 1}
              />
            )}
          </div>
        </main>

        <Inspector
          activeItem={activeItem}
          onChooseLogo={handleChooseLogo}
          onAnalyseOrientation={(ori) => handleAnalyse(ori)}
          onApplyToSelected={handleApplyToSelected}
        />
      </div>

      <Filmstrip items={filteredItems} />

      {showImportOptions && source && pendingStructure && (
        <ImportOptionsModal
          sourceName={source.name}
          destinationName={destination?.name ?? `${source.name} — stampd`}
          structure={pendingStructure}
          onConfirm={handleConfirmImportOptions}
          onCancel={() => {
            setShowImportOptions(false);
            closeSource();
          }}
        />
      )}
      {showPlacementSetup && (
        <PlacementSetupModal
          onChooseLogo={() => handleChooseLogo()}
          onApplyAndAnalyse={() => handleAnalyse()}
        />
      )}
      {showExportModal && (
        <ExportModal
          onCloseFolderAndOpenNext={handleCloseFolderAndOpenNext}
          onCloseFolder={() => closeSource()}
        />
      )}
      {showPresetModal && <PresetModal />}
      {showTutorial && <GuidedTour onClose={() => setShowTutorial(false)} />}
    </div>
  );
};
