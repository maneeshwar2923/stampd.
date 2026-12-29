import { z } from 'zod';

export const OrientationSchema = z.enum(['landscape', 'portrait', 'square']);
export const PlacementModeSchema = z.enum(['strict', 'adaptive', 'intelligent']);
export const AnchorIdSchema = z.enum([
  'top-left',
  'top-center',
  'top-right',
  'middle-left',
  'middle-center',
  'middle-right',
  'bottom-left',
  'bottom-center',
  'bottom-right',
  'custom',
]);
export const UnitModeSchema = z.enum(['percent', 'px']);
export const ExportFormatSchema = z.enum(['match-source', 'jpeg', 'png', 'webp', 'tiff']);
export const MetadataPolicySchema = z.enum(['preserve', 'remove-gps', 'strip-descriptive']);
export const CollisionPolicySchema = z.enum(['skip', 'suffix']);

export const RectSchema = z.object({
  x: z.number().int(),
  y: z.number().int(),
  w: z.number().int().positive(),
  h: z.number().int().positive(),
});

export const NormalizedPointSchema = z.object({
  ax: z.number().min(0).max(1),
  ay: z.number().min(0).max(1),
});

export const NormalizedRectSchema = z.object({
  x: z.number().min(0).max(1),
  y: z.number().min(0).max(1),
  w: z.number().positive().max(1),
  h: z.number().positive().max(1),
});

export const TrimBoxSchema = z.object({
  left: z.number().int().min(0),
  top: z.number().int().min(0),
  right: z.number().int().positive(),
  bottom: z.number().int().positive(),
  width: z.number().int().positive(),
  height: z.number().int().positive(),
});

export const SecondaryTextSettingsSchema = z.object({
  enabled: z.boolean(),
  text: z.string().max(120),
  sizePercent: z.number().min(0.5).max(15),
  color: z.string().regex(/^#[0-9a-fA-F]{6}$/),
  opacity: z.number().min(0).max(100),
  anchor: AnchorIdSchema.exclude(['custom']),
  paddingPercent: z.number().min(0).max(20),
});

export const OrientationSettingsSchema = z.object({
  widthValue: z.number().positive().max(10000),
  widthUnit: UnitModeSchema,
  anchor: AnchorIdSchema,
  customPoint: NormalizedPointSchema,
  paddingValue: z.number().min(0).max(5000),
  paddingUnit: UnitModeSchema,
  opacity: z.number().min(1).max(100),
  trimAlpha: z.boolean(),
  mode: PlacementModeSchema,
  allowUpscale: z.boolean(),
  logoOverrideId: z.string().nullable(),
  logoVariantDarkId: z.string().nullable(),
  logoVariantLightId: z.string().nullable(),
  autoSelectVariant: z.boolean(),
  secondaryText: SecondaryTextSettingsSchema,
});

export const PresetAssetRefSchema = z.object({
  id: z.string().min(1),
  fileName: z.string().min(1),
  digest: z.string().min(8),
  hintName: z.string(),
  originalWidth: z.number().int().positive(),
  originalHeight: z.number().int().positive(),
  trimBox: TrimBoxSchema,
});

export const PresetSchema = z.object({
  schemaVersion: z.number().int().positive(),
  id: z.string().min(1).max(120),
  name: z.string().min(1).max(80),
  description: z.string().max(400).default(''),
  isBuiltIn: z.boolean().default(false),
  revision: z.number().int().positive(),
  updatedAt: z.string(),
  sharedLogoAsset: PresetAssetRefSchema.nullable(),
  orientations: z.object({
    landscape: OrientationSettingsSchema,
    portrait: OrientationSettingsSchema,
    square: OrientationSettingsSchema,
  }),
});

export const ExportSettingsSchema = z.object({
  format: ExportFormatSchema,
  jpegQuality: z.number().int().min(1).max(100),
  jpegChromaSubsampling: z.enum(['4:4:4', '4:2:0']),
  webpLossless: z.boolean(),
  tiffCompression: z.enum(['lzw', 'deflate', 'none']),
  metadataPolicy: MetadataPolicySchema,
  collisionPolicy: CollisionPolicySchema,
  flattenBackground: z.string().regex(/^#[0-9a-fA-F]{6}$/),
  allowBitDepthConversion: z.boolean(),
  writeReport: z.boolean(),
  reportFormat: z.enum(['json', 'csv']),
});

export const ManualExclusionZoneSchema = z.object({
  id: z.string().min(1),
  rect: NormalizedRectSchema,
  label: z.string().min(1).max(80),
});

export const ModelManifestSchema = z.object({
  schemaVersion: z.number().int().positive(),
  name: z.string().min(1),
  version: z.string().min(1),
  modelFile: z.string().min(1),
  sha256: z.string().regex(/^[0-9a-fA-F]{64}$/),
  inputSize: z.number().int().min(64).max(2048),
  inputName: z.string().min(1),
  outputName: z.string().min(1),
  outputLayout: z.enum(['chw', 'hwc', 'indices']),
  license: z.string().min(1),
  attribution: z.string().optional(),
  classes: z.record(
    z.string(),
    z.object({
      index: z.number().int().min(0),
      category: z.enum(['face', 'sign', 'protected', 'ignore']),
      label: z.string().min(1),
      minConfidence: z.number().min(0).max(1).optional(),
    }),
  ),
  dilationPx: z.number().int().min(0).max(32).optional(),
});

export const UpdateOverrideSchema = z.object({
  itemId: z.string().min(1),
  rect: RectSchema.optional(),
  opacity: z.number().min(1).max(100).optional(),
  anchor: AnchorIdSchema.optional(),
  locked: z.boolean().optional(),
  manualApproved: z.boolean().optional(),
  excluded: z.boolean().optional(),
  variantUsed: z.enum(['default', 'light', 'dark']).optional(),
  exclusionZones: z.array(ManualExclusionZoneSchema).optional(),
  resetToPreset: z.boolean().optional(),
});
