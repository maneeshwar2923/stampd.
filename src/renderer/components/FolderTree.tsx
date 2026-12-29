import React, { useMemo } from 'react';
import { Folder, FolderOpen } from 'lucide-react';
import { useAppStore } from '../store/useAppStore';

export const FolderTree: React.FC = () => {
  const items = useAppStore((s) => s.items);
  const source = useAppStore((s) => s.source);
  const activeFolder = useAppStore((s) => s.activeFolder);
  const setActiveFolder = useAppStore((s) => s.setActiveFolder);
  const treeCollapsed = useAppStore((s) => s.treeCollapsed);

  const folders = useMemo(() => {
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
  }, [items]);

  if (treeCollapsed) {
    return <aside className="folder-tree collapsed" aria-hidden="true" />;
  }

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
