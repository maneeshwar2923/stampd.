<p align="center">
  <img src="resources/icon.svg" alt="stampd. logo" width="96" height="96" />
</p>

<h1 align="center">stampd<span style="color:#FF6430">.</span></h1>

<p align="center">
  <strong>Offline batch watermarking for property photography.</strong><br />
  Built for photographers who want untouched originals, sharp full-resolution exports, predictable placement, and zero cloud dependencies.
</p>

<p align="center">
  <img alt="Version" src="https://img.shields.io/badge/version-1.1.0-0055FF?style=flat-square" />
  <img alt="Platform" src="https://img.shields.io/badge/platform-Windows%20x64%20%7C%20macOS-16191B?style=flat-square" />
  <img alt="Offline First" src="https://img.shields.io/badge/offline-100%25%20local-FF6430?style=flat-square" />
  <img alt="License" src="https://img.shields.io/badge/license-MIT-2D353E?style=flat-square" />
</p>

---

## Why stampd.?

When you return from a shoot with hundreds of bedroom, kitchen, bathroom, corridor, and exterior photos, watermarking shouldn't mean uploading client files to a web service, losing subfolder structure, or re-doing placement one image at a time.

**stampd.** runs 100% locally after installation:
- **Zero cloud, zero telemetry, zero remote fonts** — no accounts, no paywalls, no image-count limits, and no external network requests on launch.
- **Multi-Property Queue** — open a parent folder containing dozens of properties (`edited\` vs `raw\`), skip `raw\` automatically, review one property while the previous exports in the background, or click **Export ready** to process the entire batch cleanly.
- **Originals stay untouched** — full-resolution copies are exported into a sibling folder (`<Source> — stampd`) preserving your exact subfolder hierarchy.
- **EXIF-accurate upright handling** — reads and applies all 8 EXIF orientation transforms once, resets exported orientation to `1`, and never double-rotates.
- **Independent orientation presets** — configure **Landscape**, **Portrait**, and **Square** separately with drag-and-drop sizing and placement.
- **Smart placement with honest fallbacks** — **Strict**, **Adaptive**, and **Intelligent** modes powered by linear luminance contrast, Sobel edge density, local variance, and multiscale saliency (plus manual exclusion zones and optional checksum-verified local ONNX models).
- **Color & metadata control** — Lanczos3 resizing, alpha-aware compositing, bit-exact sample preservation outside the watermark on lossless 8-bit sRGB PNG paths, ICC preservation, and `Preserve` / `Remove GPS` / `Strip descriptive` metadata policies.

---

## Quick workflow

1. **Take the Tour** — On first launch, a 7-step interactive guided tour highlights every button and control. Reopen it anytime from **Tour** in the top bar.
2. **Open a shoot folder** — Click **Open folder** or drop a folder onto the workspace. Subfolders are scanned recursively while skipping symlinks, loops, temporary files, and corrupt/unsupported files (reported individually).
3. **Set Landscape & Portrait placement visually** — Right after importing, the large **Placement Setup** dialog opens automatically:
   - Choose your logo (`PNG`, `WebP`, `SVG`, `JPEG`, or `TIFF` — transparent padding is trimmed automatically).
   - Drag the watermark with your mouse to place it and drag the blue corner handle to resize proportionally on **Landscape** and **Portrait** (plus **Square** when present).
   - Click **Apply & analyse all photos** to sort and score every photo automatically.
4. **Review flagged photos** — Filter by **Needs review**, drag/resize or nudge with arrow keys (`1 px`, or `Shift+Arrow` for `10 px`), draw **Exclusion** zones, hold **Original** to compare, lock manual edits, and press **Enter** to approve and advance.
5. **Export full-resolution copies** — Click **Export**, confirm the destination folder, output format (`Match source`, `JPEG 100 4:4:4`, `PNG`, `TIFF`, or `WebP lossless`), metadata policy, and collision handling.
6. **Move straight to the next shoot** — Once finished, the button changes to **`Export again`** (so you never accidentally export twice) and prompts you to **Close folder & open next**.

---

## Design system

- **Typography** (100% locally bundled, zero remote requests): **Clash Display** for wordmark and headings, **Montserrat** for controls, labels, and tabular numbers.
- **Colourway**:
  - Black `#16191B` (canvas & icon tile)
  - Blue `#0055FF` (primary actions, focus rings, anchors, selection)
  - Orange `#FF6430` (brand period dot, review warnings, update alerts)
  - Gray `#EEF4FD` (primary text & monogram)
- **App icon & favicon**: Bold geometric lowercase `s.` monogram generated from [resources/icon.svg](resources/icon.svg) into multi-resolution Windows `icon.ico`, macOS `icon.png`, and favicons via `node scripts/generate-icons.mjs`.

---

## Updating stampd.

### For someone who hasn't installed it yet
1. Open the repository's **Releases** page on GitHub.
2. Download the latest Windows installer (`stampd-<version>-win-x64.exe`).
3. Run it and choose your install folder. (Desktop & Start Menu shortcuts are created automatically.)
4. Once installed, **stampd.** runs completely offline.

### For someone who already has it installed
You **do not** need to uninstall the old version first:
- **In-app update (recommended):** Click **Updates** in the top bar. **stampd.** never phones home on launch — it only checks GitHub Releases when you click **Updates**. If a newer patch is published, it downloads the delta update (`.blockmap`) and changes the button to **Restart & update**. Click it to apply in place while keeping your saved presets and settings.
- **Manual in-place upgrade:** Downloading and running a newer `stampd-<version>-win-x64.exe` from GitHub Releases also upgrades cleanly over the existing install without losing your presets.

> **For maintainers publishing a release:** To automate GitHub Release builds (`latest.yml`, `.blockmap`, and installers), copy [docs/release-workflow.example.yml](docs/release-workflow.example.yml) into `.github/workflows/release.yml` on GitHub, bump `version` in `package.json` and `src/shared/brand.ts`, and push a matching tag (for example `git tag v1.0.2 && git push origin v1.0.2`).

---

## Development

### Prerequisites
- **Node.js** 20 or 22 LTS
- **npm** 10+
- **Windows x64** (NSIS packaging) or **macOS** (DMG packaging)

### Setup
```bash
git clone https://github.com/maneeshwar2923/stampd..git
cd stampd.
npm install
npm run build
npm run dev
```

### Scripts

| Script | Description |
| --- | --- |
| `npm run dev` | Build Electron bundles, start Vite, and launch the desktop app |
| `npm run build` | Build renderer (`dist/`) and main/preload/workers (`dist-electron/`) |
| `npm run typecheck` | Run strict TypeScript checks across renderer and Node/worker configs |
| `npm run lint` | Run ESLint across `src/`, `tests/`, and `scripts/` |
| `npm test` | Run Vitest unit tests (`tests/unit`) |
| `npm run test:integration` | Run real Sharp integration tests (`tests/integration`) |
| `npm run test:all` | Run all unit and integration tests |
| `npm run test:e2e` | Build and run Playwright Electron E2E tests |
| `npm run bench` | Run synthetic batch benchmark (`-- --count=500` for stress test) |
| `npm run dist:win` | Build Windows x64 NSIS installer, `.blockmap`, and `latest.yml` |
| `npm run dist:mac` | Build macOS DMG (run on macOS host/runner) |
| `npm run rebuild:native` | Rebuild `sharp` native addon for Electron |

---

## Presets & privacy

- Fresh installs include a single clean **`Default`** preset (Landscape `15%`, Portrait `20%`, Square `17%`, Bottom right, `3%` padding, `100%` opacity, Adaptive mode).
- Create, rename, duplicate, import, and export custom client presets locally as `.stampd-preset.json`. No client photographs or logos are bundled in this repository.
- Local manifests and JSON/CSV export reports store **relative paths** and hashed keys rather than full local directory paths.

## Limitations

- **macOS DMG**: Configured in `package.json` (`dist:mac`) but must be built and verified on macOS hardware.
- **Code signing**: Windows NSIS builds are currently unsigned (`signAndEditExecutable: false`). Windows SmartScreen may show an unrecognized-publisher prompt until signed with a certificate.
- **Semantic segmentation**: Optional local ONNX Runtime CPU adapter is built in; no model weights are bundled by default. Without a local model, analysis honestly reports **Texture and contrast only**.
- **Field validation**: Real property-shoot accuracy thresholds are documented as unverified until evaluated on your own shoots using [docs/field-evaluation-checklist.md](docs/field-evaluation-checklist.md).

## Documentation

- [Architecture notes](docs/architecture.md)
- [Preset JSON schema](docs/preset-schema.md)
- [Privacy & metadata policies](docs/privacy-and-metadata.md)
- [Optional models & licences](docs/models-and-licences.md)
- [Field evaluation checklist](docs/field-evaluation-checklist.md)
- [GitHub Actions release workflow template](docs/release-workflow.example.yml)
