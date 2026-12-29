# Preset schema (v1)

Presets are saved locally as versioned JSON validated by `PresetSchema` (`src/shared/schemas.ts`). Exported preset files use the `.stampd-preset.json` extension.

## Built-in editable starting defaults — Default

No client-specific preset is bundled in the public build. Users can create, duplicate, rename, import, and export custom client presets locally as `.stampd-preset.json`.

| Orientation | Visible logo width | Anchor | Padding | Opacity | Mode |
| --- | ---: | --- | ---: | ---: | --- |
| Landscape | 15% | Bottom right | 3% | 100% | Adaptive |
| Portrait | 20% | Bottom right | 3% | 100% | Adaptive |
| Square | 17% | Bottom right | 3% | 100% | Adaptive |

## Structure

```json
{
  "schemaVersion": 1,
  "id": "preset-default",
  "name": "Default",
  "description": "Clean starting preset with adaptive bottom-right placement.",
  "isBuiltIn": true,
  "revision": 1,
  "updatedAt": "2026-12-29T00:00:00.000Z",
  "sharedLogoAsset": {
    "id": "logo-abc123",
    "fileName": "my-logo.webp",
    "digest": "<sha256-hex>",
    "hintName": "my-logo.webp",
    "originalWidth": 2048,
    "originalHeight": 2048,
    "trimBox": { "left": 140, "top": 740, "right": 1937, "bottom": 1197, "width": 1797, "height": 457 }
  },
  "orientations": {
    "landscape": {
      "widthValue": 15,
      "widthUnit": "percent",
      "anchor": "bottom-right",
      "customPoint": { "ax": 1, "ay": 1 },
      "paddingValue": 3,
      "paddingUnit": "percent",
      "opacity": 100,
      "trimAlpha": true,
      "mode": "adaptive",
      "allowUpscale": false,
      "logoOverrideId": null,
      "logoVariantDarkId": null,
      "logoVariantLightId": null,
      "autoSelectVariant": false,
      "secondaryText": {
        "enabled": false,
        "text": "",
        "sizePercent": 2.2,
        "color": "#FFFFFF",
        "opacity": 85,
        "anchor": "bottom-left",
        "paddingPercent": 3
      }
    },
    "portrait": { "...": "independent settings" },
    "square": { "...": "independent settings" }
  }
}
```

## Asset digest safety

When a preset references a logo digest, **stampd.** verifies the loaded asset bytes against the stored SHA-256 digest and marks existing plans outdated if bytes change — even locked placements. It never silently substitutes another client's mark.
