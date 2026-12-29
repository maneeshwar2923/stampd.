export type Orientation = 'landscape' | 'portrait' | 'square';

export type PlacementMode = 'strict' | 'adaptive' | 'intelligent';

export type AnchorId =
  | 'top-left'
  | 'top-center'
  | 'top-right'
  | 'middle-left'
  | 'middle-center'
  | 'middle-right'
  | 'bottom-left'
  | 'bottom-center'
  | 'bottom-right'
  | 'custom';

export type UnitMode = 'percent' | 'px';

export type ImageFormat = 'jpeg' | 'png' | 'webp' | 'tiff' | 'svg';

export type ExportFormat = 'match-source' | 'jpeg' | 'png' | 'webp' | 'tiff';

export type MetadataPolicy = 'preserve' | 'remove-gps' | 'strip-descriptive';

export type CollisionPolicy = 'skip' | 'suffix';

export type ItemStatus =
  | 'scanning'
  | 'pending'
  | 'analysing'
  | 'ready'
  | 'needs-review'
  | 'manual'
  | 'excluded'
  | 'exporting'
  | 'exported'
  | 'skipped'
  | 'failed'
  | 'unsupported';

export type AppPhase =
  | 'empty'
  | 'scanning'
  | 'analysing'
  | 'ready'
  | 'review'
  | 'exporting'
  | 'cancelled'
  | 'error'
  | 'completed';

export type WarningCode =
  | 'LOW_CONTRAST'
  | 'LOW_SCORE'
  | 'OVERLAPS_MANUAL_EXCLUSION'
  | 'OVERLAPS_FACE'
  | 'OVERLAPS_SIGN'
  | 'OVERLAPS_PROTECTED'
  | 'UNREADABLE_TAGLINE'
  | 'UPSCALE_CAPPED'
  | 'UPSCALE_SOFTNESS'
  | 'PADDING_ADJUSTED'
  | 'DISTANT_ALTERNATIVE'
  | 'NO_SAFE_CANDIDATE'
  | 'EMPTY_OR_TINY_PROXY'
  | 'STALE_PLAN'
  | 'LOGO_VARIANT_MISSING'
  | 'SEMANTIC_FALLBACK'
  | 'STRICT_WARNING'
  | 'MISSING_FONT'
  | 'HIGH_BIT_DEPTH_NOTICE'
  | 'ALPHA_FLATTEN_REQUIRED'
  | 'GPS_LOCATION_PRESENT'
  | 'METADATA_UNSUPPORTED';

export interface Rect {
  x: number;
  y: number;
  w: number;
  h: number;
}

/** Inclusive minimum, exclusive maximum: [left, top, right, bottom) */
export interface TrimBox {
  left: number;
  top: number;
  right: number;
  bottom: number;
  width: number;
  height: number;
}

export interface NormalizedPoint {
  ax: number;
  ay: number;
}

export interface NormalizedRect {
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface LogoAssetInfo {
  id: string;
  fileName: string;
  format: ImageFormat;
  digest: string;
  byteSize: number;
  originalWidth: number;
  originalHeight: number;
  trimBox: TrimBox;
  hasAlpha: boolean;
  isOpaque: boolean;
  hasMissingFonts?: boolean;
  qualityWarning?: string;
  status: 'ok' | 'missing' | 'changed';
  /** Internal opaque path kept in main process only */
  previewDataUrl?: string;
}

export interface SecondaryTextSettings {
  enabled: boolean;
  text: string;
  sizePercent: number;
  color: string;
  opacity: number;
  anchor: Exclude<AnchorId, 'custom'>;
  paddingPercent: number;
}

export interface OrientationSettings {
  widthValue: number;
  widthUnit: UnitMode;
  anchor: AnchorId;
  customPoint: NormalizedPoint;
  paddingValue: number;
  paddingUnit: UnitMode;
  opacity: number;
  trimAlpha: boolean;
  mode: PlacementMode;
  allowUpscale: boolean;
  logoOverrideId: string | null;
  logoVariantDarkId: string | null;
  logoVariantLightId: string | null;
  autoSelectVariant: boolean;
  secondaryText: SecondaryTextSettings;
}

export interface PresetAssetRef {
  id: string;
  fileName: string;
  digest: string;
  /** Relative or user-relinked reference hint; never silently substitutes another logo */
  hintName: string;
  originalWidth: number;
  originalHeight: number;
  trimBox: TrimBox;
}

export interface Preset {
  schemaVersion: number;
  id: string;
  name: string;
  description: string;
  isBuiltIn: boolean;
  revision: number;
  updatedAt: string;
  sharedLogoAsset: PresetAssetRef | null;
  orientations: Record<Orientation, OrientationSettings>;
}

export interface ScoreBreakdown {
  N: number; // Negative space / low texture
  C: number; // Contrast ratio >= 3:1 fraction
  P: number | null; // Protected mask clearance (null if unavailable)
  A: number; // Anchor proximity
  S: number; // Low saliency
  total: number;
  activeWeights: {
    N: number;
    C: number;
    P: number;
    A: number;
    S: number;
  };
  taglineContrast?: number;
  meanEdgeDensity?: number;
  meanLocalDeviation?: number;
  protectedOverlapFraction?: number;
  manualOverlap?: boolean;
  faceOverlap?: boolean;
  signOverlap?: boolean;
}

export interface PlacementCandidate {
  id: string;
  rect: Rect;
  anchor: AnchorId;
  scores: ScoreBreakdown;
  passed: boolean;
  warningCodes: WarningCode[];
  reasons: string[];
  isDistant?: boolean;
  variantUsed?: 'default' | 'light' | 'dark';
}

export interface ManualExclusionZone {
  id: string;
  /** Normalized coordinates [0..1] in upright image space */
  rect: NormalizedRect;
  label: string;
}

export interface PlacementPlan {
  itemId: string;
  sourceDigest: string;
  logoId: string;
  logoDigest: string;
  presetId: string;
  presetRevision: number;
  analysisVersion: string;
  sourceWidth: number;
  sourceHeight: number;
  orientation: Orientation;
  mode: PlacementMode;
  rect: Rect;
  requestedWidth: number;
  effectiveWidth: number;
  effectiveHeight: number;
  paddingPx: number;
  opacity: number;
  anchor: AnchorId;
  trimAlpha: boolean;
  variantUsed: 'default' | 'light' | 'dark';
  scores: ScoreBreakdown;
  warningCodes: WarningCode[];
  reasons: string[];
  alternatives: PlacementCandidate[];
  semanticSource: 'none' | 'manual' | 'onnx';
  semanticModelName?: string;
  fallbackNotice?: string;
  autoApproved: boolean;
  manualApproved: boolean;
  locked: boolean;
  isManualOverride: boolean;
  isOutdated: boolean;
  createdAt: string;
  analysisMs: number;
}

export interface PhotoItem {
  id: string;
  relativePath: string;
  folderPath: string;
  /** Top-level property subfolder name when opened in Property Queue mode */
  propertyName: string;
  fileName: string;
  extension: string;
  detectedFormat: ImageFormat | null;
  byteSize: number;
  modifiedMs: number;
  sourceDigest: string | null;
  storedWidth: number;
  storedHeight: number;
  uprightWidth: number;
  uprightHeight: number;
  exifOrientation: number;
  orientation: Orientation;
  hasAlpha: boolean;
  hasGps: boolean;
  bitDepth: number;
  colorSpace: string;
  iccDescription: string | null;
  status: ItemStatus;
  errorMessage: string | null;
  excluded: boolean;
  exclusionZones: ManualExclusionZone[];
  plan: PlacementPlan | null;
  exportStatus: 'none' | 'queued' | 'exporting' | 'exported' | 'skipped' | 'failed';
  exportRelativePath: string | null;
  exportError: string | null;
  exportWarnings: WarningCode[];
  exportMs: number | null;
  outdatedReason: string | null;
}

export interface FolderNode {
  path: string;
  name: string;
  count: number;
  children: FolderNode[];
}

export interface ExportSettings {
  format: ExportFormat;
  jpegQuality: number;
  jpegChromaSubsampling: '4:4:4' | '4:2:0';
  webpLossless: boolean;
  tiffCompression: 'lzw' | 'deflate' | 'none';
  metadataPolicy: MetadataPolicy;
  collisionPolicy: CollisionPolicy;
  flattenBackground: string;
  allowBitDepthConversion: boolean;
  writeReport: boolean;
  reportFormat: 'json' | 'csv';
}

export interface ExportCollision {
  itemId: string;
  relativePath: string;
  targetRelativePath: string;
  reason: 'case-insensitive' | 'extension-conversion' | 'existing-file';
  resolution: CollisionPolicy;
  resolvedRelativePath: string;
}

export interface ExportPreflight {
  destinationName: string;
  readyCount: number;
  pendingReviewCount: number;
  excludedCount: number;
  unsupportedCount: number;
  failedCount: number;
  missingLogoCount: number;
  gpsWarningCount: number;
  highBitDepthCount: number;
  alphaFlattenCount: number;
  collisions: ExportCollision[];
  sampleOutputs: string[];
  unsafeDestinationReason: string | null;
}

export interface ExportResult {
  jobId: string;
  startedAt: string;
  finishedAt: string;
  elapsedMs: number;
  total: number;
  exported: number;
  skipped: number;
  failed: number;
  cancelled: boolean;
  destinationName: string;
  reportPath: string | null;
  warnings: string[];
  failures: Array<{ itemId: string; relativePath: string; error: string }>;
}

export interface SourceStructureSummary {
  topLevelSubfolders: string[];
  hasRootImages: boolean;
  commonSubfolders: Array<{
    name: string;
    propertyCount: number;
    hasImages: boolean;
  }>;
  isLikelyQueue: boolean;
}

export interface ScanOptions {
  queueMode: boolean;
  /** Case-insensitive folder names required inside each property (empty = include all) */
  includeFolderNames: string[];
  /** Case-insensitive folder names skipped anywhere in path (e.g. ["raw"]) */
  excludeFolderNames: string[];
  /** Optional subfolder segment to strip in output paths (e.g. "edited") */
  stripSubfolderSegment: string | null;
}

export interface JobProgressEvent {
  jobId: string;
  kind: 'scan' | 'analyse' | 'export';
  phase: 'started' | 'progress' | 'item' | 'paused' | 'cancelled' | 'completed' | 'error';
  current: number;
  total: number;
  message: string;
  propertyName?: string;
  item?: Partial<PhotoItem> & { id: string };
  result?: ExportResult;
  elapsedMs?: number;
}

export interface ModelManifest {
  schemaVersion: number;
  name: string;
  version: string;
  modelFile: string;
  sha256: string;
  inputSize: number;
  inputName: string;
  outputName: string;
  outputLayout: 'chw' | 'hwc' | 'indices';
  license: string;
  attribution?: string;
  classes: Record<
    string,
    {
      index: number;
      category: 'face' | 'sign' | 'protected' | 'ignore';
      label: string;
      minConfidence?: number;
    }
  >;
  dilationPx?: number;
}

export interface ScoringWeights {
  N: number;
  C: number;
  P: number;
  A: number;
  S: number;
}

export interface ScoringConfig {
  proxyMaxLongEdge: number;
  sobelEdgeThreshold: number;
  localDevNormalizer: number;
  contrastRatioThreshold: number;
  adaptiveKeepMargin: number;
  adaptiveOffsets: number[];
  intelligentGridSteps: number;
  intelligentRefineTopK: number;
  tieEpsilon: number;
  weights: {
    adaptive: ScoringWeights;
    intelligent: ScoringWeights;
  };
  thresholds: {
    minContrastFraction: number;
    minOverallScore: number;
    maxOtherProtectedOverlap: number;
    taglineMinContrast: number;
    surroundBandFraction: number;
    surroundBandMinPx: number;
    surroundBandMaxPx: number;
  };
}

export interface ManifestRecord {
  relativePath: string;
  sourceDigest: string | null;
  uprightWidth: number;
  uprightHeight: number;
  exifOrientation: number;
  presetId: string;
  presetRevision: number;
  logoDigest: string | null;
  analysisVersion: string;
  mode: PlacementMode;
  rect: Rect | null;
  scores: ScoreBreakdown | null;
  warningCodes: WarningCode[];
  manualApproved: boolean;
  locked: boolean;
  excluded: boolean;
  exclusionZones: ManualExclusionZone[];
  isManualOverride: boolean;
  exportStatus: PhotoItem['exportStatus'];
  exportRelativePath: string | null;
  exportError: string | null;
}

export interface JobManifest {
  schemaVersion: number;
  appVersion: string;
  analysisVersion: string;
  sourceKey: string;
  destinationKey: string | null;
  presetId: string;
  presetRevision: number;
  logoDigest: string | null;
  updatedAt: string;
  items: ManifestRecord[];
}
