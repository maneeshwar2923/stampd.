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
          return (
            <div
              key={item.id}
              role="listitem"
              className={`grid-card ${isActive || isSelected ? 'active' : ''}`}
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
                    {item.status === 'ready' && <Check size={11} color="var(--accent-sage)" />}
                    {item.status === 'needs-review' && <AlertTriangle size={11} color="var(--accent-amber)" />}
                    {item.excluded && <span style={{ color: 'var(--accent-danger)' }}>excl</span>}
                  </span>
                </div>
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
};
