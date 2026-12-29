import React, { useEffect, useState } from 'react';
import { Lock, AlertTriangle, Check } from 'lucide-react';
import { useAppStore } from '../store/useAppStore';
import type { PhotoItem } from '../../shared/types';

interface GridViewProps {
  items: PhotoItem[];
  onOpenSingle: (id: string) => void;
}

export const GridView: React.FC<GridViewProps> = ({ items, onOpenSingle }) => {
  const activeItemId = useAppStore((s) => s.activeItemId);
  const selectedItemIds = useAppStore((s) => s.selectedItemIds);
  const toggleSelectItem = useAppStore((s) => s.toggleSelectItem);
  const [thumbs, setThumbs] = useState<Record<string, string>>({});

  useEffect(() => {
    let cancelled = false;
    const toLoad = items.slice(0, 120);
    for (const item of toLoad) {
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
  }, [items]); // eslint-disable-line react-hooks/exhaustive-deps

  if (items.length === 0) {
    return (
      <div className="empty-dropzone">
        <p className="empty-sub">No photographs match the current filter.</p>
      </div>
    );
  }

  return (
    <div className="grid-scroll">
      <div className="photo-grid" role="list">
        {items.map((item) => {
          const isActive = item.id === activeItemId;
          const isSelected = selectedItemIds.includes(item.id);
          const src = thumbs[item.id];
          const isReview = !item.excluded && item.status === 'needs-review';
          const statusBadge = item.excluded
            ? { cls: 'excluded', label: 'Excluded' }
            : item.status === 'failed' || item.exportStatus === 'failed'
              ? { cls: 'failed', label: 'Failed' }
              : item.status === 'unsupported'
                ? { cls: 'unsupported', label: 'Unsupported' }
                : isReview
                  ? { cls: 'needs-review', label: 'Review' }
                  : item.status === 'manual'
                    ? { cls: 'manual', label: 'Manual' }
                    : item.status === 'ready'
                      ? { cls: 'ready', label: 'Ready' }
                      : null;

          return (
            <div
              key={item.id}
              role="listitem"
              className={`grid-card ${isActive || isSelected ? 'active' : ''} ${isReview ? 'is-review' : ''}`}
              onClick={(e) => toggleSelectItem(item.id, e.ctrlKey || e.metaKey || e.shiftKey)}
              onDoubleClick={() => onOpenSingle(item.id)}
              title={item.relativePath}
            >
              <div className="grid-card-thumb">
                {src ? (
                  <img src={src} alt={item.fileName} loading="lazy" />
                ) : (
                  <span style={{ fontSize: 11, color: 'var(--text-muted)', padding: 8, textAlign: 'center' }}>
                    {item.status === 'unsupported' ? item.errorMessage ?? 'Unsupported' : 'Loading…'}
                  </span>
                )}
                {statusBadge && (
                  <span className={`thumb-badge ${statusBadge.cls}`} style={{ top: 6, left: 6, fontSize: 10, padding: '2px 6px' }}>
                    {statusBadge.label}
                  </span>
                )}
              </div>
              <div className="grid-card-meta">
                <div className="grid-card-name" title={item.fileName}>
                  {item.fileName}
                </div>
                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', fontSize: 11, color: 'var(--text-muted)' }}>
                  <span className="tabular">
                    {item.uprightWidth > 0 ? `${item.uprightWidth}×${item.uprightHeight}` : item.extension}
                  </span>
                  <span style={{ display: 'flex', alignItems: 'center', gap: 4 }}>
                    {item.plan?.locked && <Lock size={11} />}
                    {item.status === 'ready' && !item.excluded && <Check size={11} color="var(--accent-sage)" />}
                    {isReview && <AlertTriangle size={11} color="var(--accent-amber)" />}
                  </span>
                </div>
                {isReview && (item.plan?.reasons?.[0] || item.outdatedReason) && (
                  <div style={{ fontSize: 10.5, color: 'var(--lukit-orange)', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                    {item.plan?.reasons?.[0] ?? item.outdatedReason}
                  </div>
                )}
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
};
