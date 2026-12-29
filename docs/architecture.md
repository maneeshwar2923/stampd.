# Architecture notes

## Process model

- **Main process (`src/main/`)**: Owns Electron window lifecycle, native dialogs, canonical path validation, opaque ID registries, local preset/manifest JSON storage, bounded thumbnail LRU cache, and worker orchestration.
- **Preload bridge (`src/preload/index.ts`)**: Exposes a narrow typed `window.stampd` API via `contextBridge` with `contextIsolation: true`, `sandbox: true`, and `nodeIntegration: false`.
- **Renderer (`src/renderer/`)**: Quiet dark-graphite workspace (`#161719` canvas, `#202124` inspector) using React 18, Zustand, and locally bundled Inter fonts. Holds no filesystem paths and no full-resolution image buffers.
- **Workers (`src/workers/`)**:
  - `scanWorker.ts`: Recursive directory walk skipping symlinks, junctions, loops, selected logo files, and temporary files. Magic-byte format detection and upright EXIF dimension inspection.
  - `analysisWorker.ts`: Builds upright sRGB 1280 px proxy, extracts luminance/Sobel/variance/saliency integral images, applies manual exclusions and optional ONNX segmentation masks, and runs pure deterministic `planPlacement`.
  - `exportWorker.ts`: Full-resolution export reading original files afresh, applying Lanczos3 resize + single opacity multiply, exact straight-alpha compositing on supported lossless sRGB paths, metadata policy enforcement, decode verification, and atomic no-clobber publish.

## Security posture

- Restrictive Content Security Policy in `index.html`: `default-src 'self'`, `script-src 'self'`, `img-src 'self' data: blob:`, `connect-src 'self'`, `object-src 'none'`.
- `session.defaultSession.webRequest.onBeforeRequest` cancels any remote `http://` / `https://` requests in production builds.
- `will-navigate` and `setWindowOpenHandler` deny external navigation and popups.
- IPC arguments validated with Zod schemas; renderer never passes arbitrary filesystem paths for reads/writes/exports.
- SVG logos are sanitized before rasterization (no `<script>`, `<foreignObject>`, `<!DOCTYPE>`, event handlers, or external URLs).

## Memory and concurrency

- Bounded export worker pool starts at 2 concurrent workers and throttles to 1 when process RSS exceeds `1.5 GB`.
- `sharp.concurrency(1)` inside each worker prevents thread oversubscription; libvips cache is explicitly bounded.
- Thumbnail LRU cache is bounded by both entry count (400) and byte budget (96 MB); filmstrip is virtualized so only visible tiles fetch thumbnails.
- Stale worker results are discarded via monotonically increasing `analysisRevision` IDs.

## Atomic writes and safety

- Outputs write to a unique `.stampd-tmp-<hex>.part` file beside the target, verify decoded dimensions and normalized orientation (`1`), and publish via hard-link/rename without ever overwriting an existing file.
- Destination validation rejects paths equal to, inside, or containing the source tree.
- Job manifests store hashed source/destination keys and relative paths only, keeping local paths private and supporting resume/revalidation.
