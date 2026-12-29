import React, { useMemo } from 'react';
import { Folder, FolderOpen, Check, Layers, Download } from 'lucide-react';
import { useAppStore } from '../store/useAppStore';

interface FolderTreeProps {
  onExportAllReady?: () => void;
}

export const FolderTree: React.FC<FolderTreeProps> = ({ onExportAllReady }) => {
  const items = useAppStore((s) => s.items);
  const source = useAppStore((s) => s.source);
  const activeFolder = useAppStore((s) => s.activeFolder);
  const setActiveFolder = useAppStore((s) => s.setActiveFolder);
  const treeCollapsed = useAppStore((s) => s.treeCollapsed);

  const queueMode = useAppStore((s) => s.queueMode);
  const propertyNames = useAppStore((s) => s.propertyNames);
  const activeProperty = useAppStore((s) => s.activeProperty);
  const setActiveProperty = useAppStore((s) => s.setActiveProperty);
  const excludedProperties = useAppStore((s) => s.excludedProperties);
  const togglePropertyExcluded = useAppStore((s) => s.togglePropertyExcluded);

  const properties = useMemo(() => {
    if (!queueMode) return [];
    const byName = new Map<
      string,
      {
        name: string;
        total: number;
        ready: number;
        review: number;
        exported: number;
        exporting: number;
        failed: number;
      }
    >();

    // Seed all known property names (even empty ones) in alphabetical order
    for (const pName of propertyNames) {
      byName.set(pName, {
        name: pName,
        total: 0,
        ready: 0,
        review: 0,
        exported: 0,
        exporting: 0,
        failed: 0,
      });
    }

    for (const item of items) {
      const key = item.propertyName || '(root)';
      let entry = byName.get(key);
      if (!entry) {
        entry = {
          name: key,
          total: 0,
          ready: 0,
          review: 0,
          exported: 0,
          exporting: 0,
          failed: 0,
        };
        byName.set(key, entry);
      }
      if (item.status === 'unsupported') continue;
      entry.total++;
      if (item.excluded) continue;
      if (item.exportStatus === 'exported') entry.exported++;
      if (item.exportStatus === 'exporting' || item.exportStatus === 'queued') entry.exporting++;
      if (item.exportStatus === 'failed') entry.failed++;
      if (item.status === 'needs-review') entry.review++;
      else if (item.status === 'ready' || item.status === 'manual') entry.ready++;
    }

    return Array.from(byName.values()).sort((a, b) => a.name.localeCompare(b.name));
  }, [queueMode, propertyNames, items]);

  const folders = useMemo(() => {
    if (queueMode) return [];
    const counts = new Map<string, number>();
    for (const item of items) {
      if (!item.folderPath) continue;
      const parts = item.folderPath.split('/');
      let cur = '';
      for (const part of parts) {
        cur = cur ? `${cur}/${part}` : part;
        counts.set(cur, (counts.get(cur) ?? 0) + 1);
      }
    }
    return Array.from(counts.entries())
      .map(([path, count]) => ({
        path,
        name: path.split('/').pop() ?? path,
        depth: path.split('/').length - 1,
        count,
      }))
      .sort((a, b) => a.path.localeCompare(b.path));
  }, [queueMode, items]);

  if (treeCollapsed) {
    return <aside className="folder-tree collapsed" aria-hidden="true" />;
  }

  // === Property Queue mode ===
  if (queueMode) {
    const doneProps = properties.filter(
      (p) => p.total > 0 && p.exported === p.total,
    ).length;
    const readyPropsCount = properties.filter(
      (p) =>
        !excludedProperties.includes(p.name) &&
        p.total > 0 &&
        p.ready > 0 &&
        p.exported < p.total,
    ).length;

    return (
      <aside className="folder-tree" aria-label="Property queue">
        <div className="panel-header">
          <span style={{ display: 'flex', alignItems: 'center', gap: 5 }}>
            <Layers size={12} />
            Properties
          </span>
          <span className="tabular">
            {doneProps}/{properties.length}
          </span>
        </div>

        <div className="tree-scroll">
          <button
            type="button"
            className={`tree-item ${activeProperty === '' ? 'active' : ''}`}
            onClick={() => setActiveProperty('')}
          >
            <span className="tree-item-label">
              <FolderOpen size={14} />
              <span>All properties</span>
            </span>
            <span className="tree-item-count">{items.length}</span>
          </button>

          <div style={{ height: 6 }} />

          {properties.map((prop) => {
            const isExcluded = excludedProperties.includes(prop.name);
            const isActive = activeProperty === prop.name;
            const isDone = prop.total > 0 && prop.exported >= prop.total;
            const isExporting = prop.exporting > 0;
            const exportPct = prop.total > 0 ? Math.round((prop.exported / prop.total) * 100) : 0;

            return (
              <div
                key={prop.name}
                className={`queue-row ${isActive ? 'active' : ''} ${isExcluded ? 'is-muted' : ''}`}
                title={`${prop.name} — ${prop.total} photo(s)`}
              >
                <input
                  type="checkbox"
                  checked={!isExcluded}
                  onChange={() => togglePropertyExcluded(prop.name)}
                  aria-label={`Include ${prop.name}`}
                  style={{ flexShrink: 0, cursor: 'pointer' }}
                />
                <button
                  type="button"
                  className="queue-row-btn"
                  onClick={() => setActiveProperty(prop.name)}
                >
                  <span className="queue-row-name">{prop.name}</span>
                  {isExporting ? (
                    <span className="queue-pill exporting tabular">
                      {prop.exported}/{prop.total}
                    </span>
                  ) : isDone ? (
                    <span className="queue-pill done">
                      <Check size={10} />
                      Done
                    </span>
                  ) : prop.review > 0 ? (
                    <span className="queue-pill review tabular">
                      {prop.review} rev
                    </span>
                  ) : prop.ready > 0 ? (
                    <span className="queue-pill ready tabular">
                      {prop.ready} rdy
                    </span>
                  ) : (
                    <span className="tree-item-count">{prop.total}</span>
                  )}
                </button>
                {isExporting && (
                  <div className="queue-progress-line">
                    <div style={{ width: `${exportPct}%` }} />
                  </div>
                )}
              </div>
            );
          })}
        </div>

        {onExportAllReady && (
          <div className="queue-footer">
            <button
              type="button"
              className="btn btn-sm btn-primary"
              style={{ width: '100%' }}
              disabled={readyPropsCount === 0}
              onClick={onExportAllReady}
            >
              <Download size={13} />
              <span>
                Export ready ({readyPropsCount})
              </span>
            </button>
          </div>
        )}
      </aside>
    );
  }

  // === Standard Single Shoot folder tree ===
  return (
    <aside className="folder-tree" aria-label="Folder navigation">
      <div className="panel-header">
        <span>Folders</span>
        <span className="tabular">{folders.length}</span>
      </div>
      <div className="tree-scroll">
        <button
          type="button"
          className={`tree-item ${activeFolder === '' ? 'active' : ''}`}
          onClick={() => setActiveFolder('')}
        >
          <span className="tree-item-label">
            <FolderOpen size={14} />
            <span>{source ? source.name : 'All photos'}</span>
          </span>
          <span className="tree-item-count">{items.length}</span>
        </button>

        {folders.map((f) => (
          <button
            key={f.path}
            type="button"
            className={`tree-item ${activeFolder === f.path ? 'active' : ''}`}
            style={{ paddingLeft: 12 + f.depth * 14 }}
            onClick={() => setActiveFolder(f.path)}
            title={f.path}
          >
            <span className="tree-item-label">
              <Folder size={13} />
              <span>{f.name}</span>
            </span>
            <span className="tree-item-count">{f.count}</span>
          </button>
        ))}

        {source && folders.length === 0 && (
          <div style={{ padding: '10px 8px', color: 'var(--text-muted)', fontSize: 12 }}>
            No subfolders detected.
          </div>
        )}
      </div>
    </aside>
  );
};
