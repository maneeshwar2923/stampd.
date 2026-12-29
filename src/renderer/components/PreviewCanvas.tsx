import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ZoomIn,
  Maximize2,
  Eye,
  EyeOff,
  SquareDashedMousePointer,
  ChevronLeft,
  ChevronRight,
  Lock,
  Unlock,
  Check,
  RotateCcw,
  AlertTriangle,
} from 'lucide-react';
import { useAppStore } from '../store/useAppStore';
import {
  clampRect,
  computeAnchoredRect,
  computeViewportTransform,
  resolveLogoSizing,
  snapToNearestAnchor,
} from '../../shared/geometry';
import { ORIENTATION_LABELS } from '../../shared/defaults';
import type { PhotoItem, Rect } from '../../shared/types';

interface PreviewCanvasProps {
  item: PhotoItem | null;
  onPrev: () => void;
  onNext: () => void;
  hasPrev: boolean;
  hasNext: boolean;
}

export const PreviewCanvas: React.FC<PreviewCanvasProps> = ({
  item,
  onPrev,
  onNext,
  hasPrev,
  hasNext,
}) => {
  const viewportRef = useRef<HTMLDivElement>(null);
  const [vpSize, setVpSize] = useState({ width: 800, height: 600 });
  const [photoSrc, setPhotoSrc] = useState<string | null>(null);
  const [photoError, setPhotoError] = useState<string | null>(null);
  const [logoSrc, setLogoSrc] = useState<string | null>(null);
  const [zoom, setZoom] = useState<'fit' | number>('fit');
  const [pan, setPan] = useState({ x: 0, y: 0 });
  const [comparingOriginal, setComparingOriginal] = useState(false);
  const [dragRect, setDragRect] = useState<Rect | null>(null);
  const [logoFocused, setLogoFocused] = useState(false);

  const [drawStart, setDrawStart] = useState<{ x: number; y: number } | null>(null);
  const [drawCurrent, setDrawCurrent] = useState<{ x: number; y: number } | null>(null);

  const presets = useAppStore((s) => s.presets);
  const activePresetId = useAppStore((s) => s.activePresetId);
  const activeOrientationTab = useAppStore((s) => s.activeOrientationTab);
  const logos = useAppStore((s) => s.logos);
  const showMaskOverlay = useAppStore((s) => s.showMaskOverlay);
  const setShowMaskOverlay = useAppStore((s) => s.setShowMaskOverlay);
  const drawExclusionMode = useAppStore((s) => s.drawExclusionMode);
  const setDrawExclusionMode = useAppStore((s) => s.setDrawExclusionMode);
  const upsertItem = useAppStore((s) => s.upsertItem);
  const pushUndo = useAppStore((s) => s.pushUndo);

  const activePreset = presets.find((p) => p.id === activePresetId);
  const oriSettings = activePreset?.orientations[item?.orientation ?? activeOrientationTab];

  // Determine effective logo info
  const activeLogoInfo = useMemo(() => {
    if (!oriSettings) return null;
    if (oriSettings.logoOverrideId && logos[oriSettings.logoOverrideId]) {
      return logos[oriSettings.logoOverrideId]!;
    }
    if (activePreset?.sharedLogoAsset?.id && logos[activePreset.sharedLogoAsset.id]) {
      return logos[activePreset.sharedLogoAsset.id]!;
    }
    const first = Object.values(logos)[0];
    return first ?? null;
  }, [activePreset, oriSettings, logos]);

  // Measure viewport immediately and observe future resizes
  useEffect(() => {
    const el = viewportRef.current;
    if (!el) return;
    const initRect = el.getBoundingClientRect();
    if (initRect.width > 0 && initRect.height > 0) {
      setVpSize({ width: initRect.width, height: initRect.height });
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

  // Load upright preview bitmap for active photo
  useEffect(() => {
    let cancelled = false;
    setPhotoSrc(null);
    setPhotoError(null);
    setZoom('fit');
    setPan({ x: 0, y: 0 });
    setDragRect(null);

    if (!item || item.status === 'unsupported') return;
    window.stampd
      .getPreview(item.id, 'preview')
      .then((res) => {
        if (cancelled) return;
        if (res?.dataUrl) {
          setPhotoSrc(res.dataUrl);
        } else {
          setPhotoError('Unable to decode preview for this photograph.');
        }
      })
      .catch((err) => {
        if (!cancelled) {
          setPhotoError(err instanceof Error ? err.message : 'Preview failed to load.');
        }
      });
    return () => {
      cancelled = true;
    };
  }, [item?.id, item?.modifiedMs]); // eslint-disable-line react-hooks/exhaustive-deps

  // Load crisp preview logo matching trim setting
  useEffect(() => {
    let cancelled = false;
    if (!activeLogoInfo || !oriSettings) {
      setLogoSrc(null);
      return;
    }
    window.stampd
      .getLogoFullDataUrl(activeLogoInfo.id, oriSettings.trimAlpha)
      .then((url) => {
        if (!cancelled) setLogoSrc(url ?? activeLogoInfo.previewDataUrl ?? null);
      });
    return () => {
      cancelled = true;
    };
  }, [activeLogoInfo?.id, activeLogoInfo?.digest, oriSettings?.trimAlpha]); // eslint-disable-line react-hooks/exhaustive-deps

  // Compute source dimensions (actual photo or neutral canvas when category is empty)
  const sourceW = item && item.uprightWidth > 0 ? item.uprightWidth : activeOrientationTab === 'portrait' ? 4000 : activeOrientationTab === 'square' ? 4000 : 6000;
  const sourceH = item && item.uprightHeight > 0 ? item.uprightHeight : activeOrientationTab === 'portrait' ? 6000 : activeOrientationTab === 'square' ? 4000 : 4000;

  // Compute effective overlay rectangle (resolved plan > live preview from settings)
  const resolvedRect = useMemo((): Rect | null => {
    if (dragRect) return dragRect;
    if (item?.plan?.rect) return item.plan.rect;
    if (!activeLogoInfo || !oriSettings) return null;

    const lw = oriSettings.trimAlpha ? activeLogoInfo.trimBox.width : activeLogoInfo.originalWidth;
    const lh = oriSettings.trimAlpha ? activeLogoInfo.trimBox.height : activeLogoInfo.originalHeight;
    const sizing = resolveLogoSizing({
      imageWidth: sourceW,
      imageHeight: sourceH,
      logoWidth: lw,
      logoHeight: lh,
      isVector: activeLogoInfo.format === 'svg',
      settings: oriSettings,
    });
    if (sizing.error) return null;
    return computeAnchoredRect({
      imageWidth: sourceW,
      imageHeight: sourceH,
      logoWidth: sizing.effectiveWidth,
      logoHeight: sizing.effectiveHeight,
      paddingPx: sizing.paddingPx,
      anchor: oriSettings.anchor,
      customPoint: oriSettings.customPoint,
    });
  }, [dragRect, item, activeLogoInfo, oriSettings, sourceW, sourceH]);

  const effectiveOpacity = (item?.plan?.opacity ?? oriSettings?.opacity ?? 100) / 100;

  const transform = computeViewportTransform({
    viewportWidth: vpSize.width,
    viewportHeight: vpSize.height,
    sourceWidth: sourceW,
    sourceHeight: sourceH,
    zoom,
    panX: pan.x,
    panY: pan.y,
    padPx: 28,
  });

  // Drag / Resize handlers
  const dragState = useRef<{
    mode: 'move' | 'resize';
    startClientX: number;
    startClientY: number;
    initialRect: Rect;
  } | null>(null);

  const handleOverlayPointerDown = (
    e: React.PointerEvent,
    mode: 'move' | 'resize',
  ) => {
    if (!item || !resolvedRect || drawExclusionMode) return;
    e.stopPropagation();
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
    setLogoFocused(true);
    dragState.current = {
      mode,
      startClientX: e.clientX,
      startClientY: e.clientY,
      initialRect: { ...resolvedRect },
    };
  };

  const handleOverlayPointerMove = (e: React.PointerEvent) => {
    const st = dragState.current;
    if (!st || !item) return;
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
      // Proportional corner resize
      const aspect = st.initialRect.h / Math.max(1, st.initialRect.w);
      const maxW = sourceW - st.initialRect.x;
      const maxH = sourceH - st.initialRect.y;
      let newW = Math.max(20, Math.round(st.initialRect.w + dxSrc));
      let newH = Math.max(1, Math.round(newW * aspect));
      if (newW > maxW) {
        newW = maxW;
        newH = Math.max(1, Math.round(newW * aspect));
      }
      if (newH > maxH) {
        newH = maxH;
        newW = Math.max(1, Math.round(newH / aspect));
      }
      setDragRect({
        x: st.initialRect.x,
        y: st.initialRect.y,
        w: newW,
        h: newH,
      });
    }
  };

  const handleOverlayPointerUp = async () => {
    const st = dragState.current;
    dragState.current = null;
    if (!st || !item || !dragRect) return;

    const paddingPx = item.plan?.paddingPx ?? Math.round((Math.min(sourceW, sourceH) * (oriSettings?.paddingValue ?? 3)) / 100);
    const snapped =
      st.mode === 'move'
        ? snapToNearestAnchor(dragRect, sourceW, sourceH, paddingPx, Math.round(14 / transform.scale))
        : { rect: dragRect, anchor: 'custom' as const };

    if (item.plan) {
      pushUndo({
        itemId: item.id,
        rect: item.plan.rect,
        opacity: item.plan.opacity,
        locked: item.plan.locked,
      });
    }

    setDragRect(null);
    const updated = await window.stampd.updateOverride({
      itemId: item.id,
      rect: snapped.rect,
      anchor: snapped.anchor,
      locked: true,
      manualApproved: true,
    });
    upsertItem(updated);
  };

  // Manual exclusion zone drawing
  const handleViewportPointerDown = (e: React.PointerEvent) => {
    if (!drawExclusionMode || !item) return;
    const rect = viewportRef.current?.getBoundingClientRect();
    if (!rect) return;
    const sx = (e.clientX - rect.left - transform.offsetX) / transform.scale;
    const sy = (e.clientY - rect.top - transform.offsetY) / transform.scale;
    const clamped = { x: Math.max(0, Math.min(sourceW, sx)), y: Math.max(0, Math.min(sourceH, sy)) };
    setDrawStart(clamped);
    setDrawCurrent(clamped);
  };

  const handleViewportPointerMove = (e: React.PointerEvent) => {
    if (!drawExclusionMode || !drawStart) return;
    const rect = viewportRef.current?.getBoundingClientRect();
    if (!rect) return;
    const sx = (e.clientX - rect.left - transform.offsetX) / transform.scale;
    const sy = (e.clientY - rect.top - transform.offsetY) / transform.scale;
    setDrawCurrent({ x: Math.max(0, Math.min(sourceW, sx)), y: Math.max(0, Math.min(sourceH, sy)) });
  };

  const handleViewportPointerUp = async () => {
    if (!drawExclusionMode || !drawStart || !drawCurrent || !item) return;
    const x0 = Math.min(drawStart.x, drawCurrent.x);
    const y0 = Math.min(drawStart.y, drawCurrent.y);
    const w = Math.abs(drawCurrent.x - drawStart.x);
    const h = Math.abs(drawCurrent.y - drawStart.y);
    setDrawStart(null);
    setDrawCurrent(null);

    if (w < 10 || h < 10) return;

    const newZone = {
      id: `excl-${Date.now()}`,
      rect: {
        x: x0 / sourceW,
        y: y0 / sourceH,
        w: w / sourceW,
        h: h / sourceH,
      },
      label: `Exclusion ${item.exclusionZones.length + 1}`,
    };
    const updated = await window.stampd.updateOverride({
      itemId: item.id,
      exclusionZones: [...item.exclusionZones, newZone],
    });
    upsertItem(updated);
    setDrawExclusionMode(false);
    setShowMaskOverlay(true);
  };

  // Keyboard nudge when logo has focus: arrow = 1 source px, Shift+arrow = 10 source px
  const handleLogoKeyDown = async (e: React.KeyboardEvent) => {
    if (!item || !resolvedRect) return;
    if (!['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown'].includes(e.key)) return;
    e.preventDefault();
    const step = e.shiftKey ? 10 : 1;
    let dx = 0;
    let dy = 0;
    if (e.key === 'ArrowLeft') dx = -step;
    if (e.key === 'ArrowRight') dx = step;
    if (e.key === 'ArrowUp') dy = -step;
    if (e.key === 'ArrowDown') dy = step;

    const next = clampRect(
      {
        x: resolvedRect.x + dx,
        y: resolvedRect.y + dy,
        w: resolvedRect.w,
        h: resolvedRect.h,
      },
      sourceW,
      sourceH,
      0,
    );

    if (item.plan) {
      pushUndo({
        itemId: item.id,
        rect: item.plan.rect,
        opacity: item.plan.opacity,
        locked: item.plan.locked,
      });
    }

    const updated = await window.stampd.updateOverride({
      itemId: item.id,
      rect: next,
      anchor: 'custom',
      locked: true,
      manualApproved: true,
    });
    upsertItem(updated);
  };

  const handleToggleLock = async () => {
    if (!item?.plan) return;
    const updated = await window.stampd.updateOverride({
      itemId: item.id,
      locked: !item.plan.locked,
    });
    upsertItem(updated);
  };

  const handleApproveAndNext = async () => {
    if (!item) return;
    const updated = await window.stampd.updateOverride({
      itemId: item.id,
      manualApproved: true,
    });
    upsertItem(updated);
    onNext();
  };

  const handleReset = async () => {
    if (!item) return;
    const updated = await window.stampd.updateOverride({
      itemId: item.id,
      resetToPreset: true,
    });
    upsertItem(updated);
  };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', width: '100%', height: '100%', minHeight: 0 }}>
      {/* Preview control strip */}
      <div className="stage-toolbar">
        <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
          <button type="button" className="btn-icon btn-ghost" onClick={onPrev} disabled={!hasPrev} aria-label="Previous photo">
            <ChevronLeft size={16} />
          </button>
          <span className="tabular" style={{ fontSize: 12, color: 'var(--text-secondary)', maxWidth: 260, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
            {item ? `${item.relativePath} · ${item.uprightWidth}×${item.uprightHeight}` : `${ORIENTATION_LABELS[activeOrientationTab]} preview canvas`}
          </span>
          <button type="button" className="btn-icon btn-ghost" onClick={onNext} disabled={!hasNext} aria-label="Next photo">
            <ChevronRight size={16} />
          </button>
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: 4 }}>
          <button
            type="button"
            className={`btn btn-sm btn-ghost ${zoom === 'fit' ? 'active' : ''}`}
            onClick={() => {
              setZoom('fit');
              setPan({ x: 0, y: 0 });
            }}
            title="Fit to window"
          >
            <Maximize2 size={13} />
            <span>Fit</span>
          </button>
          <button
            type="button"
            className={`btn btn-sm btn-ghost ${zoom === 1 ? 'active' : ''}`}
            onClick={() => {
              setZoom(1);
              setPan({ x: 0, y: 0 });
            }}
            title="100% crop inspection"
          >
            <ZoomIn size={13} />
            <span>100%</span>
          </button>
          <button
            type="button"
            className={`btn btn-sm btn-ghost ${comparingOriginal ? 'active' : ''}`}
            onPointerDown={() => setComparingOriginal(true)}
            onPointerUp={() => setComparingOriginal(false)}
            onPointerLeave={() => setComparingOriginal(false)}
            title="Hold to compare original"
            aria-label="Hold to compare original"
          >
            {comparingOriginal ? <EyeOff size={13} /> : <Eye size={13} />}
            <span>Original</span>
          </button>
          <button
            type="button"
            className={`btn-icon btn-ghost ${showMaskOverlay ? 'active' : ''}`}
            onClick={() => setShowMaskOverlay(!showMaskOverlay)}
            title="Toggle exclusion overlay"
            aria-label="Toggle exclusion overlay"
          >
            <SquareDashedMousePointer size={14} />
          </button>
          {item && (
            <>
              <button
                type="button"
                className={`btn-icon btn-ghost ${item.plan?.locked ? 'active' : ''}`}
                onClick={handleToggleLock}
                title={item.plan?.locked ? 'Unlock placement' : 'Lock placement'}
                aria-label={item.plan?.locked ? 'Unlock placement' : 'Lock placement'}
              >
                {item.plan?.locked ? <Lock size={14} /> : <Unlock size={14} />}
              </button>
              <button
                type="button"
                className="btn-icon btn-ghost"
                onClick={handleReset}
                title="Reset to preset"
                aria-label="Reset to preset"
              >
                <RotateCcw size={14} />
              </button>
              <button
                type="button"
                className="btn btn-sm btn-primary"
                onClick={handleApproveAndNext}
                title="Approve and move to next (Enter)"
              >
                <Check size={13} />
                <span>Approve</span>
              </button>
            </>
          )}
        </div>
      </div>

      {/* Flagged review banner right above photo so issues are unmistakable */}
      {item && !item.excluded && item.status === 'needs-review' && (
        <div className="review-flag-bar" role="alert">
          <div style={{ display: 'flex', alignItems: 'center', gap: 8, minWidth: 0 }}>
            <AlertTriangle size={14} style={{ flexShrink: 0, color: 'var(--lukit-orange)' }} />
            <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
              <strong>Needs review:</strong>{' '}
              {item.plan?.reasons?.[0] ??
                item.outdatedReason ??
                item.errorMessage ??
                'Placement did not pass automatic approval checks'}
            </span>
          </div>
          <div style={{ display: 'flex', gap: 6, flexShrink: 0 }}>
            {item.plan?.alternatives?.[0] && (
              <button
                type="button"
                className="btn btn-sm"
                onClick={async () => {
                  const updated = await window.stampd.updateOverride({
                    itemId: item.id,
                    rect: item.plan!.alternatives[0]!.rect,
                    locked: true,
                    manualApproved: true,
                  });
                  upsertItem(updated);
                }}
              >
                Use suggestion #1
              </button>
            )}
            <button
              type="button"
              className="btn btn-sm"
              onClick={async () => {
                const updated = await window.stampd.updateOverride({
                  itemId: item.id,
                  excluded: true,
                });
                upsertItem(updated);
              }}
            >
              Exclude
            </button>
            <button type="button" className="btn btn-sm btn-primary" onClick={handleApproveAndNext}>
              Approve &amp; next
            </button>
          </div>
        </div>
      )}

      {/* Interactive image stage */}
      <div
        ref={viewportRef}
        className="preview-viewport"
        style={{ cursor: drawExclusionMode ? 'crosshair' : 'default' }}
        onPointerDown={handleViewportPointerDown}
        onPointerMove={handleViewportPointerMove}
        onPointerUp={handleViewportPointerUp}
      >
        <div
          className="preview-image-layer"
          style={{
            left: transform.offsetX,
            top: transform.offsetY,
            width: sourceW * transform.scale,
            height: sourceH * transform.scale,
            background: item ? '#111214' : '#25272b',
            border: item ? 'none' : '1px solid var(--border-strong)',
          }}
        >
          {photoSrc ? (
            <img
              src={photoSrc}
              alt={item?.fileName ?? 'Preview'}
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
                fontSize: 13,
              }}
            >
              <span>
                {photoError
                  ? photoError
                  : item
                    ? 'Loading preview…'
                    : `No ${ORIENTATION_LABELS[activeOrientationTab].toLowerCase()} photos in this batch`}
              </span>
              <span className="tabular" style={{ fontSize: 11, marginTop: 4 }}>
                {sourceW} × {sourceH}
              </span>
            </div>
          )}

          {/* Manual exclusion zones overlay */}
          {showMaskOverlay &&
            item?.exclusionZones.map((zone) => (
              <div
                key={zone.id}
                style={{
                  position: 'absolute',
                  left: `${zone.rect.x * 100}%`,
                  top: `${zone.rect.y * 100}%`,
                  width: `${zone.rect.w * 100}%`,
                  height: `${zone.rect.h * 100}%`,
                  background: 'rgba(212, 107, 107, 0.25)',
                  border: '1px solid rgba(212, 107, 107, 0.85)',
                  pointerEvents: 'none',
                }}
              />
            ))}

          {/* Active drawing exclusion rectangle */}
          {drawStart && drawCurrent && (
            <div
              style={{
                position: 'absolute',
                left: Math.min(drawStart.x, drawCurrent.x) * transform.scale,
                top: Math.min(drawStart.y, drawCurrent.y) * transform.scale,
                width: Math.abs(drawCurrent.x - drawStart.x) * transform.scale,
                height: Math.abs(drawCurrent.y - drawStart.y) * transform.scale,
                background: 'rgba(212, 107, 107, 0.2)',
                border: '1px dashed var(--accent-danger)',
                pointerEvents: 'none',
              }}
            />
          )}
        </div>

        {/* Interactive Watermark Overlay */}
        {!comparingOriginal && resolvedRect && logoSrc && (
          <div
            role="button"
            tabIndex={0}
            aria-label="Watermark placement — drag to move, use arrow keys to nudge"
            className={`logo-overlay-box ${logoFocused ? 'focused' : ''} ${
              item?.status === 'needs-review' ? 'needs-review' : ''
            } ${item?.plan?.locked ? 'locked' : ''}`}
            style={{
              left: transform.offsetX + resolvedRect.x * transform.scale,
              top: transform.offsetY + resolvedRect.y * transform.scale,
              width: Math.max(8, resolvedRect.w * transform.scale),
              height: Math.max(8, resolvedRect.h * transform.scale),
            }}
            onPointerDown={(e) => handleOverlayPointerDown(e, 'move')}
            onPointerMove={handleOverlayPointerMove}
            onPointerUp={handleOverlayPointerUp}
            onFocus={() => setLogoFocused(true)}
            onBlur={() => setLogoFocused(false)}
            onKeyDown={handleLogoKeyDown}
          >
            <img
              src={logoSrc}
              alt="Watermark preview"
              draggable={false}
              style={{
                width: '100%',
                height: '100%',
                objectFit: 'fill',
                opacity: effectiveOpacity,
                pointerEvents: 'none',
              }}
            />
            <div
              className="resize-handle"
              onPointerDown={(e) => handleOverlayPointerDown(e, 'resize')}
              title="Drag to resize proportionally"
            />
          </div>
        )}

        {/* Coordinates pill */}
        {resolvedRect && (
          <div
            className="tabular"
            style={{
              position: 'absolute',
              left: 12,
              bottom: 10,
              fontSize: 11,
              padding: '3px 7px',
              background: 'rgba(22, 23, 25, 0.82)',
              border: '1px solid var(--border-hairline)',
              borderRadius: 'var(--radius-sm)',
              color: 'var(--text-secondary)',
              pointerEvents: 'none',
            }}
          >
            {resolvedRect.w}×{resolvedRect.h} @ ({resolvedRect.x}, {resolvedRect.y}) · {Math.round(effectiveOpacity * 100)}%
          </div>
        )}
      </div>
    </div>
  );
};
