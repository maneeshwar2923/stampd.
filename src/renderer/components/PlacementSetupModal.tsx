import React, { useEffect, useMemo, useRef, useState } from 'react';
import { X, Image as ImageIcon, Check, ArrowRight, ArrowLeft } from 'lucide-react';
import { useAppStore } from '../store/useAppStore';
import {
  ANCHOR_FRACTIONS,
  ANCHOR_GRID_ORDER,
  ORIENTATION_LABELS,
  PLACEMENT_MODE_LABELS,
} from '../../shared/defaults';
import {
  clampRect,
  computeAnchoredRect,
  computeViewportTransform,
  rectToTravelFractions,
  resolveLogoSizing,
  snapToNearestAnchor,
} from '../../shared/geometry';
import type {
  Orientation,
  OrientationSettings,
  PlacementMode,
  Preset,
  Rect,
} from '../../shared/types';

interface PlacementSetupModalProps {
  onChooseLogo: () => Promise<void>;
  onApplyAndAnalyse: () => Promise<void>;
}

/**
 * Large interactive post-import setup modal.
 * Walks the user through Landscape and Portrait (and Square if present) watermark
 * size & location using direct mouse drag and proportional corner resize before
 * sorting and analysing the imported batch.
 */
export const PlacementSetupModal: React.FC<PlacementSetupModalProps> = ({
  onChooseLogo,
  onApplyAndAnalyse,
}) => {
  const items = useAppStore((s) => s.items);
  const logos = useAppStore((s) => s.logos);
  const presets = useAppStore((s) => s.presets);
  const activePresetId = useAppStore((s) => s.activePresetId);
  const setPresets = useAppStore((s) => s.setPresets);
  const setShowPlacementSetup = useAppStore((s) => s.setShowPlacementSetup);
  const setActiveOrientationTab = useAppStore((s) => s.setActiveOrientationTab);

  const activePreset = presets.find((p) => p.id === activePresetId);

  const counts = useMemo(() => {
    const c = { landscape: 0, portrait: 0, square: 0 };
    for (const item of items) {
      if (item.status === 'unsupported') continue;
      c[item.orientation]++;
    }
    return c;
  }, [items]);

  // Always offer Landscape and Portrait; include Square when present in batch
  const steps = useMemo<Orientation[]>(() => {
    const list: Orientation[] = ['landscape', 'portrait'];
    if (counts.square > 0) list.push('square');
    return list;
  }, [counts.square]);

  const [stepIdx, setStepIdx] = useState(0);
  const currentOri = steps[stepIdx] ?? 'landscape';

  // Local draft of orientation settings so dragging is silky smooth before saving
  const [draft, setDraft] = useState<Record<Orientation, OrientationSettings>>(() =>
    structuredClone(
      activePreset?.orientations ?? {
        landscape: {} as OrientationSettings,
        portrait: {} as OrientationSettings,
        square: {} as OrientationSettings,
      },
    ),
  );
  const [saving, setSaving] = useState(false);

  const [photoSrc, setPhotoSrc] = useState<string | null>(null);
  const [logoSrc, setLogoSrc] = useState<string | null>(null);
  const viewportRef = useRef<HTMLDivElement>(null);
  const [vpSize, setVpSize] = useState({ width: 760, height: 420 });
  const [dragRect, setDragRect] = useState<Rect | null>(null);

  const dragState = useRef<{
    mode: 'move' | 'resize';
    startClientX: number;
    startClientY: number;
    initialRect: Rect;
  } | null>(null);

  const sampleItem = useMemo(
    () => items.find((i) => i.orientation === currentOri && i.status !== 'unsupported') ?? null,
    [items, currentOri],
  );

  const curSettings = draft[currentOri];

  const activeLogoInfo = useMemo(() => {
    if (!curSettings) return null;
    if (curSettings.logoOverrideId && logos[curSettings.logoOverrideId]) {
      return logos[curSettings.logoOverrideId]!;
    }
    if (activePreset?.sharedLogoAsset?.id && logos[activePreset.sharedLogoAsset.id]) {
      return logos[activePreset.sharedLogoAsset.id]!;
    }
    return Object.values(logos)[0] ?? null;
  }, [activePreset, curSettings, logos]);

  const sourceW =
    sampleItem && sampleItem.uprightWidth > 0
      ? sampleItem.uprightWidth
      : currentOri === 'portrait'
        ? 4000
        : currentOri === 'square'
          ? 4000
          : 6000;
  const sourceH =
    sampleItem && sampleItem.uprightHeight > 0
      ? sampleItem.uprightHeight
      : currentOri === 'portrait'
        ? 6000
        : currentOri === 'square'
          ? 4000
          : 4000;

  useEffect(() => {
    const el = viewportRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    if (rect.width > 0 && rect.height > 0) {
      setVpSize({ width: rect.width, height: rect.height });
    }
    const obs = new ResizeObserver((entries) => {
      const r = entries[0]?.contentRect;
      if (r && r.width > 0 && r.height > 0) {
        setVpSize({ width: r.width, height: r.height });
      }
    });
    obs.observe(el);
    return () => obs.disconnect();
  }, []);

  useEffect(() => {
    let cancelled = false;
    setPhotoSrc(null);
    setDragRect(null);
    if (!sampleItem) return;
    window.stampd.getPreview(sampleItem.id, 'preview').then((res) => {
      if (!cancelled && res?.dataUrl) setPhotoSrc(res.dataUrl);
    });
    return () => {
      cancelled = true;
    };
  }, [sampleItem?.id]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    let cancelled = false;
    if (!activeLogoInfo || !curSettings) {
      setLogoSrc(null);
      return;
    }
    window.stampd
      .getLogoFullDataUrl(activeLogoInfo.id, curSettings.trimAlpha)
      .then((url) => {
        if (!cancelled) setLogoSrc(url ?? activeLogoInfo.previewDataUrl ?? null);
      });
    return () => {
      cancelled = true;
    };
  }, [activeLogoInfo?.id, activeLogoInfo?.digest, curSettings?.trimAlpha]); // eslint-disable-line react-hooks/exhaustive-deps

  const computedRect = useMemo((): Rect | null => {
    if (dragRect) return dragRect;
    if (!activeLogoInfo || !curSettings) return null;
    const lw = curSettings.trimAlpha ? activeLogoInfo.trimBox.width : activeLogoInfo.originalWidth;
    const lh = curSettings.trimAlpha ? activeLogoInfo.trimBox.height : activeLogoInfo.originalHeight;
    const sizing = resolveLogoSizing({
      imageWidth: sourceW,
      imageHeight: sourceH,
      logoWidth: lw,
      logoHeight: lh,
      isVector: activeLogoInfo.format === 'svg',
      settings: curSettings,
    });
    if (sizing.error) return null;
    return computeAnchoredRect({
      imageWidth: sourceW,
      imageHeight: sourceH,
      logoWidth: sizing.effectiveWidth,
      logoHeight: sizing.effectiveHeight,
      paddingPx: sizing.paddingPx,
      anchor: curSettings.anchor,
      customPoint: curSettings.customPoint,
    });
  }, [dragRect, activeLogoInfo, curSettings, sourceW, sourceH]);

  const transform = computeViewportTransform({
    viewportWidth: vpSize.width,
    viewportHeight: vpSize.height,
    sourceWidth: sourceW,
    sourceHeight: sourceH,
    zoom: 'fit',
    panX: 0,
    panY: 0,
    padPx: 20,
  });

  const patchCurrent = (patch: Partial<OrientationSettings>) => {
    setDraft((prev) => ({
      ...prev,
      [currentOri]: { ...prev[currentOri], ...patch },
    }));
  };

  const handlePointerDown = (e: React.PointerEvent, mode: 'move' | 'resize') => {
    if (!computedRect) return;
    e.stopPropagation();
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
    dragState.current = {
      mode,
      startClientX: e.clientX,
      startClientY: e.clientY,
      initialRect: { ...computedRect },
    };
  };

  const handlePointerMove = (e: React.PointerEvent) => {
    const st = dragState.current;
    if (!st) return;
    const dxSrc = (e.clientX - st.startClientX) / transform.scale;
    const dySrc = (e.clientY - st.startClientY) / transform.scale;

    if (st.mode === 'move') {
      const next = clampRect(
        {
          x: Math.round(st.initialRect.x + dxSrc),
          y: Math.round(st.initialRect.y + dySrc),
          w: st.initialRect.w,
          h: st.initialRect.h,
        },
        sourceW,
        sourceH,
        0,
      );
      setDragRect(next);
    } else {
      const aspect = st.initialRect.h / Math.max(1, st.initialRect.w);
      const maxW = sourceW - st.initialRect.x;
      const maxH = sourceH - st.initialRect.y;
      let newW = Math.max(Math.round(sourceW * 0.04), Math.round(st.initialRect.w + dxSrc));
      let newH = Math.max(1, Math.round(newW * aspect));
      if (newW > maxW) {
        newW = maxW;
        newH = Math.max(1, Math.round(newW * aspect));
      }
      if (newH > maxH) {
        newH = maxH;
        newW = Math.max(1, Math.round(newH / aspect));
      }
      setDragRect({ x: st.initialRect.x, y: st.initialRect.y, w: newW, h: newH });
    }
  };

  const handlePointerUp = () => {
    const st = dragState.current;
    dragState.current = null;
    if (!st || !dragRect || !curSettings) return;

    const paddingPx = Math.round((Math.min(sourceW, sourceH) * curSettings.paddingValue) / 100);
    if (st.mode === 'move') {
      const snapped = snapToNearestAnchor(
        dragRect,
        sourceW,
        sourceH,
        paddingPx,
        Math.round(16 / transform.scale),
      );
      const customPoint = rectToTravelFractions(snapped.rect, sourceW, sourceH, paddingPx);
      patchCurrent({
        anchor: snapped.anchor,
        customPoint,
      });
    } else {
      const widthPct = Math.round(((dragRect.w / sourceW) * 100) * 2) / 2;
      const customPoint = rectToTravelFractions(dragRect, sourceW, sourceH, paddingPx);
      patchCurrent({
        widthUnit: 'percent',
        widthValue: Math.max(3, Math.min(60, widthPct)),
        customPoint,
      });
    }
    setDragRect(null);
  };

  const handleFinish = async () => {
    if (!activePreset) return;
    setSaving(true);
    try {
      const nextPreset: Preset = {
        ...activePreset,
        orientations: draft,
      };
      const updatedList = await window.stampd.savePreset(nextPreset);
      setPresets(updatedList, nextPreset.id);
      setActiveOrientationTab(currentOri);
      setShowPlacementSetup(false);
      if (activeLogoInfo) {
        await onApplyAndAnalyse();
      }
    } finally {
      setSaving(false);
    }
  };

  if (!activePreset || !curSettings) return null;

  const isLastStep = stepIdx >= steps.length - 1;

  return (
    <div
      className="modal-backdrop"
      role="dialog"
      aria-modal="true"
      aria-label="Watermark placement setup"
    >
      <div className="modal-card setup-modal-card">
        <div className="modal-header">
          <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
            <span>Set watermark size &amp; location</span>
            <div className="segmented" style={{ minWidth: 220 }}>
              {steps.map((ori, i) => (
                <button
                  key={ori}
                  type="button"
                  className={stepIdx === i ? 'active' : ''}
                  onClick={() => setStepIdx(i)}
                >
                  {ORIENTATION_LABELS[ori]} ({counts[ori]})
                </button>
              ))}
            </div>
          </div>
          <button
            type="button"
            className="btn-icon btn-ghost"
            aria-label="Close setup"
            onClick={() => setShowPlacementSetup(false)}
          >
            <X size={16} />
          </button>
        </div>

        <div className="setup-modal-body">
          {/* Big interactive drag/resize canvas */}
          <div ref={viewportRef} className="setup-canvas-area">
            {!activeLogoInfo ? (
              <div className="empty-dropzone" style={{ gap: 10 }}>
                <ImageIcon size={28} color="var(--text-muted)" />
                <p style={{ margin: 0, fontSize: 15, fontWeight: 500 }}>
                  Choose your watermark logo first
                </p>
                <p className="empty-sub">
                  Once selected, drag it anywhere on your {ORIENTATION_LABELS[currentOri].toLowerCase()} preview and resize from the corner handle.
                </p>
                <button type="button" className="btn btn-primary" onClick={onChooseLogo}>
                  <ImageIcon size={14} />
                  <span>Choose logo</span>
                </button>
              </div>
            ) : (
              <>
                <div
                  className="preview-image-layer"
                  style={{
                    left: transform.offsetX,
                    top: transform.offsetY,
                    width: sourceW * transform.scale,
                    height: sourceH * transform.scale,
                    background: sampleItem ? '#111214' : '#25272b',
                    border: sampleItem ? 'none' : '1px solid var(--border-strong)',
                  }}
                >
                  {photoSrc ? (
                    <img
                      src={photoSrc}
                      alt={sampleItem?.fileName ?? 'Preview'}
                      draggable={false}
                      style={{ width: '100%', height: '100%', display: 'block' }}
                    />
                  ) : (
                    <div
                      style={{
                        width: '100%',
                        height: '100%',
                        display: 'flex',
                        flexDirection: 'column',
                        alignItems: 'center',
                        justifyContent: 'center',
                        color: 'var(--text-muted)',
                      }}
                    >
                      <span>
                        {sampleItem
                          ? 'Loading preview…'
                          : `No ${ORIENTATION_LABELS[currentOri].toLowerCase()} photos in this folder`}
                      </span>
                      <span className="tabular" style={{ fontSize: 11, marginTop: 4 }}>
                        Neutral {ORIENTATION_LABELS[currentOri].toLowerCase()} canvas ({sourceW}×{sourceH})
                      </span>
                    </div>
                  )}
                </div>

                {computedRect && logoSrc && (
                  <div
                    role="button"
                    tabIndex={0}
                    aria-label="Drag to place watermark, drag corner square to resize"
                    className="logo-overlay-box focused"
                    style={{
                      left: transform.offsetX + computedRect.x * transform.scale,
                      top: transform.offsetY + computedRect.y * transform.scale,
                      width: Math.max(12, computedRect.w * transform.scale),
                      height: Math.max(12, computedRect.h * transform.scale),
                    }}
                    onPointerDown={(e) => handlePointerDown(e, 'move')}
                    onPointerMove={handlePointerMove}
                    onPointerUp={handlePointerUp}
                  >
                    <img
                      src={logoSrc}
                      alt="Watermark"
                      draggable={false}
                      style={{
                        width: '100%',
                        height: '100%',
                        objectFit: 'fill',
                        opacity: curSettings.opacity / 100,
                        pointerEvents: 'none',
                      }}
                    />
                    <div
                      className="resize-handle"
                      style={{ width: 14, height: 14, right: -7, bottom: -7 }}
                      onPointerDown={(e) => handlePointerDown(e, 'resize')}
                      title="Drag to resize watermark"
                    />
                  </div>
                )}

                <div
                  className="tabular"
                  style={{
                    position: 'absolute',
                    left: 12,
                    bottom: 10,
                    fontSize: 11,
                    padding: '4px 8px',
                    background: 'rgba(22, 23, 25, 0.86)',
                    border: '1px solid var(--border-hairline)',
                    borderRadius: 'var(--radius-sm)',
                    color: 'var(--text-secondary)',
                    pointerEvents: 'none',
                  }}
                >
                  Drag watermark to move · Drag green corner to resize ·{' '}
                  {computedRect
                    ? `${Math.round((computedRect.w / sourceW) * 100)}% wide (${computedRect.w}×${computedRect.h}) @ (${computedRect.x}, ${computedRect.y})`
                    : ''}
                </div>
              </>
            )}
          </div>

          {/* Compact right control rail */}
          <div className="setup-controls-rail">
            <div className="inspector-section">
              <span className="section-label">Logo</span>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
                <span style={{ fontSize: 12, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                  {activeLogoInfo ? activeLogoInfo.fileName : 'None selected'}
                </span>
                <button type="button" className="btn btn-sm" onClick={onChooseLogo}>
                  {activeLogoInfo ? 'Change' : 'Choose'}
                </button>
              </div>
            </div>

            <div className="inspector-section">
              <span className="section-label">Snap anchor</span>
              <div className="anchor-grid">
                {ANCHOR_GRID_ORDER.map((a) => (
                  <button
                    key={a}
                    type="button"
                    className={`anchor-cell ${curSettings.anchor === a ? 'active' : ''}`}
                    title={ANCHOR_FRACTIONS[a].label}
                    aria-label={ANCHOR_FRACTIONS[a].label}
                    onClick={() => patchCurrent({ anchor: a })}
                  >
                    <span className="anchor-dot" />
                  </button>
                ))}
              </div>
              <span style={{ fontSize: 11, color: 'var(--text-muted)' }}>
                Current: {curSettings.anchor === 'custom' ? 'Custom mouse position' : ANCHOR_FRACTIONS[curSettings.anchor].label}
              </span>
            </div>

            <div className="inspector-section">
              <span className="section-label">Size &amp; Opacity</span>
              <div className="control-row">
                <span className="control-label">Width</span>
                <input
                  type="range"
                  min={3}
                  max={60}
                  step={0.5}
                  value={curSettings.widthUnit === 'percent' ? curSettings.widthValue : 15}
                  onChange={(e) =>
                    patchCurrent({ widthUnit: 'percent', widthValue: Number(e.target.value) })
                  }
                />
                <span className="tabular" style={{ width: 40, textAlign: 'right', fontSize: 12 }}>
                  {curSettings.widthValue}%
                </span>
              </div>

              <div className="control-row">
                <span className="control-label">Opacity</span>
                <input
                  type="range"
                  min={5}
                  max={100}
                  step={1}
                  value={curSettings.opacity}
                  onChange={(e) => patchCurrent({ opacity: Number(e.target.value) })}
                />
                <span className="tabular" style={{ width: 40, textAlign: 'right', fontSize: 12 }}>
                  {curSettings.opacity}%
                </span>
              </div>
            </div>

            <div className="inspector-section">
              <span className="section-label">Mode</span>
              <div className="segmented">
                {(['strict', 'adaptive', 'intelligent'] as PlacementMode[]).map((m) => (
                  <button
                    key={m}
                    type="button"
                    className={curSettings.mode === m ? 'active' : ''}
                    onClick={() => patchCurrent({ mode: m })}
                  >
                    {PLACEMENT_MODE_LABELS[m]}
                  </button>
                ))}
              </div>
              <span style={{ fontSize: 11, color: 'var(--text-muted)' }}>
                {curSettings.mode === 'strict'
                  ? 'Always keeps your exact spot.'
                  : curSettings.mode === 'adaptive'
                    ? 'Nudges slightly nearby if a corner looks busy.'
                    : 'Searches the whole photo for the cleanest spot.'}
              </span>
            </div>

            <div style={{ fontSize: 11, color: 'var(--text-muted)' }}>
              <strong>{counts.landscape}</strong> landscape · <strong>{counts.portrait}</strong> portrait
              {counts.square > 0 ? ` · ${counts.square} square` : ''}. Each orientation is saved separately.
            </div>
          </div>
        </div>

        <div className="modal-footer" style={{ justifyContent: 'space-between' }}>
          <button
            type="button"
            className="btn btn-sm btn-ghost"
            onClick={() => setShowPlacementSetup(false)}
          >
            Skip for now
          </button>

          <div style={{ display: 'flex', gap: 8 }}>
            {stepIdx > 0 && (
              <button
                type="button"
                className="btn btn-sm"
                onClick={() => setStepIdx(stepIdx - 1)}
              >
                <ArrowLeft size={13} />
                <span>Back: {ORIENTATION_LABELS[steps[stepIdx - 1]!]}</span>
              </button>
            )}

            {!isLastStep ? (
              <button
                type="button"
                className="btn btn-sm btn-primary"
                onClick={() => setStepIdx(stepIdx + 1)}
              >
                <span>Next: {ORIENTATION_LABELS[steps[stepIdx + 1]!]}</span>
                <ArrowRight size={13} />
              </button>
            ) : (
              <button
                type="button"
                className="btn btn-sm btn-primary"
                disabled={saving}
                onClick={handleFinish}
              >
                <Check size={14} />
                <span>
                  {activeLogoInfo ? 'Apply & analyse all photos' : 'Save placement'}
                </span>
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
