# Optional local ONNX models & licences

## Offline fallback

By default **stampd.** ships without semantic segmentation weights or `onnxruntime-node`. All placement analysis runs deterministically using classical image features (linear luminance contrast, Sobel edge density, local variance, and multiscale luminance saliency) plus any manual exclusion rectangles you draw. The UI honestly displays **Texture and contrast only**.

## Loading a compatible local model

1. Optionally install `onnxruntime-node` in your local build environment.
2. Place your `.onnx` model file and a companion `manifest.json` in a local directory.
3. In the inspector under **Analysis Engine**, click **Load local ONNX manifest…**.
4. **stampd.** validates the manifest against `ModelManifestSchema`, checks the exact SHA-256 checksum of the model file, and executes inference on CPU only.

### Required manifest fields

```json
{
  "schemaVersion": 1,
  "name": "example-room-seg",
  "version": "1.0.0",
  "modelFile": "model.onnx",
  "sha256": "<64-hex-sha256>",
  "inputSize": 512,
  "inputName": "images",
  "outputName": "output",
  "outputLayout": "indices",
  "license": "MIT",
  "dilationPx": 3,
  "classes": {
    "face": { "index": 1, "category": "face", "label": "Face", "minConfidence": 0.5 },
    "sign": { "index": 2, "category": "sign", "label": "Signage", "minConfidence": 0.5 },
    "bed": { "index": 3, "category": "protected", "label": "Bed", "minConfidence": 0.5 }
  }
}
```

## Bundled asset licences

- **Clash Display** (`src/renderer/assets/fonts/`): ITF Free Font License (Fontshare). Bundled locally in `dist/assets/`.
- **Montserrat** (`@fontsource/montserrat`): SIL Open Font License 1.1. Bundled locally in `dist/assets/`.
- **Lucide icons** (`lucide-react`): ISC License.
- **Sharp / libvips**: Apache-2.0 / LGPL-2.1+.
- **React, Zustand, Zod, Electron, Vite**: MIT License.
