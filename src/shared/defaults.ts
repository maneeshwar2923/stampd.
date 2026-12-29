import type {
  AnchorId,
  ExportSettings,
  Orientation,
  OrientationSettings,
  PlacementMode,
  Preset,
  ScoringConfig,
  UnitMode,
} from './types';

export const ANCHOR_FRACTIONS: Record<
  Exclude<AnchorId, 'custom'>,
  { ax: number; ay: number; label: string }
> = {
  'top-left': { ax: 0, ay: 0, label: 'Top left' },
  'top-center': { ax: 0.5, ay: 0, label: 'Top center' },
  'top-right': { ax: 1, ay: 0, label: 'Top right' },
  'middle-left': { ax: 0, ay: 0.5, label: 'Middle left' },
  'middle-center': { ax: 0.5, ay: 0.5, label: 'Center' },
  'middle-right': { ax: 1, ay: 0.5, label: 'Middle right' },
  'bottom-left': { ax: 0, ay: 1, label: 'Bottom left' },
  'bottom-center': { ax: 0.5, ay: 1, label: 'Bottom center' },
  'bottom-right': { ax: 1, ay: 1, label: 'Bottom right' },
};

export const ANCHOR_GRID_ORDER: Exclude<AnchorId, 'custom'>[] = [
  'top-left',
  'top-center',
  'top-right',
  'middle-left',
  'middle-center',
  'middle-right',
  'bottom-left',
  'bottom-center',
  'bottom-right',
];

/**
 * Centralized scoring weights, thresholds, and calibration constants.
 * All values are normalized heuristics in [0, 1], never probabilities.
 */
export const SCORING_CONFIG: ScoringConfig = {
  proxyMaxLongEdge: 1280,
  sobelEdgeThreshold: 0.12,
  localDevNormalizer: 0.2,
  contrastRatioThreshold: 3.0,
  adaptiveKeepMargin: 0.06,
  adaptiveOffsets: [-0.12, -0.08, -0.04, 0, 0.04, 0.08, 0.12],
  intelligentGridSteps: 13,
  intelligentRefineTopK: 5,
  tieEpsilon: 0.015,
  weights: {
    adaptive: { N: 0.25, C: 0.30, P: 0.20, A: 0.20, S: 0.05 },
    intelligent: { N: 0.30, C: 0.30, P: 0.25, A: 0.05, S: 0.10 },
  },
  thresholds: {
    minContrastFraction: 0.70,
    minOverallScore: 0.68,
    maxOtherProtectedOverlap: 0.05,
    taglineMinContrast: 0.55,
    surroundBandFraction: 0.08,
    surroundBandMinPx: 2,
    surroundBandMaxPx: 14,
  },
};

export const WORKER_DEFAULTS = {
  initialExportConcurrency: 2,
  minExportConcurrency: 1,
  initialAnalysisConcurrency: 2,
  thumbnailMaxSize: 280,
  thumbnailLruMaxEntries: 400,
  thumbnailLruMaxBytes: 96 * 1024 * 1024,
  memoryPressureThresholdBytes: 1.5 * 1024 * 1024 * 1024,
  maxPreviewEdge: 2200,
  svgMaxBytes: 5 * 1024 * 1024,
  svgMaxDimension: 8192,
  maxRasterPixels: 250_000_000,
  libvipsCacheMemoryMb: 128,
  libvipsCacheItems: 50,
} as const;

export const SUPPORTED_PHOTO_EXTENSIONS = new Set([
  '.jpg',
  '.jpeg',
  '.png',
  '.webp',
  '.tif',
  '.tiff',
]);

export const SUPPORTED_LOGO_EXTENSIONS = new Set([
  '.jpg',
  '.jpeg',
  '.png',
  '.webp',
  '.tif',
  '.tiff',
  '.svg',
]);

export const IGNORED_FILE_PREFIXES = ['._', '~$', '.stampd-tmp-'];
export const IGNORED_FILE_NAMES = new Set([
  'thumbs.db',
  'desktop.ini',
  '.ds_store',
]);

export function makeOrientationSettings(
  overrides: Partial<OrientationSettings> & {
    widthValue: number;
    anchor?: AnchorId;
    paddingValue?: number;
    opacity?: number;
    mode?: PlacementMode;
    widthUnit?: UnitMode;
    paddingUnit?: UnitMode;
  },
): OrientationSettings {
  return {
    widthValue: overrides.widthValue,
    widthUnit: overrides.widthUnit ?? 'percent',
    anchor: overrides.anchor ?? 'bottom-right',
    customPoint: overrides.customPoint ?? { ax: 1, ay: 1 },
    paddingValue: overrides.paddingValue ?? 3,
    paddingUnit: overrides.paddingUnit ?? 'percent',
    opacity: overrides.opacity ?? 100,
    trimAlpha: overrides.trimAlpha ?? true,
    mode: overrides.mode ?? 'adaptive',
    allowUpscale: overrides.allowUpscale ?? false,
    logoOverrideId: overrides.logoOverrideId ?? null,
    logoVariantDarkId: overrides.logoVariantDarkId ?? null,
    logoVariantLightId: overrides.logoVariantLightId ?? null,
    autoSelectVariant: overrides.autoSelectVariant ?? false,
    secondaryText: overrides.secondaryText ?? {
      enabled: false,
      text: '',
      sizePercent: 2.2,
      color: '#FFFFFF',
      opacity: 85,
      anchor: 'bottom-left',
      paddingPercent: 3,
    },
  };
}

export function createDefaultPreset(now = new Date().toISOString()): Preset {
  return {
    schemaVersion: 1,
    id: 'preset-default',
    name: 'Default',
    description: 'Clean starting preset with adaptive bottom-right placement.',
    isBuiltIn: true,
    revision: 1,
    updatedAt: now,
    sharedLogoAsset: null,
    orientations: {
      landscape: makeOrientationSettings({
        widthValue: 15,
        anchor: 'bottom-right',
        paddingValue: 3,
        opacity: 100,
        mode: 'adaptive',
      }),
      portrait: makeOrientationSettings({
        widthValue: 20,
        anchor: 'bottom-right',
        paddingValue: 3,
        opacity: 100,
        mode: 'adaptive',
      }),
      square: makeOrientationSettings({
        widthValue: 17,
        anchor: 'bottom-right',
        paddingValue: 3,
        opacity: 100,
        mode: 'adaptive',
      }),
    },
  };
}

export function createNeutralPreset(now = new Date().toISOString()): Preset {
  return createDefaultPreset(now);
}

export const DEFAULT_EXPORT_SETTINGS: ExportSettings = {
  format: 'match-source',
  jpegQuality: 100,
  jpegChromaSubsampling: '4:4:4',
  webpLossless: true,
  tiffCompression: 'lzw',
  metadataPolicy: 'preserve',
  collisionPolicy: 'suffix',
  flattenBackground: '#FFFFFF',
  allowBitDepthConversion: false,
  writeReport: true,
  reportFormat: 'json',
};

export const ORIENTATION_LABELS: Record<Orientation, string> = {
  landscape: 'Landscape',
  portrait: 'Portrait',
  square: 'Square',
};

export const PLACEMENT_MODE_LABELS: Record<PlacementMode, string> = {
  strict: 'Strict',
  adaptive: 'Adaptive',
  intelligent: 'Intelligent',
};

export const WARNING_MESSAGES: Record<string, string> = {
  LOW_CONTRAST: 'Low contrast over underlying surface',
  LOW_SCORE: 'Placement score below automatic approval threshold',
  OVERLAPS_MANUAL_EXCLUSION: 'Overlaps a manual exclusion zone',
  OVERLAPS_FACE: 'Overlaps a detected face',
  OVERLAPS_SIGN: 'Overlaps detected text or signage',
  OVERLAPS_PROTECTED: 'Overlaps protected room fixture or object',
  UNREADABLE_TAGLINE: 'Small tagline area has reduced legibility',
  UPSCALE_CAPPED: 'Logo enlargement capped at native visible width',
  UPSCALE_SOFTNESS: 'Logo enlarged beyond native visible width — may appear soft',
  PADDING_ADJUSTED: 'Logo scaled proportionally to fit inside padding',
  DISTANT_ALTERNATIVE: 'No safe local patch found — distant alternative suggested',
  NO_SAFE_CANDIDATE: 'No candidate met automatic approval criteria',
  EMPTY_OR_TINY_PROXY: 'Image too small or uniform for reliable texture analysis',
  STALE_PLAN: 'Source, logo, or preset changed since last analysis',
  LOGO_VARIANT_MISSING: 'Alternate logo variant missing',
  SEMANTIC_FALLBACK: 'Texture and contrast only — no segmentation model active',
  STRICT_WARNING: 'Fixed anchor has placement warnings',
  MISSING_FONT: 'SVG references fonts that may not be available offline',
  HIGH_BIT_DEPTH_NOTICE: 'Source exceeds 8-bit precision — verify output format',
  ALPHA_FLATTEN_REQUIRED: 'Source has alpha — output format requires flattening background',
  GPS_LOCATION_PRESENT: 'Source contains GPS coordinates — review privacy policy for public listings',
  METADATA_UNSUPPORTED: 'Some metadata fields cannot be written to the selected format',
};
