import React from 'react';
import {
  FolderOpen,
  Image as ImageIcon,
  Download,
  Play,
  SlidersHorizontal,
  PanelLeft,
  X,
  HelpCircle,
  CheckCircle2,
} from 'lucide-react';
import { useAppStore } from '../store/useAppStore';

interface TopBarProps {
  onOpenSource: () => void;
  onChooseLogo: () => void;
  onAnalyse: () => void;
  onCancel: () => void;
}

export const TopBar: React.FC<TopBarProps> = ({
  onOpenSource,
  onChooseLogo,
  onAnalyse,
  onCancel,
}) => {
  const source = useAppStore((s) => s.source);
  const presets = useAppStore((s) => s.presets);
  const activePresetId = useAppStore((s) => s.activePresetId);
  const setPresets = useAppStore((s) => s.setPresets);
  const phase = useAppStore((s) => s.phase);
  const treeCollapsed = useAppStore((s) => s.treeCollapsed);
  const setTreeCollapsed = useAppStore((s) => s.setTreeCollapsed);
  const setShowExportModal = useAppStore((s) => s.setShowExportModal);
  const setShowPresetModal = useAppStore((s) => s.setShowPresetModal);
  const setShowTutorial = useAppStore((s) => s.setShowTutorial);
  const lastExportResult = useAppStore((s) => s.lastExportResult);
  const items = useAppStore((s) => s.items);
  const logos = useAppStore((s) => s.logos);

  const [updateMsg, setUpdateMsg] = React.useState<{
    state: string;
    message: string;
  } | null>(null);

  React.useEffect(() => {
    const unsub = window.stampd.onUpdateStatus((ev) => {
      setUpdateMsg({ state: ev.state, message: ev.message });
    });
    return unsub;
  }, []);

  const handleUpdateClick = async () => {
    if (updateMsg?.state === 'available') {
      await window.stampd.downloadUpdate();
    } else if (updateMsg?.state === 'downloaded') {
      await window.stampd.installUpdate();
    } else {
      await window.stampd.checkForUpdates();
    }
  };

  const isBusy = phase === 'scanning' || phase === 'analysing' || phase === 'exporting';
  const hasItems = items.some((i) => i.status !== 'unsupported');
  const hasLogo = Object.keys(logos).length > 0;
  const reviewCount = items.filter((i) => i.status === 'needs-review').length;
  const exportedCount = lastExportResult?.exported ?? 0;

  const handlePresetChange = async (e: React.ChangeEvent<HTMLSelectElement>) => {
    const id = e.target.value;
    await window.stampd.setActivePreset(id);
    setPresets(presets, id);
  };

  return (
    <header className="topbar" role="banner">
      <div className="topbar-left">
        <button
          type="button"
          className={`btn-icon btn-ghost ${!treeCollapsed ? 'active' : ''}`}
          aria-label="Toggle folder tree"
          title="Toggle folder tree"
          onClick={() => setTreeCollapsed(!treeCollapsed)}
        >
          <PanelLeft size={15} />
        </button>
        <span
          style={{
            display: 'inline-flex',
            alignItems: 'center',
            gap: 7,
            marginRight: 6,
            userSelect: 'none',
          }}
          aria-label="stampd."
        >
          <img
            src="./favicon.svg"
            alt=""
            width={24}
            height={24}
            style={{ display: 'block', borderRadius: 6 }}
          />
          <span className="brand-wordmark" style={{ marginRight: 0 }}>
            stampd<span style={{ color: 'var(--lukit-orange)' }}>.</span>
          </span>
        </span>
        <button
          type="button"
          className="btn btn-sm"
          data-tour="open-folder"
          onClick={onOpenSource}
          disabled={isBusy}
          title="Open a shoot folder containing photos"
        >
          <FolderOpen size={14} />
          <span>{source ? source.name : 'Open folder'}</span>
        </button>
        <button
          type="button"
          className="btn btn-sm"
          data-tour="choose-logo"
          onClick={onChooseLogo}
          disabled={isBusy}
          title="Select your watermark logo (PNG, WebP, SVG, JPEG, TIFF)"
        >
          <ImageIcon size={14} />
          <span>{hasLogo ? 'Change logo' : 'Choose logo'}</span>
        </button>
      </div>

      <div className="topbar-center" data-tour="presets">
        <label htmlFor="preset-select" className="control-label">
          Preset
        </label>
        <select
          id="preset-select"
          className="control-select"
          value={activePresetId}
          onChange={handlePresetChange}
          aria-label="Active preset"
        >
          {presets.map((p) => (
            <option key={p.id} value={p.id}>
              {p.name}
            </option>
          ))}
        </select>
        <button
          type="button"
          className="btn-icon btn-ghost"
          aria-label="Manage presets"
          title="Manage presets (save, rename, import, export)"
          onClick={() => setShowPresetModal(true)}
        >
          <SlidersHorizontal size={14} />
        </button>
      </div>

      <div className="topbar-right">
        {exportedCount > 0 && !isBusy && (
          <span className="badge badge-sage tabular" title="Already exported">
            <CheckCircle2 size={11} />
            {exportedCount} exported
          </span>
        )}
        {reviewCount > 0 && (
          <span className="badge badge-amber tabular" title="Photos needing review">
            {reviewCount} review
          </span>
        )}
        <button
          type="button"
          className="btn btn-sm btn-ghost"
          aria-label="Start guided tour"
          title="Step-by-step guided tour of every button"
          onClick={() => setShowTutorial(true)}
        >
          <HelpCircle size={14} />
          <span>Tour</span>
        </button>
        <button
          type="button"
          className={`btn btn-sm ${updateMsg?.state === 'available' || updateMsg?.state === 'downloaded' ? 'btn-amber' : 'btn-ghost'}`}
          title={updateMsg?.message ?? 'Check GitHub Releases for app updates (only connects when clicked)'}
          onClick={handleUpdateClick}
        >
          <span>
            {updateMsg?.state === 'downloaded'
              ? 'Restart & update'
              : updateMsg?.state === 'available'
                ? 'Download update'
                : updateMsg?.state === 'checking'
                  ? 'Checking…'
                  : 'Updates'}
          </span>
        </button>
        {isBusy ? (
          <button type="button" className="btn btn-sm" onClick={onCancel}>
            <X size={14} />
            <span>Cancel</span>
          </button>
        ) : (
          <button
            type="button"
            className="btn btn-sm"
            data-tour="analyse"
            onClick={onAnalyse}
            disabled={!hasItems || !hasLogo}
            title={!hasLogo ? 'Choose a watermark logo first' : 'Analyse placement for all unlocked frames'}
          >
            <Play size={13} />
            <span>Analyse</span>
          </button>
        )}
        <button
          type="button"
          className={`btn btn-sm ${exportedCount > 0 ? '' : 'btn-primary'}`}
          data-tour="export"
          onClick={() => setShowExportModal(true)}
          disabled={!hasItems}
          title="Preflight and export full-resolution watermarked copies"
        >
          <Download size={14} />
          <span>{exportedCount > 0 ? 'Export again' : 'Export'}</span>
        </button>
      </div>
    </header>
  );
};
