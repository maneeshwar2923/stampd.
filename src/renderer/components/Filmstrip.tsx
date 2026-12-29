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
  const setFilter = useAppStore((s) => s.setFilter);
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

  // Reset horizontal scroll whenever filtering shrinks the list so tiles never scroll out of view
  useEffect(() => {
    const el = scrollRef.current;
    if (!el) return;
    const maxScroll = Math.max(0, items.length * TILE_STRIDE + 16 - viewportWidth);
    if (scrollLeft > maxScroll) {
      el.scrollLeft = 0;
      setScrollLeft(0);
    }
  }, [items.length, viewportWidth, scrollLeft]);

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

  const readyCount = allItems.filter((i) => !i.excluded && (i.status === 'ready' || i.status === 'manual')).length;
  const reviewCount = allItems.filter((i) => !i.excluded && i.status === 'needs-review').length;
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
        <div className="tabular" style={{ display: 'flex', gap: 10, alignItems: 'center' }}>
          <button type="button" className="status-link" onClick={() => setFilter('all')}>
            {allItems.length} total
          </button>
          <button type="button" className="status-link" style={{ color: '#5c94ff' }} onClick={() => setFilter('ready')}>
            {readyCount} ready
          </button>
          {reviewCount > 0 && (
            <button
              type="button"
              className="status-link"
              style={{ color: 'var(--lukit-orange)', fontWeight: 600 }}
              onClick={() => setFilter('needs-review')}
            >
              {reviewCount} review
            </button>
          )}
          {excludedCount > 0 && (
            <button type="button" className="status-link" onClick={() => setFilter('excluded')}>
              {excludedCount} excluded
            </button>
          )}
          {unsupportedCount > 0 && (
            <button
              type="button"
              className="status-link"
              style={{ color: 'var(--accent-danger)' }}
              onClick={() => setFilter('unsupported')}
            >
              {unsupportedCount} unsupported
            </button>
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
            const badge = item.excluded
              ? { cls: 'excluded', label: 'EXCL' }
              : item.status === 'failed' || item.exportStatus === 'failed'
                ? { cls: 'failed', label: 'FAIL' }
                : item.status === 'unsupported'
                  ? { cls: 'unsupported', label: 'ERR' }
                  : item.status === 'needs-review'
                    ? { cls: 'needs-review', label: 'REVIEW' }
                    : item.status === 'manual'
                      ? { cls: 'manual', label: 'EDIT' }
                      : item.status === 'ready'
                        ? { cls: 'ready', label: '' }
                        : null;

            return (
              <button
                key={item.id}
                type="button"
                className={`thumb-tile ${isActive ? 'active' : ''} ${isSelected ? 'selected' : ''} ${
                  !item.excluded && item.status === 'needs-review' ? 'is-review' : ''
                }`}
                style={{ left: 8 + idx * TILE_STRIDE }}
                onClick={(e) => toggleSelectItem(item.id, e.ctrlKey || e.metaKey || e.shiftKey)}
                title={`${item.relativePath} — ${item.excluded ? 'excluded' : item.status}${
                  item.plan?.reasons?.length ? `: ${item.plan.reasons[0]}` : ''
                }`}
                aria-label={`${item.fileName}, ${item.orientation}, ${item.excluded ? 'excluded' : item.status}`}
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
                {badge && badge.label ? (
                  <span className={`thumb-badge ${badge.cls}`}>{badge.label}</span>
                ) : badge ? (
                  <span className={`thumb-dot ${badge.cls}`} />
                ) : null}
              </button>
            );
          })}
        </div>
      </div>
    </section>
  );
};
