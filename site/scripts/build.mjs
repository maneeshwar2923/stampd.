/**
 * Zero dependency static site builder for site/dist/.
 * Follows landing-page-design Part A & Part B strictly.
 * Outputs relative paths so the site works identically on Vercel root "/" and subpaths.
 */
import fs from 'node:fs/promises';
import path from 'node:path';
import { resolveRelease } from './resolve-release.mjs';

const siteRoot = path.resolve('site');
const distDir = path.join(siteRoot, 'dist');
const config = JSON.parse(await fs.readFile(path.join(siteRoot, 'data', 'site.config.json'), 'utf8'));
const release = await resolveRelease(config);

await fs.rm(distDir, { recursive: true, force: true });
await fs.mkdir(distDir, { recursive: true });

await fs.cp(path.join(siteRoot, 'assets'), path.join(distDir, 'assets'), { recursive: true });
await fs.copyFile(path.join(siteRoot, 'src', 'styles.css'), path.join(distDir, 'styles.css'));
await fs.copyFile(path.join(siteRoot, 'src', 'main.js'), path.join(distDir, 'main.js'));
await fs.copyFile(path.join(siteRoot, 'vercel.json'), path.join(distDir, 'vercel.json'));

function esc(s) {
  return String(s)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

// Phosphor icons (regular weight, 256 viewBox) — no Material Icons
const ICONS = {
  shield: `<svg width="20" height="20" viewBox="0 0 256 256" fill="none" stroke="currentColor" stroke-width="16" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M216,56v56c0,96-88,120-88,120S40,208,40,112V56a8,8,0,0,1,8-8H208A8,8,0,0,1,216,56Z"/><polyline points="88 136 112 160 168 104"/></svg>`,
  folder: `<svg width="20" height="20" viewBox="0 0 256 256" fill="none" stroke="currentColor" stroke-width="16" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M216.89,208H39.38A7.4,7.4,0,0,1,32,200.62V80H216a8,8,0,0,1,8,8V200.89A7.11,7.11,0,0,1,216.89,208Z"/><path d="M32,80V56a8,8,0,0,1,8-8H92.69a8,8,0,0,1,5.65,2.34L128,80"/></svg>`,
  frame: `<svg width="20" height="20" viewBox="0 0 256 256" fill="none" stroke="currentColor" stroke-width="16" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><polyline points="168 48 208 48 208 88"/><polyline points="88 208 48 208 48 168"/><polyline points="208 168 208 208 168 208"/><polyline points="48 88 48 48 88 48"/></svg>`,
  eye: `<svg width="20" height="20" viewBox="0 0 256 256" fill="none" stroke="currentColor" stroke-width="16" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M128,56C48,56,16,128,16,128s32,72,112,72,112-72,112-72S208,56,128,56Z"/><circle cx="128" cy="128" r="32"/></svg>`,
  xCircle: `<svg class="lead-icon" width="20" height="20" viewBox="0 0 256 256" fill="none" stroke="currentColor" stroke-width="16" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="128" cy="128" r="96"/><line x1="160" y1="96" x2="96" y2="160"/><line x1="96" y1="96" x2="160" y2="160"/></svg>`,
  checkCircle: `<svg class="lead-icon" width="20" height="20" viewBox="0 0 256 256" fill="none" stroke="currentColor" stroke-width="16" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="128" cy="128" r="96"/><polyline points="88 136 112 160 168 104"/></svg>`,
  check: `<svg width="16" height="16" viewBox="0 0 256 256" fill="none" stroke="currentColor" stroke-width="18" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><polyline points="40 144 96 200 224 72"/></svg>`,
  plus: `<svg class="faq-chevron" width="20" height="20" viewBox="0 0 256 256" fill="none" stroke="currentColor" stroke-width="16" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><line x1="40" y1="128" x2="216" y2="128"/><line x1="128" y1="40" x2="128" y2="216"/></svg>`,
  arrowRight: `<svg width="16" height="16" viewBox="0 0 256 256" fill="none" stroke="currentColor" stroke-width="18" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><line x1="40" y1="128" x2="216" y2="128"/><polyline points="144 56 216 128 144 200"/></svg>`,
};

const primaryAttr = release.isExternal ? ' rel="noopener noreferrer"' : '';
const hasVerifiedPublicRepo = release.mode !== 'local-only';
const releaseHint =
  release.mode === 'installer'
    ? [release.version, release.arch, release.sizeLabel].filter(Boolean).join(' · ')
    : release.mode === 'releases-page'
      ? [release.version, 'Choose your build on GitHub Releases'].filter(Boolean).join(' · ')
      : release.mode === 'repo-only'
        ? 'Source code available · Windows installer pending public release'
        : 'Preview build · Direct download activates once the public release is live';

function sharedHead(title, description, pagePath = '') {
  const canonical = `${config.origin.replace(/\/$/, '')}${pagePath}`;
  return `<head>
    <meta charset="UTF-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1.0" />
    <title>${esc(title)}</title>
    <meta name="description" content="${esc(description)}" />
    <link rel="icon" type="image/svg+xml" href="./assets/icon.svg" />
    <link rel="icon" type="image/png" sizes="32x32" href="./assets/favicon-32.png" />
    <link rel="canonical" href="${esc(canonical)}" />
    <meta property="og:title" content="${esc(title)}" />
    <meta property="og:description" content="${esc(description)}" />
    <meta property="og:type" content="website" />
    <meta property="og:image" content="${esc(config.origin.replace(/\/$/, ''))}/assets/img/social.jpg" />
    <meta name="twitter:card" content="summary_large_image" />
    <meta name="twitter:title" content="${esc(title)}" />
    <meta name="twitter:description" content="${esc(description)}" />
    <link rel="preload" href="./assets/fonts/geist-sans-600.woff2" as="font" type="font/woff2" crossorigin />
    <link rel="preload" href="./assets/fonts/geist-sans-400.woff2" as="font" type="font/woff2" crossorigin />
    <link rel="stylesheet" href="./styles.css" />
  </head>`;
}

function sharedNav(currentPage = 'home') {
  const isHome = currentPage === 'home';
  const homeHref = isHome ? '#top' : './';
  const howHref = isHome ? '#how' : './#how';
  const benefitsHref = isHome ? '#benefits' : './#benefits';
  const faqHref = isHome ? '#faq' : './#faq';
  const ctaHref = isHome ? release.href : release.isExternal ? release.href : './#how';

  return `
    <a class="skip-link button-sm" href="#main">Skip to content</a>

    <div class="nav-wrap">
      <header class="nav-bar" aria-label="Site header">
        <a href="${homeHref}" class="brand-mark heading-6" aria-label="stampd. home">stampd<span class="brand-dot">.</span></a>
        <nav class="nav-links" aria-label="Primary navigation">
          <a class="nav-link title-4" href="${benefitsHref}">Benefits</a>
          <a class="nav-link title-4" href="${howHref}">How it works</a>
          <a class="nav-link title-4" href="${faqHref}">FAQ</a>
          ${hasVerifiedPublicRepo ? `<a class="nav-link title-4" href="${esc(config.repoUrl)}" rel="noopener noreferrer">GitHub</a>` : ''}
          <a class="btn btn-primary btn-pill button-sm" href="${esc(ctaHref)}"${primaryAttr}>${esc(release.label)}</a>
        </nav>
        <button id="menu-toggle" class="menu-toggle" type="button" aria-label="Toggle menu" aria-expanded="false" aria-controls="mobile-panel">
          <span class="menu-line top" aria-hidden="true"></span>
          <span class="menu-line bottom" aria-hidden="true"></span>
        </button>
      </header>
    </div>

    <nav id="mobile-panel" class="mobile-panel" aria-label="Mobile navigation" aria-hidden="true">
      <a class="mobile-panel-link title-1" href="${benefitsHref}"><span>Benefits</span>${ICONS.arrowRight}</a>
      <a class="mobile-panel-link title-1" href="${howHref}"><span>How it works</span>${ICONS.arrowRight}</a>
      <a class="mobile-panel-link title-1" href="${faqHref}"><span>FAQ</span>${ICONS.arrowRight}</a>
      <a class="mobile-panel-link title-1" href="./privacy.html"><span>Privacy</span>${ICONS.arrowRight}</a>
      <a class="mobile-panel-link title-1" href="${esc(ctaHref)}"${primaryAttr}><span>${esc(release.label)}</span>${ICONS.arrowRight}</a>
    </nav>
  `;
}

function sharedFooter(currentPage = 'home') {
  const isHome = currentPage === 'home';
  return `
    <footer class="site-footer">
      <div class="container">
        <div class="footer-inner">
          <a href="${isHome ? '#top' : './'}" class="brand-mark title-1" aria-label="stampd. home">stampd<span class="brand-dot">.</span></a>
          <div class="footer-links">
            <a class="caption-1" href="${isHome ? '#benefits' : './#benefits'}">Benefits</a>
            <a class="caption-1" href="${isHome ? '#how' : './#how'}">How it works</a>
            <a class="caption-1" href="${isHome ? '#faq' : './#faq'}">FAQ</a>
            <a class="caption-1" href="./privacy.html"${currentPage === 'privacy' ? ' aria-current="page"' : ''}>Privacy</a>
            <a class="caption-1" href="./terms.html"${currentPage === 'terms' ? ' aria-current="page"' : ''}>Terms</a>
            ${hasVerifiedPublicRepo ? `<a class="caption-1" href="${esc(config.repoUrl)}" rel="noopener noreferrer">GitHub</a>` : ''}
          </div>
          <span class="caption-2 dim">No tracking · Local first</span>
        </div>
        <p class="caption-5 footer-credit">
          © 2026 stampd. · Made by <a href="https://github.com/maneeshwar2923" target="_blank" rel="noopener noreferrer">Maneeshwar Elumalai</a> · Open source software
        </p>
      </div>
    </footer>
  `;
}

// Build B11 word by word tagline spans
const taglineHtml = config.taglineRevealLines
  .map((line) =>
    line
      .split(/\s+/)
      .filter(Boolean)
      .map((w) => `<span class="tagline-word" data-tagline-word>${esc(w)}</span>`)
      .join(' '),
  )
  .join('<br />');

// FAQ JSON-LD schema for AEO
const faqJsonLd = JSON.stringify({
  '@context': 'https://schema.org',
  '@type': 'FAQPage',
  mainEntity: config.faq.map((item) => ({
    '@type': 'Question',
    name: item.q,
    acceptedAnswer: { '@type': 'Answer', text: item.a },
  })),
});

const benefitsHtml = config.benefits
  .map(
    (b) => `
      <article class="benefit-card">
        <span class="icon-chip">${ICONS[b.icon] ?? ICONS.check}</span>
        <h3 class="heading-5">${esc(b.title)}</h3>
        <p class="body-3 muted">${esc(b.detail)}</p>
      </article>`,
  )
  .join('\n');

const chaptersHtml = config.chapters
  .map(
    (c, idx) => `
      <button
        type="button"
        class="step-card"
        role="tab"
        aria-selected="${idx === 0 ? 'true' : 'false'}"
        data-step-card
        data-image="${esc(c.image)}"
        data-alt="${esc(c.alt)}"
        data-cap="${esc(`${c.step} · ${c.title}`)}"
      >
        <span class="caption-3 mono-data step-num">${esc(c.step)}</span>
        <span class="heading-6">${esc(c.title)}</span>
        <span class="body-6 muted">${esc(c.copy)}</span>
        <img class="step-fallback-img" src="${esc(c.image)}" alt="${esc(c.alt)}" width="1440" height="900" loading="lazy" />
      </button>`,
  )
  .join('\n');

const indexHtml = `<!doctype html>
<html lang="en">
  ${sharedHead(`stampd. — ${config.tagline}`, config.metaDescription, '/')}
  <body>
    <script type="application/ld+json">${faqJsonLd}</script>
    ${sharedNav('home')}

    <main id="main">
      <!-- 1. HERO (A2: H1, sub, ONE primary CTA, proof signal, visual) -->
      <section id="top" class="hero">
        <div class="container">
          <div class="hero-inner">
            <p class="hero-pill caption-4">
              <span class="hero-dot" aria-hidden="true"></span>
              <span>Free and open source · Works offline</span>
            </p>
            <h1 class="heading-1 hero-heading">
              <span class="hero-line">${esc(config.heroHeadlineLines[0])}</span>
              <span class="hero-line">${esc(config.heroHeadlineLines[1])}</span>
            </h1>
            <p class="body-3 hero-sub">${esc(config.heroSubheadline)}</p>
            <div class="hero-cta-row">
              <a class="btn btn-primary button-lg" href="${esc(release.href)}"${primaryAttr}>
                <span>${esc(release.label)}</span>
                ${ICONS.arrowRight}
              </a>
              <p class="caption-2 dim">${esc(config.proofSignal)}</p>
            </div>
          </div>

          <figure style="margin:0">
            <div class="hero-frame-outer">
              <div class="hero-frame-inner">
                <img
                  class="hero-img-desktop"
                  src="./assets/img/workspace-wide.webp"
                  alt="stampd. desktop application showing a four folder demo queue, live photo preview, and placement inspector."
                  width="1440"
                  height="900"
                  fetchpriority="high"
                />
                <img
                  class="hero-img-mobile"
                  src="./assets/img/workspace-mobile.webp"
                  alt="Cropped view of the stampd. desktop workspace centered on the live photo preview and review toolbar."
                  width="780"
                  height="650"
                  fetchpriority="high"
                />
              </div>
            </div>
            <figcaption class="caption-5 frame-note">
              Real desktop app capture using fictional folders and neutral demo canvases. ${esc(releaseHint)}
            </figcaption>
          </figure>
        </div>
      </section>

      <!-- 2. PROBLEM TO SOLUTION -->
      <section class="section reveal" aria-labelledby="problem-heading">
        <div class="container">
          <div class="section-head">
            <span class="caption-3 dim">Why it exists</span>
            <h2 id="problem-heading" class="heading-2">${esc(config.problemVsSolution.heading)}</h2>
            <p class="body-3 muted">${esc(config.problemVsSolution.subheadline)}</p>
          </div>
          <div class="compare-grid">
            <article class="surface-card">
              <h3 class="title-1">Typical watermark tools</h3>
              <ul class="icon-list">
                ${config.problemVsSolution.problems.map((p) => `<li class="body-3">${ICONS.xCircle}<span>${esc(p)}</span></li>`).join('\n')}
              </ul>
            </article>
            <article class="surface-card highlight">
              <h3 class="title-1">With stampd. on your computer</h3>
              <ul class="icon-list">
                ${config.problemVsSolution.solutions.map((s) => `<li class="body-3">${ICONS.checkCircle}<span>${esc(s)}</span></li>`).join('\n')}
              </ul>
            </article>
          </div>
        </div>
      </section>

      <!-- 3. BENEFITS -->
      <section id="benefits" class="section reveal" aria-labelledby="benefits-heading">
        <div class="container">
          <div class="section-head">
            <span class="caption-3 dim">Benefits</span>
            <h2 id="benefits-heading" class="heading-2">Built for real photo batches</h2>
            <p class="body-3 muted">Whether you deliver events, portraits, products, travel, or client shoots, every feature protects your originals and folder order.</p>
          </div>
          <div class="benefits-grid">
            ${benefitsHtml}
          </div>
        </div>
      </section>

      <!-- 4. MANDATORY TAGLINE REVEAL (B11) -->
      <section id="tagline-reveal" class="tagline-section" aria-label="Core promise">
        <div class="container">
          <p class="heading-2 tagline-reveal">${taglineHtml}</p>
        </div>
      </section>

      <!-- 5. HOW IT WORKS (3 steps + interactive viewer) -->
      <section id="how" class="section reveal" aria-labelledby="how-heading">
        <div class="container">
          <div class="section-head">
            <span class="caption-3 dim">How it works</span>
            <h2 id="how-heading" class="heading-2">Three steps from folder to export</h2>
            <p class="body-3 muted">Open once, set your mark once, and hand back the same organized tree.</p>
          </div>
          <div class="workflow-grid">
            <div class="viewer-outer">
              <div class="viewer-inner">
                <img
                  id="viewer-img"
                  src="./assets/img/workspace-wide.webp"
                  alt="Desktop app workspace showing a four folder demo queue, live photo preview, and placement inspector."
                  width="1440"
                  height="900"
                  loading="lazy"
                />
              </div>
              <p id="viewer-cap" class="caption-2 viewer-caption">01 · Bring in the whole batch</p>
            </div>
            <div class="steps-list" role="tablist" aria-label="Workflow steps">
              ${chaptersHtml}
            </div>
          </div>
        </div>
      </section>

      <!-- 6. PROOF, PLACEMENT COMPARISON & SPECS -->
      <section class="section reveal" aria-labelledby="proof-heading">
        <div class="container">
          <div class="section-head">
            <span class="caption-3 dim">Proof and specs</span>
            <h2 id="proof-heading" class="heading-2">Transparent by design</h2>
            <p class="body-3 muted">No invented download metrics or fake customer quotes. Just verifiable facts about how the desktop build runs today.</p>
          </div>

          <div class="proof-grid">
            ${config.proofFacts
              .map(
                (f) => `
                  <article class="stat-card">
                    <span class="heading-3 mono-data">${esc(f.value)}</span>
                    <p class="caption-2 muted">${esc(f.label)}</p>
                  </article>`,
              )
              .join('\n')}
          </div>

          <div class="slider-grid">
            <div class="compare-outer">
              <div class="compare-box">
                <img
                  class="compare-img"
                  src="./assets/img/reviewed-landscape.webp"
                  alt="Demo canvas with watermark placed on a clean upper right area."
                  width="1280"
                  height="854"
                  loading="lazy"
                />
                <div id="compare-overlay" class="compare-overlay">
                  <img
                    class="compare-img"
                    src="./assets/img/fixed-landscape.webp"
                    alt="Identical demo canvas with watermark fixed over the busy bottom right corner."
                    width="1280"
                    height="854"
                    loading="lazy"
                  />
                </div>
                <div id="compare-bar" class="compare-bar" aria-hidden="true"></div>
                <span class="caption-3 compare-badge left">Fixed</span>
                <span class="caption-3 compare-badge right">Reviewed</span>
              </div>
              <div class="compare-controls">
                <button id="compare-btn-fixed" class="btn btn-secondary button-sm" type="button">Fixed</button>
                <label class="sr-only" for="compare-range">Compare fixed and reviewed watermark placement</label>
                <input id="compare-range" class="compare-range" type="range" min="0" max="100" value="50" />
                <button id="compare-btn-reviewed" class="btn btn-secondary button-sm" type="button">Reviewed</button>
              </div>
            </div>

            <aside style="display:flex;flex-direction:column;gap:16px">
              <h3 class="heading-4">Check contrast before stamping</h3>
              <p class="body-3 muted">Every placement mode runs locally on your computer without cloud inference. Strict keeps your chosen corner, adaptive checks nearby offsets up to 12%, and intelligent searches a 13 by 13 grid for the cleanest spot.</p>
              <p class="caption-2 dim">Slider shows identically framed demo outputs comparing a busy corner against a reviewed position.</p>
            </aside>
          </div>

          <div class="specs-grid">
            ${config.specs
              .map(
                (s) => `
                  <article class="spec-card">
                    <span class="title-4">${esc(s.key)}</span>
                    <p class="caption-2 muted mono-data">${esc(s.value)}</p>
                  </article>`,
              )
              .join('\n')}
          </div>
        </div>
      </section>

      <!-- 7. FAQ (8 questions + FAQPage schema) -->
      <section id="faq" class="section reveal" aria-labelledby="faq-heading">
        <div class="container">
          <div class="section-head">
            <span class="caption-3 dim">FAQ</span>
            <h2 id="faq-heading" class="heading-2">Questions before you install</h2>
            <p class="body-3 muted">Straight answers on safety, folder handling, formats, and open source licensing.</p>
          </div>
          <div class="faq-grid">
            ${config.faq
              .map(
                (item) => `
                  <details class="faq-card">
                    <summary class="title-3"><span>${esc(item.q)}</span>${ICONS.plus}</summary>
                    <p class="body-6 faq-answer">${esc(item.a)}</p>
                  </details>`,
              )
              .join('\n')}
          </div>
        </div>
      </section>

      <!-- 8. CLIENT SIDE VALIDATED FEEDBACK FORM (B9/B10 honest static demo) -->
      <section class="section reveal" aria-labelledby="feedback-heading">
        <div class="container">
          <div class="contact-grid">
            <div style="display:flex;flex-direction:column;gap:16px">
              <span class="caption-3 dim">Feedback</span>
              <h2 id="feedback-heading" class="heading-3">Tell us what format or feature you need next</h2>
              <p class="body-3 muted">macOS packaging, custom presets, or edge cases from your shoots. Share a note below to test inline validation in this static demo.</p>
              <p class="caption-2 dim">This demo form validates locally in your browser and stores nothing.</p>
            </div>
            <form id="feedback-form" class="surface-card" novalidate>
              <div class="field">
                <label class="title-4" for="fb-email">Email address</label>
                <input class="input" id="fb-email" name="email" type="email" placeholder="you@studio.com" autocomplete="email" required />
                <span id="fb-email-err" class="caption-2 form-error" role="alert"></span>
              </div>
              <div class="field">
                <label class="title-4" for="fb-note">Your note</label>
                <textarea class="input" id="fb-note" name="note" rows="4" placeholder="Example: looking for macOS DMG builds and faster WebP batch export." required></textarea>
                <span id="fb-note-err" class="caption-2 form-error" role="alert"></span>
              </div>
              <button class="btn btn-primary button-md" type="submit">Validate message</button>
              <div id="fb-status" class="caption-2 form-status" role="status" aria-live="polite" hidden></div>
            </form>
          </div>
        </div>
      </section>

      <!-- 9. RISK REVERSAL & FINAL CTA (identical to top) -->
      <section class="section-tight reveal" aria-labelledby="cta-heading">
        <div class="container">
          <div class="cta-card">
            <h2 id="cta-heading" class="heading-2" style="max-width:680px">Ready to watermark your next batch?</h2>
            <p class="body-3 muted" style="max-width:680px">Free forever, runs locally offline, and leaves every original file exactly where you saved it.</p>
            <div class="assurance-row caption-2">
              <span class="assurance-item">${ICONS.check}<span>No account required</span></span>
              <span class="assurance-item">${ICONS.check}<span>No cloud uploads</span></span>
              <span class="assurance-item">${ICONS.check}<span>Originals stay read only</span></span>
            </div>
            <a class="btn btn-primary button-lg" href="${esc(release.href)}"${primaryAttr}>
              <span>${esc(release.label)}</span>
              ${ICONS.arrowRight}
            </a>
            <p class="caption-5 dim">${esc(releaseHint)}</p>
          </div>
        </div>
      </section>
    </main>

    ${sharedFooter('home')}
    <script type="module" src="./main.js"></script>
  </body>
</html>
`;

const privacyHtml = `<!doctype html>
<html lang="en">
  ${sharedHead('Privacy — stampd.', 'How stampd. and this landing site handle data locally with zero tracking.', '/privacy.html')}
  <body>
    ${sharedNav('privacy')}
    <main id="main" class="legal-shell">
      <article class="legal-card">
        <span class="caption-3 dim">Privacy</span>
        <h1 class="heading-2">Privacy policy</h1>
        <p class="body-3 muted">stampd. is designed so your photos never leave your computer. This static landing site uses no cookies, analytics scripts, ad pixels, or external fonts.</p>
        <h2 class="heading-5">Desktop app</h2>
        <p class="body-3 muted">All folder scanning, watermark placement checks, and exports run locally on your device. No account or cloud upload is required. Checking for updates is opt in.</p>
        <h2 class="heading-5">Demo feedback form</h2>
        <p class="body-3 muted">The form on this preview site runs validation strictly inside your browser and does not transmit or save submitted entries.</p>
        <div>
          <a class="btn btn-secondary button-md" href="./">Back to home</a>
        </div>
      </article>
    </main>
    ${sharedFooter('privacy')}
    <script type="module" src="./main.js"></script>
  </body>
</html>
`;

const termsHtml = `<!doctype html>
<html lang="en">
  ${sharedHead('Terms — stampd.', 'Open source terms and usage notes for stampd.', '/terms.html')}
  <body>
    ${sharedNav('terms')}
    <main id="main" class="legal-shell">
      <article class="legal-card">
        <span class="caption-3 dim">Terms</span>
        <h1 class="heading-2">Terms of use</h1>
        <p class="body-3 muted">stampd. is free open source software. The project package declares the MIT license, and a root LICENSE file is queued for the public release.</p>
        <h2 class="heading-5">No warranty</h2>
        <p class="body-3 muted">The software is provided as is without warranty of any kind. Always keep backups of important client photographs before running any batch workflow.</p>
        <h2 class="heading-5">Unsigned installers</h2>
        <p class="body-3 muted">Current Windows installers are built unsigned without a commercial certificate, so Windows SmartScreen may display a prompt on first launch.</p>
        <div>
          <a class="btn btn-secondary button-md" href="./">Back to home</a>
        </div>
      </article>
    </main>
    ${sharedFooter('terms')}
    <script type="module" src="./main.js"></script>
  </body>
</html>
`;

const notFoundHtml = `<!doctype html>
<html lang="en">
  ${sharedHead('Page not found — stampd.', 'The page you requested could not be found.', '/404.html')}
  <body>
    ${sharedNav('404')}
    <main id="main" class="legal-shell">
      <article class="legal-card" style="text-align:center;align-items:center">
        <span class="heading-1 mono-data" style="color:var(--brand-dot)">404</span>
        <h1 class="heading-3">Page not found</h1>
        <p class="body-3 muted" style="max-width:440px">That address does not exist on this site. Return to the main page to explore stampd.</p>
        <a class="btn btn-primary button-md" href="./">Back to home</a>
      </article>
    </main>
    ${sharedFooter('404')}
    <script type="module" src="./main.js"></script>
  </body>
</html>
`;

await fs.writeFile(path.join(distDir, 'index.html'), indexHtml, 'utf8');
await fs.writeFile(path.join(distDir, 'privacy.html'), privacyHtml, 'utf8');
await fs.writeFile(path.join(distDir, 'terms.html'), termsHtml, 'utf8');
await fs.writeFile(path.join(distDir, '404.html'), notFoundHtml, 'utf8');
await fs.writeFile(path.join(distDir, 'robots.txt'), `User-agent: *\nAllow: /\nSitemap: ${config.origin.replace(/\/$/, '')}/sitemap.xml\n`, 'utf8');
await fs.writeFile(
  path.join(distDir, 'sitemap.xml'),
  `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n  <url><loc>${config.origin.replace(/\/$/, '')}/</loc></url>\n  <url><loc>${config.origin.replace(/\/$/, '')}/privacy.html</loc></url>\n  <url><loc>${config.origin.replace(/\/$/, '')}/terms.html</loc></url>\n</urlset>\n`,
  'utf8',
);

console.log(`Built site/dist/ (release mode: ${release.mode} — ${release.notes})`);
