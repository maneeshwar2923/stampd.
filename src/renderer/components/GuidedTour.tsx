import React, { useEffect, useState } from 'react';
import { X, ArrowLeft, ArrowRight, Check } from 'lucide-react';

interface TourStep {
  target?: string; // value of data-tour attribute
  title: string;
  body: string;
}

const TOUR_STEPS: TourStep[] = [
  {
    title: 'Welcome to stampd.',
    body: 'Offline batch watermarking for property shoots. Originals are never modified — full-resolution copies are exported into a separate folder with the exact same subfolders. Let’s take a quick 30-second tour of each button.',
  },
  {
    target: 'open-folder',
    title: '1. Open your shoot folder',
    body: 'Click Open folder (or drop any folder into the workspace). stampd. scans subfolders automatically and skips corrupt or unsupported files without stopping.',
  },
  {
    target: 'choose-logo',
    title: '2. Choose your watermark logo',
    body: 'Load a PNG, WebP, SVG, JPEG, or TIFF logo. Transparent borders are trimmed automatically so sizing matches the visible mark. Right after importing a folder, you can drag and resize the logo visually on both Landscape and Portrait previews.',
  },
  {
    target: 'presets',
    title: '3. Presets (your saved settings)',
    body: 'Save, rename, duplicate, import, or export reusable presets as JSON files — handy if you shoot for multiple clients with different logo sizes or corners.',
  },
  {
    target: 'analyse',
    title: '4. Analyse placement',
    body: 'Checks contrast, busy textures, and any exclusion zones you draw, then sorts each photo into Ready or Needs review. Strict stays fixed, Adaptive nudges slightly if a corner is busy, and Intelligent searches the whole frame.',
  },
  {
    target: 'inspector',
    title: '5. Right Inspector',
    body: 'Fine-tune Landscape, Portrait, and Square independently. Use the 3×3 anchor grid, width/padding/opacity sliders, Lock placement, Exclusion rectangles, or click Quick setup anytime to drag & resize again.',
  },
  {
    target: 'export',
    title: '6. Export copies',
    body: 'Opens a preflight summary showing output folder, format (Match source, JPEG 100 4:4:4, PNG, TIFF, or WebP lossless), privacy metadata policy (Preserve / Remove GPS / Strip descriptive), and collision checks. After exporting you can open your next folder in one click.',
  },
];

interface GuidedTourProps {
  onClose: () => void;
}

export const TOUR_STORAGE_KEY = 'stampd_tour_done_v1';

export const GuidedTour: React.FC<GuidedTourProps> = ({ onClose }) => {
  const [stepIdx, setStepIdx] = useState(0);
  const [rect, setRect] = useState<DOMRect | null>(null);

  const step = TOUR_STEPS[stepIdx]!;
  const isLast = stepIdx === TOUR_STEPS.length - 1;

  useEffect(() => {
    const updateRect = () => {
      if (!step.target) {
        setRect(null);
        return;
      }
      const el = document.querySelector(`[data-tour="${step.target}"]`);
      if (el) {
        setRect(el.getBoundingClientRect());
      } else {
        setRect(null);
      }
    };
    updateRect();
    window.addEventListener('resize', updateRect);
    return () => window.removeEventListener('resize', updateRect);
  }, [step.target]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        finish();
      } else if (e.key === 'ArrowRight' || e.key === 'Enter') {
        e.preventDefault();
        if (isLast) finish();
        else setStepIdx((i) => Math.min(TOUR_STEPS.length - 1, i + 1));
      } else if (e.key === 'ArrowLeft') {
        e.preventDefault();
        setStepIdx((i) => Math.max(0, i - 1));
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });

  const finish = () => {
    try {
      localStorage.setItem(TOUR_STORAGE_KEY, '1');
    } catch {
      // Ignore storage errors
    }
    onClose();
  };

  // Position tooltip neatly near spotlight without leaving the viewport
  const cardStyle: React.CSSProperties = (() => {
    if (!rect) {
      return {
        position: 'fixed',
        top: '50%',
        left: '50%',
        transform: 'translate(-50%, -50%)',
      };
    }
    const cardW = 360;
    const vw = window.innerWidth;
    const vh = window.innerHeight;

    // Place left of tall inspector panel; below topbar items
    if (step.target === 'inspector') {
      return {
        position: 'fixed',
        top: Math.max(64, Math.min(vh - 240, rect.top + 48)),
        left: Math.max(16, rect.left - cardW - 18),
      };
    }

    const left = Math.max(16, Math.min(vw - cardW - 16, rect.left));
    const top = Math.min(vh - 220, rect.bottom + 14);
    return { position: 'fixed', top, left };
  })();

  return (
    <div className="tour-overlay" role="dialog" aria-modal="true" aria-label="Guided tour">
      {rect && (
        <div
          className="tour-spotlight"
          style={{
            left: rect.left - 4,
            top: rect.top - 4,
            width: rect.width + 8,
            height: rect.height + 8,
          }}
        />
      )}

      <div className="tour-card" style={cardStyle}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 8 }}>
          <span style={{ fontSize: 11, color: 'var(--accent-sage)', fontWeight: 600, textTransform: 'uppercase', letterSpacing: '0.06em' }}>
            Guided tour · {stepIdx + 1} / {TOUR_STEPS.length}
          </span>
          <button type="button" className="btn-icon btn-ghost" aria-label="Close tour" onClick={finish}>
            <X size={14} />
          </button>
        </div>
        <h2 style={{ margin: '0 0 6px', fontSize: 19, fontWeight: 600, fontFamily: 'var(--font-display)' }}>{step.title}</h2>
        <p style={{ margin: '0 0 14px', fontSize: 12.5, color: 'var(--text-secondary)', lineHeight: 1.55 }}>
          {step.body}
        </p>

        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
          <button type="button" className="btn btn-sm btn-ghost" onClick={finish}>
            Skip tour
          </button>
          <div style={{ display: 'flex', gap: 6 }}>
            {stepIdx > 0 && (
              <button type="button" className="btn btn-sm" onClick={() => setStepIdx(stepIdx - 1)}>
                <ArrowLeft size={13} />
                <span>Back</span>
              </button>
            )}
            <button
              type="button"
              className="btn btn-sm btn-primary"
              onClick={() => (isLast ? finish() : setStepIdx(stepIdx + 1))}
            >
              {isLast ? <Check size={13} /> : null}
              <span>{isLast ? 'Got it' : 'Next'}</span>
              {!isLast ? <ArrowRight size={13} /> : null}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
