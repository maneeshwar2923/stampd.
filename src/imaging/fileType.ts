import fs from 'node:fs/promises';
import crypto from 'node:crypto';
import type { ImageFormat } from '../shared/types';
import { WORKER_DEFAULTS } from '../shared/defaults';

export interface FileTypeResult {
  format: ImageFormat | null;
  reason?: string;
}

/**
 * Detect image format strictly from magic bytes (never trusting extension alone).
 */
export function detectFormatFromHeader(buf: Buffer): FileTypeResult {
  if (buf.length < 4) {
    return { format: null, reason: 'File too small to identify format.' };
  }

  // JPEG: FF D8 FF
  if (buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) {
    return { format: 'jpeg' };
  }

  // PNG: 89 50 4E 47 0D 0A 1A 0A
  if (
    buf.length >= 8 &&
    buf[0] === 0x89 &&
    buf[1] === 0x50 &&
    buf[2] === 0x4e &&
    buf[3] === 0x47 &&
    buf[4] === 0x0d &&
    buf[5] === 0x0a &&
    buf[6] === 0x1a &&
    buf[7] === 0x0a
  ) {
    return { format: 'png' };
  }

  // WebP: RIFF....WEBP
  if (
    buf.length >= 12 &&
    buf.toString('ascii', 0, 4) === 'RIFF' &&
    buf.toString('ascii', 8, 12) === 'WEBP'
  ) {
    return { format: 'webp' };
  }

  // TIFF: II*\0 or MM\0*
  if (
    (buf[0] === 0x49 && buf[1] === 0x49 && buf[2] === 0x2a && buf[3] === 0x00) ||
    (buf[0] === 0x4d && buf[1] === 0x4d && buf[2] === 0x00 && buf[3] === 0x2a)
  ) {
    return { format: 'tiff' };
  }

  // GIF (unsupported)
  if (buf.toString('ascii', 0, 3) === 'GIF') {
    return { format: null, reason: 'GIF format is unsupported.' };
  }

  // BMP (unsupported)
  if (buf[0] === 0x42 && buf[1] === 0x4d) {
    return { format: null, reason: 'BMP format is unsupported.' };
  }

  // HEIC / AVIF / RAW ISO BMFF (unsupported in v1)
  if (buf.length >= 12 && buf.toString('ascii', 4, 8) === 'ftyp') {
    const brand = buf.toString('ascii', 8, 12);
    return { format: null, reason: `Unsupported container format (${brand}).` };
  }

  // SVG: XML or <svg tag near start
  const headText = buf.toString('utf8', 0, Math.min(buf.length, 1024)).trimStart();
  const cleanHead = headText.replace(/^\uFEFF/, '').trimStart();
  if (
    cleanHead.startsWith('<svg') ||
    (cleanHead.startsWith('<?xml') && /<svg[\s>]/i.test(buf.toString('utf8', 0, Math.min(buf.length, 4096)))) ||
    (cleanHead.startsWith('<!--') && /<svg[\s>]/i.test(buf.toString('utf8', 0, Math.min(buf.length, 4096))))
  ) {
    return { format: 'svg' };
  }

  // Common camera RAW signatures (unsupported in v1)
  const extHint = buf.toString('ascii', 0, Math.min(8, buf.length));
  if (extHint.startsWith('FUJIFILM') || extHint.startsWith('IIU\x00') || extHint.startsWith('IIRO')) {
    return { format: null, reason: 'Camera RAW files are unsupported in v1.' };
  }

  return { format: null, reason: 'Unrecognized or unsupported image header.' };
}

export async function detectFileFormat(filePath: string): Promise<FileTypeResult> {
  let fh: fs.FileHandle | null = null;
  try {
    fh = await fs.open(filePath, 'r');
    const buf = Buffer.alloc(4096);
    const { bytesRead } = await fh.read(buf, 0, 4096, 0);
    return detectFormatFromHeader(buf.subarray(0, bytesRead));
  } catch (err) {
    return {
      format: null,
      reason: err instanceof Error ? err.message : 'Unable to read file header.',
    };
  } finally {
    await fh?.close();
  }
}

export async function computeFileSha256(filePath: string): Promise<string> {
  const data = await fs.readFile(filePath);
  return crypto.createHash('sha256').update(data).digest('hex');
}

export function computeBufferSha256(buf: Buffer): string {
  return crypto.createHash('sha256').update(buf).digest('hex');
}

export interface SvgSanitizeResult {
  safe: boolean;
  sanitized?: string;
  viewBox?: { minX: number; minY: number; width: number; height: number };
  hasMissingFonts?: boolean;
  referencedFonts: string[];
  errors: string[];
}

/**
 * Validate and sanitize an SVG buffer before rasterization.
 * Disallows scripts, foreignObject, external resources, event handlers, and unsafe references.
 * Bounds byte size and dimensions.
 */
export function sanitizeSvg(rawSvg: string | Buffer): SvgSanitizeResult {
  const buf = Buffer.isBuffer(rawSvg) ? rawSvg : Buffer.from(rawSvg, 'utf8');
  const errors: string[] = [];
  const referencedFonts: string[] = [];

  if (buf.byteLength === 0) {
    return { safe: false, referencedFonts, errors: ['SVG file is empty.'] };
  }
  if (buf.byteLength > WORKER_DEFAULTS.svgMaxBytes) {
    return {
      safe: false,
      referencedFonts,
      errors: [`SVG exceeds maximum allowed size (${WORKER_DEFAULTS.svgMaxBytes} bytes).`],
    };
  }

  let svg = buf.toString('utf8').replace(/^\uFEFF/, '');

  // Reject DOCTYPE / ENTITY expansion attacks (XXE / Billion Laughs)
  if (/<!\s*(DOCTYPE|ENTITY)\b/i.test(svg)) {
    return {
      safe: false,
      referencedFonts,
      errors: ['SVG DOCTYPE and ENTITY declarations are not allowed.'],
    };
  }

  // Reject dangerous elements
  const forbiddenTags = [
    'script',
    'foreignObject',
    'iframe',
    'embed',
    'object',
    'audio',
    'video',
    'canvas',
    'link',
  ];
  for (const tag of forbiddenTags) {
    const re = new RegExp(`<\\s*${tag}\\b`, 'i');
    if (re.test(svg)) {
      errors.push(`Disallowed SVG element: <${tag}>.`);
    }
  }

  // Reject inline event handlers (on*)
  if (/\s+on[a-z]+\s*=/i.test(svg)) {
    errors.push('Disallowed inline event handler attribute in SVG.');
  }

  // Reject javascript: / vbscript: / external http(s): / file: / data:text/html references
  const unsafeRefPatterns = [
    /javascript\s*:/i,
    /vbscript\s*:/i,
    /\b(?:href|xlink:href|src)\s*=\s*["']\s*(?:https?:|file:|ftp:|\/\/)/i,
    /url\s*\(\s*["']?\s*(?:https?:|file:|ftp:|\/\/)/i,
    /@import\b/i,
  ];
  for (const pattern of unsafeRefPatterns) {
    if (pattern.test(svg)) {
      errors.push('SVG contains disallowed external or unsafe resource reference.');
      break;
    }
  }

  if (errors.length > 0) {
    return { safe: false, referencedFonts, errors };
  }

  // Ensure root <svg> element exists
  const svgTagMatch = svg.match(/<svg\b[^>]*>/i);
  if (!svgTagMatch) {
    return { safe: false, referencedFonts, errors: ['Missing root <svg> element.'] };
  }

  const rootTag = svgTagMatch[0];

  // Parse viewBox or width/height
  const vbMatch = rootTag.match(/viewBox\s*=\s*["']([^"']+)["']/i);
  const wMatch = rootTag.match(/\bwidth\s*=\s*["']\s*([0-9.]+)(?:px|pt|cm|mm|in)?\s*["']/i);
  const hMatch = rootTag.match(/\bheight\s*=\s*["']\s*([0-9.]+)(?:px|pt|cm|mm|in)?\s*["']/i);

  let viewBox: { minX: number; minY: number; width: number; height: number } | undefined;

  if (vbMatch?.[1]) {
    const parts = vbMatch[1].trim().split(/[\s,]+/).map(Number);
    if (parts.length === 4 && parts.every((n) => Number.isFinite(n))) {
      const [minX, minY, width, height] = parts as [number, number, number, number];
      if (width <= 0 || height <= 0) {
        return { safe: false, referencedFonts, errors: ['SVG viewBox dimensions must be positive.'] };
      }
      if (width > WORKER_DEFAULTS.svgMaxDimension * 4 || height > WORKER_DEFAULTS.svgMaxDimension * 4) {
        return { safe: false, referencedFonts, errors: ['SVG viewBox exceeds maximum bounds.'] };
      }
      viewBox = { minX, minY, width, height };
    }
  }

  const widthNum = wMatch?.[1] ? Number(wMatch[1]) : undefined;
  const heightNum = hMatch?.[1] ? Number(hMatch[1]) : undefined;

  if (!viewBox && widthNum && heightNum && widthNum > 0 && heightNum > 0) {
    viewBox = { minX: 0, minY: 0, width: widthNum, height: heightNum };
  }

  if (
    (widthNum && widthNum > WORKER_DEFAULTS.svgMaxDimension) ||
    (heightNum && heightNum > WORKER_DEFAULTS.svgMaxDimension)
  ) {
    return {
      safe: false,
      referencedFonts,
      errors: [`SVG dimensions exceed maximum (${WORKER_DEFAULTS.svgMaxDimension} px).`],
    };
  }

  if (!viewBox) {
    return {
      safe: false,
      referencedFonts,
      errors: ['SVG must define a valid viewBox or numeric width and height.'],
    };
  }

  // Strip XML comments
  svg = svg.replace(/<!--[\s\S]*?-->/g, '');

  // Check for text/font-family references that may not be installed offline
  const hasText = /<text\b/i.test(svg);
  const fontMatches = svg.matchAll(/font-family\s*[:=]\s*["']?([^;"'{}]+)/gi);
  for (const m of fontMatches) {
    const family = m[1]?.trim();
    if (family && !referencedFonts.includes(family)) {
      referencedFonts.push(family);
    }
  }

  const genericFonts = new Set([
    'sans-serif',
    'serif',
    'monospace',
    'cursive',
    'fantasy',
    'system-ui',
    'inter',
    'arial',
    'helvetica',
  ]);
  const hasMissingFonts =
    hasText &&
    referencedFonts.some((fam) => {
      const first = fam.split(',')[0]?.replace(/['"]/g, '').trim().toLowerCase() ?? '';
      return first.length > 0 && !genericFonts.has(first);
    });

  return {
    safe: true,
    sanitized: svg,
    viewBox,
    hasMissingFonts,
    referencedFonts,
    errors: [],
  };
}
