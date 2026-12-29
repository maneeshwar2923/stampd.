import React, { useState } from 'react';
import {
  AlertTriangle,
  Copy,
  SquareDashedMousePointer,
  Trash2,
  Ban,
  Upload,
  Maximize2,
} from 'lucide-react';
import {
  ANCHOR_FRACTIONS,
  ANCHOR_GRID_ORDER,
  ORIENTATION_LABELS,
  PLACEMENT_MODE_LABELS,
  WARNING_MESSAGES,
} from '../../shared/defaults';
import type { Orientation, PhotoItem, PlacementMode } from '../../shared/types';
import { useAppStore } from '../store/useAppStore';

interface InspectorProps {
  activeItem: PhotoItem | null;
  onChooseLogo: (overrideOrientation?: Orientation) => void;
  onAnalyseOrientation: (ori: Orientation) => void;
  onApplyToSelected: () => void;
}

export const Inspector: React.FC<InspectorProps> = ({
  activeItem,
  onChooseLogo,
  onAnalyseOrientation,
  onApplyToSelected,
}) => {
  const [logoBg, setLogoBg] = useState<'checker' | 'white' | 'dark'>('checker');

  const presets = useAppStore((s) => s.presets);
  const activePresetId = useAppStore((s) => s.activePresetId);
  const setPresets = useAppStore((s) => s.setPresets);
  const activeOri = useAppStore((s) => s.activeOrientationTab);
  const setActiveOri = useAppStore((s) => s.setActiveOrientationTab);
  const logos = useAppStore((s) => s.logos);
  const modelStatus = useAppStore((s) => s.modelStatus);
  const setModelStatus = useAppStore((s) => s.setModelStatus);
  const updateSettings = useAppStore((s) => s.updateActiveOrientationSettings);
  const upsertItem = useAppStore((s) => s.upsertItem);
  const drawExclusionMode = useAppStore((s) => s.drawExclusionMode);
  const setDrawExclusionMode = useAppStore((s) => s.setDrawExclusionMode);
  const setShowPlacementSetup = useAppStore((s) => s.setShowPlacementSetup);
  const selectedItemIds = useAppStore((s) => s.selectedItemIds);

  const activePreset = presets.find((p) => p.id === activePresetId);
  if (!activePreset) return null;

  const settings = activePreset.orientations[activeOri];
  const logoInfo =
    (settings.logoOverrideId ? logos[settings.logoOverrideId] : null) ??
    (activePreset.sharedLogoAsset?.id ? logos[activePreset.sharedLogoAsset.id] : null) ??
    Object.values(logos)[0] ??
    null;

  const handleCopyToOthers = async () => {
    const updated = {
      ...activePreset,
      orientations: {
        landscape: { ...settings },
        portrait: { ...settings },
        square: { ...settings },
      },
    };
    const next = await window.stampd.savePreset(updated);
    setPresets(next, updated.id);
  };

  const handleSelectModel = async () => {
    const res = await window.stampd.chooseModelManifest();
    if (res) setModelStatus(res);
  };

  const handleToggleExclude = async () => {
    if (!activeItem) return;
    const updated = await window.stampd.updateOverride({
      itemId: activeItem.id,
      excluded: !activeItem.excluded,
    });
    upsertItem(updated);
  };

  const handleDeleteZone = async (zoneId: string) => {
    if (!activeItem) return;
    const updated = await window.stampd.updateOverride({
      itemId: activeItem.id,
      exclusionZones: activeItem.exclusionZones.filter((z) => z.id !== zoneId),
    });
    upsertItem(updated);
  };

  const handleApplyAlternative = async (rect: { x: number; y: number; w: number; h: number }) => {
    if (!activeItem) return;
    const updated = await window.stampd.updateOverride({
      itemId: activeItem.id,
      rect,
      locked: true,
      manualApproved: true,
    });
    upsertItem(updated);
  };

  return (
    <aside className="inspector" data-tour="inspector" aria-label="Placement inspector">
      <div className="panel-header">
        <span>Inspector</span>
        <span className="badge badge-muted">{activePreset.name}</span>
      </div>

      <div className="inspector-scroll">
        <button
          type="button"
          className="btn btn-sm"
          style={{ width: '100%' }}
          onClick={() => setShowPlacementSetup(true)}
          title="Open large interactive drag & resize setup for Landscape and Portrait"
        >
          <Maximize2 size={13} />
          <span>Quick visual setup</span>
        </button>
        {/* Orientation Tabs (independent!) */}
        <div className="inspector-section">
          <div className="segmented" role="tablist" aria-label="Orientation settings">
            {(['landscape', 'portrait', 'square'] as Orientation[]).map((ori) => (
              <button
                key={ori}
                type="button"
                role="tab"
                aria-selected={activeOri === ori}
                className={activeOri === ori ? 'active' : ''}
                onClick={() => setActiveOri(ori)}
              >
                {ORIENTATION_LABELS[ori]}
              </button>
            ))}
          </div>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
            <span style={{ fontSize: 11, color: 'var(--text-muted)' }}>Independent per orientation</span>
            <button
              type="button"
              className="btn-ghost btn-sm"
              style={{ fontSize: 11, padding: '0 4px', height: 20 }}
              onClick={handleCopyToOthers}
              title="Copy current settings to all orientations"
            >
              <Copy size={11} /> Copy to all
            </button>
          </div>
        </div>

        {/* Logo asset section */}
        <div className="inspector-section">
          <div className="section-label">
            <span>Watermark</span>
            <div style={{ display: 'flex', gap: 2 }}>
              {(['checker', 'white', 'dark'] as const).map((bg) => (
                <button
                  key={bg}
                  type="button"
                  className={`btn-ghost ${logoBg === bg ? 'active' : ''}`}
                  style={{ fontSize: 10, padding: '1px 5px', height: 18 }}
                  onClick={() => setLogoBg(bg)}
                >
                  {bg}
                </button>
              ))}
            </div>
          </div>

          <div className={`logo-preview-box ${logoBg}`}>
            {logoInfo?.previewDataUrl ? (
              <img src={logoInfo.previewDataUrl} alt={logoInfo.fileName} />
            ) : (
              <span style={{ fontSize: 12, color: 'var(--text-muted)' }}>No logo selected</span>
            )}
          </div>

          {logoInfo && (
            <div style={{ fontSize: 11, color: 'var(--text-secondary)', display: 'flex', flexDirection: 'column', gap: 2 }}>
              <span style={{ color: 'var(--text-primary)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                {logoInfo.fileName}
              </span>
              <span className="tabular">
                Canvas {logoInfo.originalWidth}×{logoInfo.originalHeight} · Trimmed {logoInfo.trimBox.width}×{logoInfo.trimBox.height}
              </span>
            </div>
          )}

          {logoInfo?.qualityWarning && (
            <div className="warning-banner" style={{ fontSize: 11 }}>
              {logoInfo.qualityWarning}
            </div>
          )}

          <div style={{ display: 'flex', gap: 6 }}>
            <button type="button" className="btn btn-sm" style={{ flex: 1 }} onClick={() => onChooseLogo()}>
              Shared logo
            </button>
            <button
              type="button"
              className="btn btn-sm"
              style={{ flex: 1 }}
              onClick={() => onChooseLogo(activeOri)}
              title={`Use a different logo only for ${ORIENTATION_LABELS[activeOri]}`}
            >
              Tab override
            </button>
          </div>
        </div>

        {/* Mode & Anchor */}
        <div className="inspector-section">
          <div className="section-label">Placement Mode</div>
          <div className="segmented">
            {(['strict', 'adaptive', 'intelligent'] as PlacementMode[]).map((m) => (
              <button
                key={m}
                type="button"
                className={settings.mode === m ? 'active' : ''}
                onClick={() => updateSettings({ mode: m })}
              >
                {PLACEMENT_MODE_LABELS[m]}
              </button>
            ))}
          </div>

          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginTop: 4 }}>
            <div className="anchor-grid" aria-label="Anchor grid">
              {ANCHOR_GRID_ORDER.map((a) => (
                <button
                  key={a}
                  type="button"
                  className={`anchor-cell ${settings.anchor === a ? 'active' : ''}`}
                  title={ANCHOR_FRACTIONS[a].label}
                  aria-label={ANCHOR_FRACTIONS[a].label}
                  onClick={() => updateSettings({ anchor: a })}
                >
                  <span className="anchor-dot" />
                </button>
              ))}
            </div>

            <div style={{ flex: 1, marginLeft: 12, display: 'flex', flexDirection: 'column', gap: 6 }}>
              <label style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 12 }}>
                <input
                  type="checkbox"
                  checked={settings.trimAlpha}
                  onChange={(e) => updateSettings({ trimAlpha: e.target.checked })}
                />
                <span>Trim transparent bounds</span>
              </label>
              <label style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 12 }}>
                <input
                  type="checkbox"
                  checked={settings.allowUpscale}
                  onChange={(e) => updateSettings({ allowUpscale: e.target.checked })}
                />
                <span>Allow upscale (soft)</span>
              </label>
              <button
                type="button"
                className="btn btn-sm"
                onClick={() => onAnalyseOrientation(activeOri)}
              >
                Reanalyse {ORIENTATION_LABELS[activeOri]}
              </button>
            </div>
          </div>
        </div>

        {/* Size / Padding / Opacity */}
        <div className="inspector-section">
          <div className="section-label">Dimensions &amp; Opacity</div>

          <div className="control-row">
            <span className="control-label">Width</span>
            <input
              type="range"
              min={settings.widthUnit === 'percent' ? 3 : 32}
              max={settings.widthUnit === 'percent' ? 60 : 2000}
              step={settings.widthUnit === 'percent' ? 0.5 : 1}
              value={settings.widthValue}
              onChange={(e) => updateSettings({ widthValue: Number(e.target.value) })}
              aria-label="Watermark width slider"
            />
            <input
              type="number"
              className="control-input"
              min={1}
              max={10000}
              step={settings.widthUnit === 'percent' ? 0.5 : 1}
              value={settings.widthValue}
              onChange={(e) => updateSettings({ widthValue: Math.max(1, Number(e.target.value) || 1) })}
              aria-label="Watermark width value"
            />
            <select
              className="control-select"
              style={{ width: 46 }}
              value={settings.widthUnit}
              onChange={(e) => updateSettings({ widthUnit: e.target.value as 'percent' | 'px' })}
              aria-label="Width unit"
            >
              <option value="percent">%</option>
              <option value="px">px</option>
            </select>
          </div>

          <div className="control-row">
            <span className="control-label">Padding</span>
            <input
              type="range"
              min={0}
              max={settings.paddingUnit === 'percent' ? 20 : 600}
              step={settings.paddingUnit === 'percent' ? 0.5 : 1}
              value={settings.paddingValue}
              onChange={(e) => updateSettings({ paddingValue: Number(e.target.value) })}
              aria-label="Edge padding slider"
            />
            <input
              type="number"
              className="control-input"
              min={0}
              max={5000}
              step={settings.paddingUnit === 'percent' ? 0.5 : 1}
              value={settings.paddingValue}
              onChange={(e) => updateSettings({ paddingValue: Math.max(0, Number(e.target.value) || 0) })}
              aria-label="Edge padding value"
            />
            <select
              className="control-select"
              style={{ width: 46 }}
              value={settings.paddingUnit}
              onChange={(e) => updateSettings({ paddingUnit: e.target.value as 'percent' | 'px' })}
              aria-label="Padding unit"
            >
              <option value="percent">%</option>
              <option value="px">px</option>
            </select>
          </div>

          <div className="control-row">
            <span className="control-label">Opacity</span>
            <input
              type="range"
              min={5}
              max={100}
              step={1}
              value={settings.opacity}
              onChange={(e) => updateSettings({ opacity: Number(e.target.value) })}
              aria-label="Opacity slider"
            />
            <input
              type="number"
              className="control-input"
              min={1}
              max={100}
              value={settings.opacity}
              onChange={(e) => updateSettings({ opacity: Math.max(1, Math.min(100, Number(e.target.value) || 100)) })}
              aria-label="Opacity value"
            />
            <span style={{ width: 46, flexShrink: 0, textAlign: 'center', fontSize: 11, color: 'var(--text-muted)' }}>%</span>
          </div>
        </div>

        {/* Active photo analysis & review */}
        {activeItem && (
          <div className="inspector-section">
            <div className="section-label">
              <span>Selected Photo</span>
              <span
                className={`badge ${
                  activeItem.excluded
                    ? 'badge-danger'
                    : activeItem.status === 'needs-review'
                      ? 'badge-amber'
                      : activeItem.status === 'ready' || activeItem.status === 'manual'
                        ? 'badge-sage'
                        : 'badge-muted'
                }`}
              >
                {activeItem.excluded ? 'excluded' : activeItem.status}
              </span>
            </div>

            {activeItem.plan?.scores && (
              <div style={{ display: 'flex', flexDirection: 'column', gap: 3 }}>
                <div className="score-row tabular">
                  <span>Overall score</span>
                  <strong style={{ color: 'var(--text-primary)' }}>
                    {activeItem.plan.scores.total.toFixed(2)}
                  </strong>
                </div>
                <div className="score-row tabular">
                  <span>Contrast (C)</span>
                  <span>{Math.round(activeItem.plan.scores.C * 100)}%</span>
                </div>
                <div className="score-row tabular">
                  <span>Quiet space (N)</span>
                  <span>{activeItem.plan.scores.N.toFixed(2)}</span>
                </div>
                {activeItem.plan.scores.P !== null && (
                  <div className="score-row tabular">
                    <span>Protected clearance (P)</span>
                    <span>{activeItem.plan.scores.P.toFixed(2)}</span>
                  </div>
                )}
              </div>
            )}

            {activeItem.plan && activeItem.plan.warningCodes.length > 0 && (
              <div className="warning-banner">
                {activeItem.plan.reasons.length > 0
                  ? activeItem.plan.reasons.map((r, i) => (
                      <span key={i} style={{ display: 'flex', gap: 5, alignItems: 'flex-start' }}>
                        <AlertTriangle size={12} style={{ flexShrink: 0, marginTop: 2 }} />
                        <span>{r}</span>
                      </span>
                    ))
                  : activeItem.plan.warningCodes.slice(0, 3).map((code) => (
                      <span key={code}>{WARNING_MESSAGES[code] ?? code}</span>
                    ))}
              </div>
            )}

            {activeItem.outdatedReason && (
              <div className="warning-banner">{activeItem.outdatedReason}</div>
            )}

            {activeItem.plan && activeItem.plan.alternatives.length > 0 && (
              <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
                <span className="control-label">Suggestions</span>
                {activeItem.plan.alternatives.slice(0, 3).map((alt, i) => (
                  <button
                    key={alt.id}
                    type="button"
                    className="alt-item tabular"
                    onClick={() => handleApplyAlternative(alt.rect)}
                  >
                    <span>
                      #{i + 1} ({alt.rect.x}, {alt.rect.y})
                    </span>
                    <span style={{ color: alt.passed ? 'var(--accent-sage)' : 'var(--accent-amber)' }}>
                      {alt.scores.total.toFixed(2)}
                    </span>
                  </button>
                ))}
              </div>
            )}

            <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
              <button
                type="button"
                className={`btn btn-sm ${drawExclusionMode ? 'btn-amber' : ''}`}
                onClick={() => setDrawExclusionMode(!drawExclusionMode)}
              >
                <SquareDashedMousePointer size={13} />
                <span>{drawExclusionMode ? 'Drawing…' : 'Exclusion'}</span>
              </button>
              <button type="button" className="btn btn-sm" onClick={handleToggleExclude}>
                <Ban size={13} />
                <span>{activeItem.excluded ? 'Include' : 'Exclude'}</span>
              </button>
              {selectedItemIds.length > 1 && (
                <button type="button" className="btn btn-sm" onClick={onApplyToSelected}>
                  Apply to {selectedItemIds.length}
                </button>
              )}
            </div>

            {activeItem.exclusionZones.length > 0 && (
              <div style={{ display: 'flex', flexDirection: 'column', gap: 3 }}>
                {activeItem.exclusionZones.map((z) => (
                  <div
                    key={z.id}
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'space-between',
                      fontSize: 11,
                      padding: '3px 6px',
                      background: 'var(--bg-canvas)',
                      borderRadius: 'var(--radius-sm)',
                    }}
                  >
                    <span>{z.label}</span>
                    <button
                      type="button"
                      className="btn-ghost"
                      style={{ padding: 2 }}
                      onClick={() => handleDeleteZone(z.id)}
                      aria-label={`Remove ${z.label}`}
                    >
                      <Trash2 size={11} />
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}

        {/* Secondary plain text option */}
        <div className="inspector-section">
          <div className="section-label">
            <span>Secondary Text</span>
            <input
              type="checkbox"
              checked={settings.secondaryText.enabled}
              onChange={(e) =>
                updateSettings({
                  secondaryText: { ...settings.secondaryText, enabled: e.target.checked },
                })
              }
              aria-label="Enable secondary text"
            />
          </div>
          {settings.secondaryText.enabled && (
            <input
              type="text"
              className="control-text-input"
              placeholder="Optional caption or property tag"
              value={settings.secondaryText.text}
              onChange={(e) =>
                updateSettings({
                  secondaryText: { ...settings.secondaryText, text: e.target.value },
                })
              }
            />
          )}
        </div>

        {/* Semantic model status (honest offline fallback) */}
        <div className="inspector-section">
          <div className="section-label">Analysis Engine</div>
          <div style={{ fontSize: 11, color: modelStatus.available ? 'var(--accent-sage)' : 'var(--text-muted)' }}>
            {modelStatus.message}
          </div>
          <button type="button" className="btn btn-sm" onClick={handleSelectModel}>
            <Upload size={12} />
            <span>Load local ONNX manifest…</span>
          </button>
        </div>
      </div>
    </aside>
  );
};
