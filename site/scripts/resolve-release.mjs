/**
 * Build-time release resolver implementing the exact fallback contract:
 * 1. Verified non-draft, non-prerelease Windows x64 .exe asset -> direct download CTA
 * 2. Releases page verified, installer uncertain -> View releases CTA
 * 3. Public repository only -> View on GitHub CTA
 * 4. No public destination verified -> See how it works (no dead links!)
 *
 * Accepts STAMPD_RELEASE_MANIFEST (path to JSON fixture) for deterministic testing.
 */
import fs from 'node:fs/promises';

export function formatBytes(bytes) {
  if (!Number.isFinite(bytes) || bytes <= 0) return '';
  const mb = bytes / (1024 * 1024);
  return `${mb.toFixed(1)} MB`;
}

export function evaluateReleaseManifest(releases, repoUrl) {
  if (!Array.isArray(releases)) {
    return {
      mode: 'local-only',
      label: 'See how it works',
      href: '#how-it-works',
      isExternal: false,
      version: null,
      sizeLabel: null,
      arch: null,
      notes: 'No public release verified at build time.',
    };
  }

  const stable = releases.find((r) => r && !r.draft && !r.prerelease);
  if (!stable) {
    return {
      mode: 'repo-only',
      label: 'View on GitHub',
      href: repoUrl,
      isExternal: true,
      version: null,
      sizeLabel: null,
      arch: null,
      notes: 'Public repository verified; no stable release published yet.',
    };
  }

  const assets = Array.isArray(stable.assets) ? stable.assets : [];
  const winExe = assets.find((a) => {
    const name = String(a?.name ?? '').toLowerCase();
    return (
      name.endsWith('.exe') &&
      !name.includes('blockmap') &&
      !name.includes('arm64') &&
      (name.includes('x64') || name.includes('win')) &&
      typeof a?.browser_download_url === 'string' &&
      a.browser_download_url.startsWith('https://')
    );
  });

  if (winExe) {
    return {
      mode: 'installer',
      label: 'Download for Windows',
      href: winExe.browser_download_url,
      isExternal: true,
      version: stable.tag_name ?? null,
      sizeLabel: formatBytes(winExe.size),
      arch: 'Windows x64',
      fileName: winExe.name,
      notes: 'Verified stable Windows x64 installer.',
    };
  }

  return {
    mode: 'releases-page',
    label: 'View releases',
    href: `${repoUrl.replace(/\/$/, '')}/releases`,
    isExternal: true,
    version: stable.tag_name ?? null,
    sizeLabel: null,
    arch: null,
    notes: 'Releases page verified; no direct Windows x64 .exe matched.',
  };
}

export async function resolveRelease(config) {
  // Optional deterministic fixture path for testing & CI
  const manifestPath = process.env.STAMPD_RELEASE_MANIFEST;
  if (manifestPath) {
    const raw = JSON.parse(await fs.readFile(manifestPath, 'utf8'));
    return evaluateReleaseManifest(raw.releases ?? raw, config.repoUrl);
  }

  // Build-time only check against GitHub (never at runtime in the browser)
  const apiUrl = `https://api.github.com/repos/${config.repoOwner}/${config.repoName}/releases`;
  try {
    const res = await fetch(apiUrl, {
      headers: { 'User-Agent': 'stampd-site-builder' },
      signal: AbortSignal.timeout(5000),
    });
    if (!res.ok) {
      return {
        mode: 'local-only',
        label: 'See how it works',
        href: '#how-it-works',
        isExternal: false,
        version: null,
        sizeLabel: null,
        arch: null,
        notes: `Public GitHub endpoint returned HTTP ${res.status}; suppressing unverified download links.`,
      };
    }
    const releases = await res.json();
    return evaluateReleaseManifest(releases, config.repoUrl);
  } catch (err) {
    return {
      mode: 'local-only',
      label: 'See how it works',
      href: '#how-it-works',
      isExternal: false,
      version: null,
      sizeLabel: null,
      arch: null,
      notes: `Build-time GitHub check skipped or unreachable (${err instanceof Error ? err.message : 'offline'}).`,
    };
  }
}
