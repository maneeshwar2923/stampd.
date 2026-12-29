/**
 * Single configuration module for application branding.
 * Display name is "stampd." (renamed from working title "imprint").
 * Package and filesystem-safe identifiers use "stampd".
 * Client presets (e.g. RoomAdda) remain separate from application branding.
 */
export const BRAND = {
  displayName: 'stampd.',
  id: 'stampd',
  appId: 'com.stampd.desktop',
  tagline: 'Offline batch watermarking for property photography',
  outputFolderSuffix: ' — stampd',
  manifestDirName: '.stampd-manifests',
  cacheDirName: '.stampd-cache',
  presetFileExtension: '.stampd-preset.json',
  version: '1.0.1',
  analysisVersion: '1.0.0',
  manifestSchemaVersion: 1,
  presetSchemaVersion: 1,
} as const;
