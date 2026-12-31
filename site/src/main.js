// stampd. landing site — progressive enhancement following B7 & B11
document.documentElement.classList.add('js-enabled');

const prefersReduced = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false;

// 1. Mobile menu panel (animated morph toggle, staggered links, Escape restores focus)
const menuToggle = document.getElementById('menu-toggle');
const mobilePanel = document.getElementById('mobile-panel');

if (menuToggle && mobilePanel) {
  const closeMenu = (restoreFocus = false) => {
    mobilePanel.classList.remove('is-open');
    mobilePanel.setAttribute('aria-hidden', 'true');
    menuToggle.setAttribute('aria-expanded', 'false');
    document.body.style.overflow = '';
    if (restoreFocus) menuToggle.focus();
  };

  menuToggle.addEventListener('click', () => {
    const isOpen = mobilePanel.classList.contains('is-open');
    if (isOpen) {
      closeMenu(false);
    } else {
      mobilePanel.classList.add('is-open');
      mobilePanel.setAttribute('aria-hidden', 'false');
      menuToggle.setAttribute('aria-expanded', 'true');
      document.body.style.overflow = 'hidden';
    }
  });

  mobilePanel.querySelectorAll('a').forEach((link) => {
    link.addEventListener('click', () => closeMenu(false));
  });

  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && mobilePanel.classList.contains('is-open')) {
      closeMenu(true);
    }
  });
}

// 2. Scroll reveals (IntersectionObserver, once, base curve)
const revealEls = Array.from(document.querySelectorAll('.reveal'));
if (prefersReduced || !('IntersectionObserver' in window)) {
  revealEls.forEach((el) => el.classList.add('is-visible'));
} else {
  const revealObs = new IntersectionObserver(
    (entries) => {
      entries.forEach((entry) => {
        if (entry.isIntersecting) {
          entry.target.classList.add('is-visible');
          revealObs.unobserve(entry.target);
        }
      });
    },
    { threshold: 0.01, rootMargin: '0px 0px -24px 0px' },
  );
  revealEls.forEach((el) => revealObs.observe(el));
}

// 3. Mandatory B11 word by word tagline reveal (rAF throttled, reduced motion safe)
const taglineWords = Array.from(document.querySelectorAll('[data-tagline-word]'));
const taglineSection = document.getElementById('tagline-reveal');

if (taglineWords.length > 0 && taglineSection) {
  if (prefersReduced) {
    taglineWords.forEach((w) => w.classList.add('is-active'));
  } else {
    let ticking = false;
    const updateTagline = () => {
      ticking = false;
      const rect = taglineSection.getBoundingClientRect();
      const vh = window.innerHeight || 800;
      const start = vh * 0.85;
      const end = vh * 0.25;
      const progress = Math.max(0, Math.min(1, (start - rect.top) / (start - end + rect.height * 0.45)));
      const activeCount = Math.round(progress * taglineWords.length);
      taglineWords.forEach((word, i) => {
        word.classList.toggle('is-active', i < activeCount);
      });
    };

    const onScroll = () => {
      if (!ticking) {
        ticking = true;
        window.requestAnimationFrame(updateTagline);
      }
    };

    window.addEventListener('scroll', onScroll, { passive: true });
    window.addEventListener('resize', onScroll, { passive: true });
    updateTagline();
  }
}

// 4. Active nav section highlighting
const navLinks = Array.from(document.querySelectorAll('.nav-link[href^="#"]'));
const trackedSections = navLinks
  .map((link) => document.querySelector(link.getAttribute('href')))
  .filter(Boolean);

if (navLinks.length > 0 && 'IntersectionObserver' in window) {
  const navObs = new IntersectionObserver(
    (entries) => {
      entries.forEach((entry) => {
        if (entry.isIntersecting) {
          const id = `#${entry.target.id}`;
          navLinks.forEach((l) => {
            if (l.getAttribute('href') === id) {
              l.setAttribute('aria-current', 'page');
            } else {
              l.removeAttribute('aria-current');
            }
          });
        }
      });
    },
    { threshold: 0.3 },
  );
  trackedSections.forEach((sec) => navObs.observe(sec));
}

// 5. Interactive workflow steps (with full keyboard support)
const stepCards = Array.from(document.querySelectorAll('[data-step-card]'));
const viewerImg = document.getElementById('viewer-img');
const viewerCap = document.getElementById('viewer-cap');

stepCards.forEach((card, idx) => {
  card.addEventListener('click', () => {
    const src = card.getAttribute('data-image');
    const alt = card.getAttribute('data-alt') || '';
    const cap = card.getAttribute('data-cap') || '';

    stepCards.forEach((c) => c.setAttribute('aria-selected', c === card ? 'true' : 'false'));
    if (viewerImg && src) {
      viewerImg.setAttribute('src', src);
      viewerImg.setAttribute('alt', alt);
    }
    if (viewerCap) viewerCap.textContent = cap;
  });

  card.addEventListener('keydown', (e) => {
    let next = -1;
    if (e.key === 'ArrowDown' || e.key === 'ArrowRight') next = (idx + 1) % stepCards.length;
    if (e.key === 'ArrowUp' || e.key === 'ArrowLeft') next = (idx - 1 + stepCards.length) % stepCards.length;
    if (e.key === 'Home') next = 0;
    if (e.key === 'End') next = stepCards.length - 1;
    if (next >= 0) {
      e.preventDefault();
      stepCards[next].click();
      stepCards[next].focus();
    }
  });
});

// 6. Fixed vs reviewed comparison slider
const range = document.getElementById('compare-range');
const overlay = document.getElementById('compare-overlay');
const bar = document.getElementById('compare-bar');
const btnFixed = document.getElementById('compare-btn-fixed');
const btnReviewed = document.getElementById('compare-btn-reviewed');

function applySplit(val) {
  const pct = Math.max(0, Math.min(100, Number(val)));
  if (overlay) overlay.style.clipPath = `inset(0 ${100 - pct}% 0 0)`;
  if (bar) bar.style.left = `${pct}%`;
  if (range && Number(range.value) !== pct) range.value = String(pct);
}

if (range) {
  applySplit(range.value || 50);
  range.addEventListener('input', (e) => applySplit(e.target.value));
  range.addEventListener('keydown', (e) => {
    if (e.key === 'Home') {
      e.preventDefault();
      applySplit(0);
    } else if (e.key === 'End') {
      e.preventDefault();
      applySplit(100);
    }
  });
}

btnFixed?.addEventListener('click', () => applySplit(100));
btnReviewed?.addEventListener('click', () => applySplit(0));

// 7. Client side validated feedback form (no fake backend)
const form = document.getElementById('feedback-form');
if (form) {
  const emailInput = document.getElementById('fb-email');
  const noteInput = document.getElementById('fb-note');
  const emailErr = document.getElementById('fb-email-err');
  const noteErr = document.getElementById('fb-note-err');
  const statusBox = document.getElementById('fb-status');
  const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

  form.addEventListener('submit', (e) => {
    e.preventDefault();
    let valid = true;
    const emailVal = String(emailInput?.value || '').trim();
    const noteVal = String(noteInput?.value || '').trim();

    if (!emailVal || !emailRegex.test(emailVal)) {
      valid = false;
      emailInput?.classList.add('is-error');
      if (emailErr) emailErr.textContent = 'Enter a valid email address before sending.';
    } else {
      emailInput?.classList.remove('is-error');
      if (emailErr) emailErr.textContent = '';
    }

    if (noteVal.length < 10) {
      valid = false;
      noteInput?.classList.add('is-error');
      if (noteErr) noteErr.textContent = 'Write at least 10 characters describing your feedback or request.';
    } else {
      noteInput?.classList.remove('is-error');
      if (noteErr) noteErr.textContent = '';
    }

    if (!valid) {
      if (statusBox) statusBox.hidden = true;
      return;
    }

    if (statusBox) {
      statusBox.hidden = false;
      statusBox.textContent = `Message validated for ${emailVal}. This static demo has no connected email backend yet, so nothing was stored or sent.`;
    }
    form.reset();
  });
}
