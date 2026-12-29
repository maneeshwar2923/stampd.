import React, { useState } from 'react';
import { X, Copy, Trash2, Download, Upload } from 'lucide-react';
import { useAppStore } from '../store/useAppStore';

export const PresetModal: React.FC = () => {
  const presets = useAppStore((s) => s.presets);
  const activePresetId = useAppStore((s) => s.activePresetId);
  const setPresets = useAppStore((s) => s.setPresets);
  const setShowPresetModal = useAppStore((s) => s.setShowPresetModal);

  const [newName, setNewName] = useState('');
  const [error, setError] = useState<string | null>(null);

  const active = presets.find((p) => p.id === activePresetId);

  const handleDuplicate = async () => {
    if (!active) return;
    setError(null);
    const next = await window.stampd.duplicatePreset(active.id, newName || `${active.name} Copy`);
    setPresets(next, next[next.length - 1]?.id);
    setNewName('');
  };

  const handleRename = async (name: string) => {
    if (!active || !name.trim()) return;
    const next = await window.stampd.savePreset({ ...active, name: name.trim() });
    setPresets(next, active.id);
  };

  const handleDelete = async (id: string) => {
    try {
      setError(null);
      const next = await window.stampd.deletePreset(id);
      setPresets(next, next[0]?.id);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to delete preset.');
    }
  };

  const handleImport = async () => {
    try {
      setError(null);
      const imported = await window.stampd.importPreset();
      if (imported) {
        const state = await window.stampd.getInitialState();
        setPresets(state.presets, imported.id);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Invalid preset JSON file.');
    }
  };

  const handleExport = async () => {
    if (!active) return;
    await window.stampd.exportPreset(active.id);
  };

  const handleClearHistory = async () => {
    await window.stampd.clearHistory();
  };

  return (
    <div className="modal-backdrop" role="dialog" aria-modal="true" aria-label="Manage presets">
      <div className="modal-card" style={{ maxWidth: 500 }}>
        <div className="modal-header">
          <span>Presets</span>
          <button
            type="button"
            className="btn-icon btn-ghost"
            aria-label="Close"
            onClick={() => setShowPresetModal(false)}
          >
            <X size={16} />
          </button>
        </div>
        <div className="modal-body">
          {error && <div className="warning-banner">{error}</div>}

          <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
            {presets.map((p) => (
              <div
                key={p.id}
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  padding: '8px 10px',
                  background: p.id === activePresetId ? 'var(--accent-sage-dim)' : 'var(--bg-canvas)',
                  border: `1px solid ${p.id === activePresetId ? 'var(--accent-sage)' : 'var(--border-hairline)'}`,
                  borderRadius: 'var(--radius-sm)',
                }}
              >
                <button
                  type="button"
                  style={{ flex: 1, textAlign: 'left', fontWeight: 500 }}
                  onClick={async () => {
                    await window.stampd.setActivePreset(p.id);
                    setPresets(presets, p.id);
                  }}
                >
                  {p.name}
                  <span style={{ display: 'block', fontSize: 11, color: 'var(--text-muted)', fontWeight: 400 }}>
                    v{p.schemaVersion} · rev {p.revision}
                    {p.sharedLogoAsset ? ` · ${p.sharedLogoAsset.fileName}` : ' · no logo bound'}
                  </span>
                </button>
                <button
                  type="button"
                  className="btn-icon btn-ghost"
                  disabled={presets.length <= 1}
                  title="Delete preset"
                  aria-label={`Delete ${p.name}`}
                  onClick={() => handleDelete(p.id)}
                >
                  <Trash2 size={14} />
                </button>
              </div>
            ))}
          </div>

          {active && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 8, paddingTop: 6, borderTop: '1px solid var(--border-hairline)' }}>
              <label className="control-label" htmlFor="preset-rename-input">
                Rename active preset
              </label>
              <div style={{ display: 'flex', gap: 6 }}>
                <input
                  id="preset-rename-input"
                  className="control-text-input"
                  placeholder={active.name}
                  value={newName}
                  onChange={(e) => setNewName(e.target.value)}
                />
                <button
                  type="button"
                  className="btn btn-sm"
                  onClick={() => {
                    handleRename(newName);
                    setNewName('');
                  }}
                  disabled={!newName.trim()}
                >
                  Rename
                </button>
                <button type="button" className="btn btn-sm" onClick={handleDuplicate}>
                  <Copy size={13} />
                  <span>Duplicate</span>
                </button>
              </div>
            </div>
          )}

          <div style={{ display: 'flex', gap: 8, justifyContent: 'space-between', paddingTop: 6, borderTop: '1px solid var(--border-hairline)' }}>
            <div style={{ display: 'flex', gap: 8 }}>
              <button type="button" className="btn btn-sm" onClick={handleImport}>
                <Upload size={13} />
                <span>Import JSON</span>
              </button>
              <button type="button" className="btn btn-sm" onClick={handleExport} disabled={!active}>
                <Download size={13} />
                <span>Export JSON</span>
              </button>
            </div>
            <button type="button" className="btn btn-sm btn-ghost" onClick={handleClearHistory}>
              Clear local history
            </button>
          </div>
        </div>
        <div className="modal-footer">
          <button type="button" className="btn btn-sm btn-primary" onClick={() => setShowPresetModal(false)}>
            Done
          </button>
        </div>
      </div>
    </div>
  );
};
