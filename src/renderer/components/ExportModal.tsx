import React, { useEffect, useState } from 'react';
import {
  X,
  FolderOpen,
  AlertTriangle,
  CheckCircle2,
  Pause,
  Play,
  RefreshCw,
  FolderClosed,
} from 'lucide-react';
import { useAppStore } from '../store/useAppStore';
import type { ExportFormat, ExportPreflight, MetadataPolicy } from '../../shared/types';

interface ExportModalProps {
  onCloseFolderAndOpenNext: () => void;
  onCloseFolder: () => void;
}

export const ExportModal: React.FC<ExportModalProps> = ({
  onCloseFolderAndOpenNext,
  onCloseFolder,
}) => {
  const destination = useAppStore((s) => s.destination);
  const setDestination = useAppStore((s) => s.setDestination);
  const exportSettings = useAppStore((s) => s.exportSettings);
  const updateExportSettings = useAppStore((s) => s.updateExportSettings);
  const selectedItemIds = useAppStore((s) => s.selectedItemIds);
  const setShowExportModal = useAppStore((s) => s.setShowExportModal);
  const phase = useAppStore((s) => s.phase);
  const progressCurrent = useAppStore((s) => s.progressCurrent);
  const progressTotal = useAppStore((s) => s.progressTotal);
  const lastResult = useAppStore((s) => s.lastExportResult);

  const [preflight, setPreflight] = useState<ExportPreflight | null>(null);
  const [subsetOnly, setSubsetOnly] = useState(false);
  const [paused, setPaused] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const isExporting = phase === 'exporting';
  const hasCompletedExport = Boolean(lastResult && lastResult.exported > 0 && !isExporting);

  const refreshPreflight = async () => {
    try {
      setError(null);
      const pf = await window.stampd.preflightExport(
        exportSettings,
        subsetOnly && selectedItemIds.length > 0 ? selectedItemIds : undefined,
      );
      setPreflight(pf);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to preflight export.');
    }
  };

  useEffect(() => {
    refreshPreflight();
  }, [destination?.id, exportSettings.format, exportSettings.metadataPolicy, exportSettings.collisionPolicy, subsetOnly, lastResult?.finishedAt]); // eslint-disable-line react-hooks/exhaustive-deps

  const handleChooseDest = async () => {
    const res = await window.stampd.chooseDestination();
    if (!res) return;
    if (!res.safe) {
      setError(res.reason ?? 'Destination folder overlaps source folder.');
      return;
    }
    setDestination({ id: res.id, name: res.name });
  };

  const handleStart = async (retryFailedOnly = false) => {
    setError(null);
    setPaused(false);
    try {
      await window.stampd.exportBatch({
        settings: exportSettings,
        selectedIds: subsetOnly && selectedItemIds.length > 0 ? selectedItemIds : undefined,
        retryFailedOnly,
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Export failed.');
    }
  };

  const handlePauseToggle = async () => {
    if (paused) {
      await window.stampd.resumeExport();
      setPaused(false);
    } else {
      await window.stampd.pauseExport();
      setPaused(true);
    }
  };

  const pct = progressTotal > 0 ? Math.min(100, Math.round((progressCurrent / progressTotal) * 100)) : 0;

  return (
    <div className="modal-backdrop" role="dialog" aria-modal="true" aria-label="Export photographs">
      <div className="modal-card">
        <div className="modal-header">
          <span>
            {hasCompletedExport
              ? 'Export complete'
              : 'Export full-resolution copies'}
          </span>
          <button
            type="button"
            className="btn-icon btn-ghost"
            onClick={() => setShowExportModal(false)}
            disabled={isExporting}
            aria-label="Close export dialog"
          >
            <X size={16} />
          </button>
        </div>

        <div className="modal-body">
          {error && <div className="warning-banner">{error}</div>}

          {/* Post-export confirmation & prompt for next folder */}
          {hasCompletedExport && lastResult && (
            <div
              style={{
                padding: 14,
                background: 'var(--accent-sage-dim)',
                border: '1px solid var(--accent-sage)',
                borderRadius: 'var(--radius-md)',
                display: 'flex',
                flexDirection: 'column',
                gap: 8,
              }}
            >
              <div style={{ display: 'flex', alignItems: 'center', gap: 7, fontSize: 14, fontWeight: 600 }}>
                <CheckCircle2 size={17} color="var(--accent-sage)" />
                <span>
                  Successfully exported {lastResult.exported} photo{lastResult.exported === 1 ? '' : 's'}
                </span>
              </div>
              <div className="tabular" style={{ fontSize: 12, color: 'var(--text-secondary)' }}>
                Saved to <strong>{lastResult.destinationName}</strong> · {lastResult.skipped} skipped · {lastResult.failed} failed ({lastResult.elapsedMs} ms)
              </div>
              {lastResult.warnings.length > 0 && (
                <div style={{ fontSize: 11, color: 'var(--accent-amber)' }}>
                  Warnings: {lastResult.warnings.join(', ')}
                </div>
              )}
              <div style={{ marginTop: 4, paddingTop: 10, borderTop: '1px solid rgba(111, 163, 136, 0.3)', display: 'flex', flexDirection: 'column', gap: 8 }}>
                <span style={{ fontSize: 12.5, color: 'var(--text-primary)' }}>
                  Finished with this folder? You can close it now and open your next shoot.
                </span>
                <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                  <button
                    type="button"
                    className="btn btn-sm btn-primary"
                    onClick={onCloseFolderAndOpenNext}
                  >
                    <FolderOpen size={13} />
                    <span>Close folder &amp; open next</span>
                  </button>
                  <button
                    type="button"
                    className="btn btn-sm"
                    onClick={onCloseFolder}
                  >
                    <FolderClosed size={13} />
                    <span>Close folder</span>
                  </button>
                  <button
                    type="button"
                    className="btn btn-sm"
                    onClick={() => window.stampd.revealOutput()}
                  >
                    Reveal output
                  </button>
                </div>
              </div>
            </div>
          )}

          {/* Destination picker */}
          <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
            <span className="section-label">Destination folder</span>
            <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
              <div
                style={{
                  flex: 1,
                  padding: '6px 10px',
                  background: 'var(--bg-canvas)',
                  border: '1px solid var(--border-hairline)',
                  borderRadius: 'var(--radius-sm)',
                  fontSize: 12,
                }}
              >
                {destination ? destination.name : 'Not selected'}
              </div>
              <button type="button" className="btn btn-sm" onClick={handleChooseDest} disabled={isExporting}>
                <FolderOpen size={13} />
                <span>Change…</span>
              </button>
            </div>
            {preflight?.unsafeDestinationReason && (
              <div className="warning-banner">{preflight.unsafeDestinationReason}</div>
            )}
          </div>

          {/* Format & metadata options */}
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12 }}>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 5 }}>
              <label className="control-label" htmlFor="export-format">
                Format
              </label>
              <select
                id="export-format"
                className="control-select"
                value={exportSettings.format}
                onChange={(e) => updateExportSettings({ format: e.target.value as ExportFormat })}
                disabled={isExporting}
              >
                <option value="match-source">Match source (default)</option>
                <option value="jpeg">Maximum-quality JPEG (100, 4:4:4)</option>
                <option value="png">PNG (lossless)</option>
                <option value="tiff">TIFF (lossless LZW)</option>
                <option value="webp">WebP (lossless)</option>
              </select>
            </div>

            <div style={{ display: 'flex', flexDirection: 'column', gap: 5 }}>
              <label className="control-label" htmlFor="metadata-policy">
                Metadata policy
              </label>
              <select
                id="metadata-policy"
                className="control-select"
                value={exportSettings.metadataPolicy}
                onChange={(e) =>
                  updateExportSettings({ metadataPolicy: e.target.value as MetadataPolicy })
                }
                disabled={isExporting}
              >
                <option value="preserve">Preserve (default)</option>
                <option value="remove-gps">Remove GPS</option>
                <option value="strip-descriptive">Strip descriptive metadata</option>
              </select>
            </div>
          </div>

          <div style={{ display: 'flex', gap: 16, flexWrap: 'wrap', fontSize: 12 }}>
            <label style={{ display: 'flex', gap: 6, alignItems: 'center' }}>
              <span className="control-label">Collisions:</span>
              <select
                className="control-select"
                value={exportSettings.collisionPolicy}
                onChange={(e) =>
                  updateExportSettings({ collisionPolicy: e.target.value as 'skip' | 'suffix' })
                }
                disabled={isExporting}
              >
                <option value="suffix">Add numeric suffix</option>
                <option value="skip">Skip existing</option>
              </select>
            </label>

            <label style={{ display: 'flex', gap: 6, alignItems: 'center' }}>
              <span className="control-label">Report:</span>
              <select
                className="control-select"
                value={exportSettings.reportFormat}
                onChange={(e) =>
                  updateExportSettings({ reportFormat: e.target.value as 'json' | 'csv' })
                }
                disabled={isExporting}
              >
                <option value="json">JSON</option>
                <option value="csv">CSV</option>
              </select>
            </label>

            {selectedItemIds.length > 0 && (
              <label style={{ display: 'flex', gap: 6, alignItems: 'center' }}>
                <input
                  type="checkbox"
                  checked={subsetOnly}
                  onChange={(e) => setSubsetOnly(e.target.checked)}
                  disabled={isExporting}
                />
                <span>Selected subset only ({selectedItemIds.length})</span>
              </label>
            )}
          </div>

          {exportSettings.format === 'jpeg' && (
            <div style={{ fontSize: 11, color: 'var(--text-secondary)' }}>
              JPEG recompression encodes once at quality 100 with 4:4:4 chroma sampling. Lossless pixel equality does not apply to JPEG output.
            </div>
          )}
          {exportSettings.format === 'webp' && (
            <div style={{ fontSize: 11, color: 'var(--text-secondary)' }}>
              WebP exports in lossless mode by default — file sizes can increase compared to lossy inputs.
            </div>
          )}
          {exportSettings.metadataPolicy === 'preserve' && (preflight?.gpsWarningCount ?? 0) > 0 && (
            <div className="warning-banner">
              <span style={{ display: 'flex', gap: 6, alignItems: 'center' }}>
                <AlertTriangle size={13} />
                {preflight!.gpsWarningCount} photo(s) contain GPS location data. Consider “Remove GPS” for public listings.
              </span>
            </div>
          )}

          {/* Preflight summary */}
          {preflight && !isExporting && !hasCompletedExport && (
            <div
              style={{
                padding: 10,
                background: 'var(--bg-canvas)',
                border: '1px solid var(--border-hairline)',
                borderRadius: 'var(--radius-sm)',
                display: 'flex',
                flexDirection: 'column',
                gap: 6,
                fontSize: 12,
              }}
            >
              <div className="tabular" style={{ display: 'flex', gap: 14, flexWrap: 'wrap' }}>
                <span style={{ color: 'var(--accent-sage)' }}>{preflight.readyCount} ready</span>
                {preflight.pendingReviewCount > 0 && (
                  <span style={{ color: 'var(--accent-amber)' }}>
                    {preflight.pendingReviewCount} pending review
                  </span>
                )}
                {preflight.excludedCount > 0 && <span>{preflight.excludedCount} excluded</span>}
                {preflight.unsupportedCount > 0 && (
                  <span style={{ color: 'var(--accent-danger)' }}>
                    {preflight.unsupportedCount} unsupported
                  </span>
                )}
                {preflight.collisions.length > 0 && (
                  <span style={{ color: 'var(--accent-amber)' }}>
                    {preflight.collisions.length} collision(s)
                  </span>
                )}
              </div>

              {preflight.sampleOutputs.length > 0 && (
                <div style={{ fontSize: 11, color: 'var(--text-muted)', maxHeight: 84, overflowY: 'auto' }}>
                  {preflight.sampleOutputs.map((rel) => (
                    <div key={rel}>{preflight.destinationName}/{rel}</div>
                  ))}
                </div>
              )}
            </div>
          )}

          {/* Live progress */}
          {isExporting && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
              <div className="progress-track">
                <div className="progress-fill" style={{ width: `${pct}%` }} />
              </div>
              <div className="tabular" style={{ fontSize: 12, color: 'var(--text-secondary)' }}>
                {paused ? 'Paused — ' : ''}
                {progressCurrent} / {progressTotal} ({pct}%)
              </div>
            </div>
          )}
        </div>

        <div className="modal-footer">
          {isExporting ? (
            <>
              <button type="button" className="btn btn-sm" onClick={handlePauseToggle}>
                {paused ? <Play size={13} /> : <Pause size={13} />}
                <span>{paused ? 'Resume' : 'Pause'}</span>
              </button>
              <button type="button" className="btn btn-sm" onClick={() => window.stampd.cancel()}>
                Cancel
              </button>
            </>
          ) : (
            <>
              {lastResult && lastResult.failed > 0 && (
                <button type="button" className="btn btn-sm btn-amber" onClick={() => handleStart(true)}>
                  <RefreshCw size={13} />
                  <span>Retry failed ({lastResult.failed})</span>
                </button>
              )}
              <button type="button" className="btn btn-sm" onClick={() => setShowExportModal(false)}>
                {hasCompletedExport ? 'Keep reviewing' : 'Close'}
              </button>
              <button
                type="button"
                className={`btn btn-sm ${hasCompletedExport ? '' : 'btn-primary'}`}
                disabled={!preflight || preflight.readyCount === 0 || Boolean(preflight.unsafeDestinationReason)}
                onClick={() => handleStart(false)}
              >
                {hasCompletedExport
                  ? 'Export again'
                  : `Export ${preflight?.readyCount ?? 0} photo(s)`}
              </button>
            </>
          )}
        </div>
      </div>
    </div>
  );
};
