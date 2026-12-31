# stampd. Landing Site

Static marketing site for **stampd.** — zero frameworks, zero trackers, zero third-party requests, self-hosted Clash Display & Montserrat WOFF2 fonts, and relative asset paths that work at both `/` and GitHub Pages subpaths (e.g. `/stampd./`).

> **Scope note:** This site lives cleanly under `site/`. The desktop app (`src/`, `package.json`, `release/`), `PROJECT.md`, and `docs/linkedin-post.md` are untouched.

## Quick start

```powershell
# Rebuild static output into site/dist/
node site/scripts/build.mjs

# Preview locally at http://127.0.0.1:4173/
node site/scripts/serve.mjs
```

## Scripts

| Script | Purpose |
| --- | --- |
| `site/scripts/build.mjs` | Reads `site/data/site.config.json`, resolves the latest verified public release at build time, copies static assets, and writes `site/dist/`. |
| `site/scripts/resolve-release.mjs` | Implements the 4-tier download fallback contract (no dead links, never picks `.blockmap`, `.yml`, draft, prerelease, or ARM64 assets). Accepts `STAMPD_RELEASE_MANIFEST` for deterministic testing. |
| `site/scripts/capture-app.mjs` | Launches the built Electron app with fictional folder names (`Willow House`, `Cedar Court`, `Maple Terrace`, `Saffron Loft`) and a neutral vector sample logo to regenerate screenshots into `site/assets/img/`. |
| `site/scripts/serve.mjs` | Minimal local static preview server serving `site/dist/`. |

## Release fallback modes

The site never queries the GitHub API from the browser. `build.mjs` runs `resolve-release.mjs` at build time:

1. **`installer`** — Non-draft, non-prerelease Windows x64 `.exe` verified → **Download for Windows** with version, arch, and file size.
2. **`releases-page`** — Public stable release exists, no matching Windows x64 `.exe` → **View releases**.
3. **`repo-only`** — Public repository verified, no stable release yet → **View on GitHub**.
4. **`local-only`** — Repository private/unreachable (current live status: GitHub returned HTTP 404 publicly for `maneeshwar2923/stampd.`) → **See how it works** (`#how-it-works`) with secondary **Explore features** (`#features`) and unverified external GitHub links suppressed.

## Missing assets & launch checklist

Before deploying publicly, review these items:

- [ ] **Make GitHub repo public & publish release `v1.1.1`:** Right now `https://github.com/maneeshwar2923/stampd.` and its `/releases` endpoint return HTTP 404 publicly. Re-run `node site/scripts/build.mjs` once public so all buttons switch automatically to the verified Windows installer.
- [ ] **Add a root `LICENSE` file:** `package.json` declares `"license": "MIT"`, but there is currently no `LICENSE` file at the repository root.
- [ ] **Code-signing / SmartScreen disclosure:** Current Windows NSIS builds (`stampd-1.1.1-win-x64.exe`) are unsigned. The site discloses Windows SmartScreen clearly in the FAQ and closing CTA when an installer link is active.
- [ ] **Real sample photography:** Current screenshots use genuine Electron app captures populated with neutral demo canvases (`image-generator` returned HTTP 503 capacity unavailable during the build). Pass your own permission-cleared photos (any genre — events, products, portraits, interiors, travel) when ready and regenerate with `node site/scripts/capture-app.mjs`.
- [ ] **Portrait before/after pair:** Only the landscape Fixed vs Reviewed comparison pair is currently included.
- [ ] **Short workflow loop video (`workflow.mp4` / `workflow.webm`):** Optional enhancement for the `How it works` viewer; currently uses crisp static chapter captures.
- [ ] **Five-second photographer test:** Have a photographer who hasn't seen **stampd.** glance at the hero and confirm what it does, who it's for, and why it's safe.

## Deployment (not activated)

Nothing has been deployed or pushed. When you're ready:

- **GitHub Pages:** Copy [pages-workflow.example.yml](./deploy/pages-workflow.example.yml) to `.github/workflows/pages.yml`, enable **Pages → GitHub Actions** in repository settings, and push. All links and fonts use relative paths (`./assets/...`), so subpath hosting works identically.
- **Cloudflare Pages:** Connect the repo with build command `node site/scripts/build.mjs` and output directory `site/dist`.
