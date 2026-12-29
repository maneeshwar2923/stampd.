# stampd.

Offline batch watermarking for property photography. Built with Electron, React, strict TypeScript, Vite, Sharp/libvips, Zustand, Zod, and `electron-builder`.

Display name: **stampd.** (renamed from working title `imprint`). Client presets such as **RoomAdda** are kept strictly separate from application branding. No client photographs or logos are bundled in this repository.

## Prerequisites

- **Node.js** 20 or 22 LTS (tested on v22.17.0)
- **npm** 10+
- **Windows x64** (primary NSIS packaging target) or **macOS** (for DMG builds)

## Quick start

```bash
npm install
npm run build
npm run dev
```

Every operation works 100% offline after installation, including first launch: no accounts, no telemetry, no remote fonts (`@fontsource/inter` is bundled locally), no external inference, and no runtime downloads.

## npm scripts

| Script | Purpose |
| --- | --- |
| `npm run dev` | Build Electron bundles, start Vite, and launch desktop app |
| `npm run build` | Build renderer (`dist/`) and Electron main/preload/workers (`dist-electron/`) |
| `npm run typecheck` | Run strict TypeScript checking across renderer and Node/worker projects |
| `npm run lint` | Run ESLint across `src/`, `tests/`, and `scripts/` |
| `npm test` | Run deterministic Vitest unit tests (`tests/unit`) |
| `npm run test:integration` | Run real Sharp integration tests (`tests/integration`) |
| `npm run test:all` | Run both unit and integration suites |
| `npm run test:e2e` | Build and run Playwright Electron offline desktop test |
| `npm run bench` | Run synthetic batch benchmark (`-- --count=500` for stress test) |
| `npm run dist:win` | Build Windows x64 NSIS installer into `release/` |
| `npm run dist:mac` | Build macOS DMG into `release/` (run on a Mac host/runner) |
| `npm run rebuild:native` | Rebuild `sharp` native addon for Electron if changing Electron major version |

## Loading the RoomAdda logo and reviewing your first batch

1. Launch **stampd.** and click **Open folder** (or drop a shoot folder onto the workspace).
2. Click **Choose logo** in the top bar and select your private `roomaddaa_logo.webp` (or any PNG/WebP/SVG/JPEG/TIFF mark). The inspector displays original canvas dimensions, measured alpha trim box, checkerboard/white/dark previews, and any quality warning.
3. Confirm the active preset is **Default** (editable starting defaults: Landscape 15%, Portrait 20%, Square 17%, Bottom right, 3% padding, 100% opacity, Adaptive mode). You can create, rename, duplicate, import, or export custom client presets locally via **Presets** in the top bar.
4. Right after importing a folder, the large **Placement Setup** dialog lets you drag and resize the watermark directly with your mouse on **Landscape** and **Portrait** previews (plus **Square** when present), then clicks **Apply & analyse all photos** to sort and apply placements automatically.
5. Click **Tour** in the top bar anytime for a step-by-step guided walkthrough of every button and control.
6. After exporting, the button changes to **Export again** and prompts you to **Close folder & open next** so you never accidentally export the same shoot twice.

## Current limitations

- **macOS DMG**: Configured in `package.json` (`dist:mac`) but must be built and tested on a macOS runner.
- **Code signing**: Windows NSIS is built unsigned (`signAndEditExecutable: false`). Provide your own signing credentials outside version control for distribution.
- **Semantic segmentation**: Optional local ONNX Runtime CPU adapter is implemented; no model weights or `onnxruntime-node` runtime are bundled by default.
- **16-bit TIFF/PNG**: High-bit-depth sources are detected and guarded against silent downconversion; TIFF export flags 16-to-8 conversion warnings.
- **Field validation**: Real property shoot accuracy is **unverified** in this repository because private client photographs are not included. See [field-evaluation-checklist.md](docs/field-evaluation-checklist.md).

## Documentation

- [Architecture notes](docs/architecture.md)
- [Preset JSON schema](docs/preset-schema.md)
- [Privacy & metadata policies](docs/privacy-and-metadata.md)
- [Optional models & licences](docs/models-and-licences.md)
- [Field evaluation checklist](docs/field-evaluation-checklist.md)
