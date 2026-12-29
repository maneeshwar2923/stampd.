import React, { useMemo, useState } from 'react';
import { X, Layers, FolderOpen, ArrowRight, Check } from 'lucide-react';
import type { ScanOptions, SourceStructureSummary } from '../../shared/types';

interface ImportOptionsModalProps {
  sourceName: string;
  destinationName: string;
  structure: SourceStructureSummary;
  onConfirm: (options: ScanOptions) => void;
  onCancel: () => void;
}

const PREF_KEY = 'stampd_import_prefs_v1';

/**
 * Clean, calm modal shown when opening a parent folder containing multiple properties.
 * Automatically detects repeated inner subfolders (e.g. "edited", "raw") without hardcoding client names.
 */
export const ImportOptionsModal: React.FC<ImportOptionsModalProps> = ({
  sourceName,
  destinationName,
  structure,
  onConfirm,
  onCancel,
}) => {
  const saved = useMemo(() => {
    try {
      const raw = localStorage.getItem(PREF_KEY);
      return raw ? (JSON.parse(raw) as Partial<ScanOptions>) : null;
    } catch {
      return null;
    }
  }, []);

  const hasEdited = structure.commonSubfolders.some(
    (s) => s.name.toLowerCase() === 'edited',
  );
  const hasRaw = structure.commonSubfolders.some(
    (s) => s.name.toLowerCase() === 'raw',
  );

  const [queueMode, setQueueMode] = useState<boolean>(saved?.queueMode ?? true);
  const [includeFolders, setIncludeFolders] = useState<string[]>(() => {
    if (hasEdited) return ['edited'];
    return [];
  });
  const [excludeFolders, setExcludeFolders] = useState<string[]>(() => {
    if (hasRaw) return ['raw'];
    return [];
  });
  const [stripWrapper, setStripWrapper] = useState<boolean>(
    hasEdited ? (saved?.stripSubfolderSegment !== null) : false,
  );

  const sampleProp = structure.topLevelSubfolders[0] ?? 'Property';
  const activeInclude = includeFolders.length === 1 ? includeFolders[0]! : null;

  const sampleOutputPath = useMemo(() => {
    if (!queueMode) return `${destinationName}/…/01.jpg`;
    if (activeInclude && !stripWrapper) {
      return `${destinationName}/${sampleProp}/${activeInclude}/01.jpg`;
    }
    return `${destinationName}/${sampleProp}/01.jpg`;
  }, [queueMode, activeInclude, stripWrapper, destinationName, sampleProp]);

  const toggleInclude = (name: string) => {
    const lower = name.toLowerCase();
    setIncludeFolders((prev) => {
      const exists = prev.some((p) => p.toLowerCase() === lower);
      const next = exists ? prev.filter((p) => p.toLowerCase() !== lower) : [...prev, name];
      // Ensure folder isn't simultaneously excluded
      if (!exists) {
        setExcludeFolders((ex) => ex.filter((e) => e.toLowerCase() !== lower));
      }
      return next;
    });
  };

  const toggleExclude = (name: string) => {
    const lower = name.toLowerCase();
    setExcludeFolders((prev) => {
      const exists = prev.some((p) => p.toLowerCase() === lower);
      const next = exists ? prev.filter((p) => p.toLowerCase() !== lower) : [...prev, name];
      if (!exists) {
        setIncludeFolders((inc) => inc.filter((i) => i.toLowerCase() !== lower));
      }
      return next;
    });
  };

  const handleStart = () => {
    const opts: ScanOptions = {
      queueMode,
      includeFolderNames: includeFolders,
      excludeFolderNames: excludeFolders,
      stripSubfolderSegment: queueMode && stripWrapper && activeInclude ? activeInclude : null,
    };
    try {
      localStorage.setItem(PREF_KEY, JSON.stringify(opts));
    } catch {
      // Ignore storage errors
    }
    onConfirm(opts);
  };

  return (
    <div
      className="modal-backdrop"
      role="dialog"
      aria-modal="true"
      aria-label="Import folder options"
    >
      <div className="modal-card" style={{ maxWidth: 620 }}>
        <div className="modal-header">
          <span>Import “{sourceName}”</span>
          <button
            type="button"
            className="btn-icon btn-ghost"
            aria-label="Cancel import"
            onClick={onCancel}
          >
            <X size={16} />
          </button>
        </div>

        <div className="modal-body" style={{ gap: 16 }}>
          <div style={{ fontSize: 12.5, color: 'var(--text-secondary)', lineHeight: 1.5 }}>
            Detected <strong style={{ color: 'var(--text-primary)' }}>{structure.topLevelSubfolders.length} folders</strong> inside{' '}
            <strong style={{ color: 'var(--text-primary)' }}>{sourceName}</strong>. Choose how you want to organize and scan this batch.
          </div>

          {/* Mode selector */}
          <div className="import-mode-grid">
            <button
              type="button"
              className={`import-mode-card ${queueMode ? 'active' : ''}`}
              onClick={() => setQueueMode(true)}
            >
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', width: '100%' }}>
                <span style={{ display: 'flex', alignItems: 'center', gap: 7, fontWeight: 600, fontSize: 13 }}>
                  <Layers size={15} color={queueMode ? 'var(--lukit-blue)' : 'var(--text-secondary)'} />
                  Property Queue
                </span>
                <span className="badge badge-sage">Recommended</span>
              </div>
              <span style={{ fontSize: 11.5, color: 'var(--text-secondary)', textAlign: 'left' }}>
                Treat each of the {structure.topLevelSubfolders.length} subfolders as its own property. Review one while the previous exports in the background.
              </span>
            </button>

            <button
              type="button"
              className={`import-mode-card ${!queueMode ? 'active' : ''}`}
              onClick={() => setQueueMode(false)}
            >
              <div style={{ display: 'flex', alignItems: 'center', gap: 7, fontWeight: 600, fontSize: 13 }}>
                <FolderOpen size={15} color={!queueMode ? 'var(--lukit-blue)' : 'var(--text-secondary)'} />
                Single Shoot
              </div>
              <span style={{ fontSize: 11.5, color: 'var(--text-secondary)', textAlign: 'left' }}>
                Scan everything together as one combined folder tree with room subfolders.
              </span>
            </button>
          </div>

          {/* Repeated subfolder filters */}
          {structure.commonSubfolders.length > 0 && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
              <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                <span className="section-label">Include only subfolders (optional)</span>
                <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
                  <button
                    type="button"
                    className={`filter-pill ${includeFolders.length === 0 ? 'active' : ''}`}
                    onClick={() => setIncludeFolders([])}
                  >
                    All subfolders
                  </button>
                  {structure.commonSubfolders.slice(0, 8).map((sub) => {
                    const selected = includeFolders.some(
                      (f) => f.toLowerCase() === sub.name.toLowerCase(),
                    );
                    return (
                      <button
                        key={`inc-${sub.name}`}
                        type="button"
                        className={`filter-pill ${selected ? 'active' : ''}`}
                        onClick={() => toggleInclude(sub.name)}
                      >
                        {selected && <Check size={11} />}
                        <span>{sub.name}</span>
                        <span className="tabular filter-pill-count">
                          {sub.propertyCount}
                        </span>
                      </button>
                    );
                  })}
                </div>
              </div>

              <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                <span className="section-label">Skip subfolders</span>
                <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
                  {structure.commonSubfolders.slice(0, 8).map((sub) => {
                    const excluded = excludeFolders.some(
                      (f) => f.toLowerCase() === sub.name.toLowerCase(),
                    );
                    return (
                      <button
                        key={`exc-${sub.name}`}
                        type="button"
                        className={`filter-pill ${excluded ? 'has-warning' : ''}`}
                        style={
                          excluded
                            ? { borderColor: 'var(--lukit-orange)', color: 'var(--lukit-orange)' }
                            : undefined
                        }
                        onClick={() => toggleExclude(sub.name)}
                      >
                        <span>Skip {sub.name}</span>
                        <span className="tabular filter-pill-count">
                          {sub.propertyCount}
                        </span>
                      </button>
                    );
                  })}
                </div>
              </div>
            </div>
          )}

          {/* Output path preview */}
          <div className="output-preview-box">
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
              <span className="section-label">Output layout</span>
              {queueMode && activeInclude && (
                <label style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 11.5, color: 'var(--text-secondary)', cursor: 'pointer' }}>
                  <input
                    type="checkbox"
                    checked={stripWrapper}
                    onChange={(e) => setStripWrapper(e.target.checked)}
                  />
                  <span>Clean path (remove “{activeInclude}\”)</span>
                </label>
              )}
            </div>
            <div className="tabular" style={{ fontSize: 12, color: 'var(--text-primary)', marginTop: 4, wordBreak: 'break-all' }}>
              {sampleOutputPath}
            </div>
          </div>
        </div>

        <div className="modal-footer" style={{ justifyContent: 'space-between' }}>
          <span style={{ fontSize: 11.5, color: 'var(--text-muted)' }}>
            Originals and skipped folders are never modified.
          </span>
          <div style={{ display: 'flex', gap: 8 }}>
            <button type="button" className="btn btn-sm" onClick={onCancel}>
              Cancel
            </button>
            <button type="button" className="btn btn-sm btn-primary" onClick={handleStart}>
              <span>
                Scan {queueMode ? `${structure.topLevelSubfolders.length} properties` : 'folder'}
              </span>
              <ArrowRight size={13} />
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
