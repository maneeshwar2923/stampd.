import React, { useEffect, useRef, useState } from 'react';
import { useAppStore } from '../store/useAppStore';
import type { PhotoItem } from '../../shared/types';

const TILE_W = 96;
const TILE_GAP = 8;
const TILE_STRIDE = TILE_W + TILE_GAP;

interface FilmstripProps {
  items: PhotoItem[];
}

export const Filmstrip: React.FC<FilmstripProps> = ({ items }) => {
  const scrollRef = useRef<HTMLDivElement>(null);
  const [scrollLeft, setScrollLeft] = useState(0);
  const [viewportWidth, setViewportWidth] = useState(1000);
  const [thumbs, setThumbs] = useState<Record<string, string>>({});

  const activeItemId = useAppStore((s) => s.activeItemId);
  const selectedItemIds = useAppStore((s) => s.selectedItemIds);
  const toggleSelectItem = useAppStore((s) => s.toggleSelectItem);
  const phase = useAppStore((s) => s.phase);
  const statusMessage = useAppStore((s) => s.statusMessage);
  const progressCurrent = useAppStore((s) => s.progressCurrent);
  const progressTotal = useAppStore((s) => s.progressTotal);
  const allItems = useAppStore((s) => s.items);

  useEffect(() => {
    const el = scrollRef.current;
    if (!el) return;
    const obs = new ResizeObserver((entries) => {
      const w = entries[0]?.contentRect.width;
      if (w) setViewportWidth(w);
    });
    obs.observe(el);
    return () => obs.disconnect();
  }, []);

  const startIdx = Math.max(0, Math.floor(scrollLeft / TILE_STRIDE) - 4);
  const endIdx = Math.min(items.length, Math.ceil((scrollLeft + viewportWidth) / TILE_STRIDE) + 4);
  const visible = items.slice(startIdx, endIdx);

  // Lazy load thumbnails only for visible virtualized window
  useEffect(() => {
    let cancelled = false;
    for (const item of visible) {
      if (item.status === 'unsupported' || thumbs[item.id]) continue;
      window.stampd.getPreview(item.id, 'thumbnail').then((res) => {
        if (!cancelled && res?.dataUrl) {
          setThumbs((prev) => ({ ...prev, [item.id]: res.dataUrl }));
        }
      });
    }
    return () => {
      cancelled = true;
    };
  }, [startIdx, endIdx, items]); // eslint-disable-line react-hooks/exhaustive-deps

  const readyCount = allItems.filter((i) => i.status === 'ready' || i.status === 'manual').length;
  const reviewCount = allItems.filter((i) => i.status === 'needs-review').length;
  const excludedCount = allItems.filter((i) => i.excluded).length;
  const unsupportedCount = allItems.filter((i) => i.status === 'unsupported').length;

  const isBusy = phase === 'scanning' || phase === 'analysing' || phase === 'exporting';
  const pct = progressTotal > 0 ? Math.min(100, Math.round((progressCurrent / progressTotal) * 100)) : 0;

  return (
    <section className="filmstrip-wrap" aria-label="Filmstrip and status">
      <div className="filmstrip-status">
        <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
          <span>{statusMessage}</span>
          {isBusy && progressTotal > 0 && (
            <div style={{ width: 120 }} className="progress-track" aria-label={`Progress ${pct}%`}>
              <div className="progress-fill" style={{ width: `${pct}%` }} />
            </div>
          )}
        </div>
        <div className="tabular" style={{ display: 'flex', gap: 12 }}>
          <span>{allItems.length} total</span>
          <span style={{ color: 'var(--accent-sage)' }}>{readyCount} ready</span>
          {reviewCount > 0 && <span style={{ color: 'var(--accent-amber)' }}>{reviewCount} review</span>}
          {excludedCount > 0 && <span>{excludedCount} excluded</span>}
          {unsupportedCount > 0 && (
            <span style={{ color: 'var(--accent-danger)' }}>{unsupportedCount} unsupported</span>
          )}
        </div>
      </div>

      <div
        ref={scrollRef}
        className="filmstrip-scroll"
        onScroll={(e) => setScrollLeft(e.currentTarget.scrollLeft)}
      >
        <div className="filmstrip-inner" style={{ width: Math.max(viewportWidth, items.length * TILE_STRIDE + 16) }}>
          {visible.map((item, offset) => {
            const idx = startIdx + offset;
            const isActive = item.id === activeItemId;
            const isSelected = selectedItemIds.includes(item.id);
            const src = thumbs[item.id];
            const dotClass = item.excluded
              ? 'excluded'
              : item.status === 'failed'
                ? 'failed'
                : item.status === 'unsupported'
                  ? 'unsupported'
                  : item.status === 'manual'
                    ? 'manual'
                    : item.status === 'needs-review'
                      ? 'needs-review'
                      : item.status === 'ready'
                        ? 'ready'
                        : '';

            return (
              <button
                key={item.id}
                type="button"
                className={`thumb-tile ${isActive ? 'active' : ''} ${isSelected ? 'selected' : ''}`}
                style={{ left: 8 + idx * TILE_STRIDE }}
                onClick={(e) => toggleSelectItem(item.id, e.ctrlKey || e.metaKey || e.shiftKey)}
                title={`${item.relativePath} — ${item.status}`}
                aria-label={`${item.fileName}, ${item.orientation}, ${item.status}`}
              >
                {src ? (
                  <img src={src} alt={item.fileName} draggable={false} />
                ) : (
                  <div
                    style={{
                      width: '100%',
                      height: '100%',
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                      fontSize: 10,
                      color: 'var(--text-muted)',
                      padding: 4,
                      textAlign: 'center',
                    }}
                  >
                    {item.status === 'unsupported' ? 'Unsupported' : item.fileName.slice(0, 10)}
                  </div>
                )}
                {dotClass && <span className={`thumb-dot ${dotClass}`} />}
              </button>
            );
          })}
        </div>
      </div>
    </section>
  );
};
