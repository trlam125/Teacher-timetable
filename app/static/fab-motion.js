/**
 * FabMotion - Floating Action Buttons Convergence & Glide Orchestrator
 *
 * Choreography:
 * 1. Single continuous 400ms phase on open: buttons converge smoothly to the bottom dock
 *    while the target popup/panel expands immediately from the docked center.
 * 2. Single continuous 400ms phase on close: popup collapses into the button while all
 *    buttons glide smoothly back to their static resting positions.
 * 3. Subtle translucent wake trail renders strictly UNDERNEATH moving buttons (z-index < FABs),
 *    interpolated along the actual travel path so stationary buttons never flash.
 */
(function () {
  if (window.FabMotion) return;

  const CONFIG = {
    duration: 400
  };

  const PROFILES = {
    helpTourFab: {
      gradient: 'linear-gradient(135deg, #38bdf8 0%, #6366f1 52%, #a855f7 100%)',
      glow: 'rgba(99, 102, 241, 0.28)',
      borderGlow: 'rgba(199, 210, 254, 0.24)'
    },
    generalChatFab: {
      gradient: 'linear-gradient(135deg, #4f46e5 0%, #7c3aed 100%)',
      glow: 'rgba(99, 102, 241, 0.28)',
      borderGlow: 'rgba(199, 210, 254, 0.24)'
    },
    chatbotFab: {
      gradient: 'linear-gradient(135deg, #38bdf8 0%, #a855f7 50%, #f43f5e 100%)',
      glow: 'rgba(168, 85, 247, 0.26)',
      borderGlow: 'rgba(233, 213, 255, 0.24)'
    }
  };

  let isAnimating = false;
  let activeFab = null;
  let activePopup = null;
  const baselineRects = new Map();
  let pendingTrailTimers = [];

  function clearPendingTrails() {
    for (const timer of pendingTrailTimers) {
      clearTimeout(timer);
    }
    pendingTrailTimers = [];
  }

  /**
   * Compute untransformed static viewport coordinates for a fixed FAB,
   * immune to scale(0.92) or mid-flight CSS transform transitions.
   */
  function computeStaticRect(el) {
    const computed = window.getComputedStyle(el);
    const width = el.offsetWidth || parseFloat(computed.width) || 48;
    const height = el.offsetHeight || parseFloat(computed.height) || 48;
    const right = parseFloat(computed.right);
    const bottom = parseFloat(computed.bottom);
    const left = Number.isFinite(right)
      ? window.innerWidth - right - width
      : el.offsetLeft;
    const top = Number.isFinite(bottom)
      ? window.innerHeight - bottom - height
      : el.offsetTop;
    return { left, top, width, height };
  }

  function getBaselineRect(el) {
    if (!baselineRects.has(el)) {
      baselineRects.set(el, computeStaticRect(el));
    }
    return baselineRects.get(el);
  }

  function getBaselineTop(el) {
    return getBaselineRect(el).top;
  }

  function updateAllBaselines() {
    baselineRects.clear();
    const fabs = [
      document.getElementById('helpTourFab'),
      document.getElementById('generalChatFab'),
      document.getElementById('chatbotFab')
    ].filter(Boolean);

    fabs.forEach(el => {
      baselineRects.set(el, computeStaticRect(el));
    });
  }

  function getFabList() {
    const list = [
      document.getElementById('helpTourFab'),
      document.getElementById('generalChatFab'),
      document.getElementById('chatbotFab')
    ].filter(Boolean);

    return list.sort((a, b) => getBaselineTop(a) - getBaselineTop(b));
  }

  window.addEventListener('resize', updateAllBaselines);
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', updateAllBaselines);
  } else {
    updateAllBaselines();
  }

  function isEffectsDisabled() {
    return (
      document.documentElement.classList.contains('disable-effects') ||
      localStorage.getItem('disable_effects') === 'true' ||
      Boolean(window.matchMedia?.('(prefers-reduced-motion: reduce)')?.matches)
    );
  }

  /**
   * Spawn a soft, subtle wake droplet strictly underneath the FAB stack (z-index: 895).
   */
  function spawnGhostEcho(left, top, width, height, profile) {
    if (!width || !height) return;

    const echo = document.createElement('div');
    echo.className = 'fab-ghost-echo';
    echo.style.left = `${Math.round(left)}px`;
    echo.style.top = `${Math.round(top)}px`;
    echo.style.width = `${Math.round(width)}px`;
    echo.style.height = `${Math.round(height)}px`;
    echo.style.background = profile?.gradient || 'linear-gradient(135deg, #4f46e5, #7c3aed)';
    echo.style.setProperty('--echo-glow', profile?.glow || 'rgba(99, 102, 241, 0.24)');
    echo.style.borderColor = profile?.borderGlow || 'rgba(255, 255, 255, 0.2)';

    document.body.appendChild(echo);
    setTimeout(() => echo.remove(), 270);
  }

  /**
   * Spawn a delicate wake trail behind a button ONLY when it actually travels >= 14px.
   * Droplets are placed along the real trajectory in the button's wake, never popping
   * late at the old starting spot after arrival.
   */
  function spawnWakeForMove(btn, fromTop, toTop, profileOverride = null) {
    if (isEffectsDisabled() || !btn) return;
    const distance = toTop - fromTop;
    if (Math.abs(distance) < 14) return;

    const base = getBaselineRect(btn);
    if (!base.width || !base.height) return;
    const profile = profileOverride || PROFILES[btn.id] || PROFILES.generalChatFab;

    const steps = [
      { delay: 28, progress: 0.2 },
      { delay: 74, progress: 0.46 },
      { delay: 122, progress: 0.7 }
    ];

    for (const step of steps) {
      const timer = setTimeout(() => {
        spawnGhostEcho(
          base.left,
          fromTop + distance * step.progress,
          base.width,
          base.height,
          profile
        );
      }, step.delay);
      pendingTrailTimers.push(timer);
    }
  }

  /**
   * Align popup's transform-origin to the exact center of the trigger FAB at targetTopOverride.
   */
  function alignPopupToFab(popupEl, triggerFab, targetTopOverride = null) {
    if (!popupEl || !triggerFab) return;
    if (window.innerWidth <= 768 && popupEl.id === 'chatbotPopup') return;

    const computed = window.getComputedStyle(popupEl);
    const right = parseFloat(computed.right) || 24;
    const bottom = parseFloat(computed.bottom) || 104;
    const popupWidth = popupEl.offsetWidth || 420;
    const popupHeight = popupEl.offsetHeight || 600;

    const unscaledLeft = window.innerWidth - right - popupWidth;
    const unscaledTop = window.innerHeight - bottom - popupHeight;

    const base = getBaselineRect(triggerFab);
    const currentY = parseFloat(triggerFab.dataset.motionY || 0);
    const fabCenterX = base.left + base.width / 2;
    const currentFabTop = (targetTopOverride !== null && targetTopOverride !== undefined)
      ? targetTopOverride
      : base.top + currentY;
    const fabCenterY = currentFabTop + base.height / 2;

    const originX = Math.round(fabCenterX - unscaledLeft);
    const originY = Math.round(fabCenterY - unscaledTop);

    popupEl.style.transformOrigin = `${originX}px ${originY}px`;
    popupEl.style.setProperty('--fab-origin-x', `${originX}px`);
    popupEl.style.setProperty('--fab-origin-y', `${originY}px`);
  }

  /**
   * MASTER OPEN CHOREOGRAPHY (Single fluid phase)
   */
  async function open(triggerFab, popupEl, options = {}) {
    if (isAnimating) return;
    isAnimating = true;
    clearPendingTrails();

    if (isEffectsDisabled()) {
      if (activePopup && activePopup !== popupEl) {
        activePopup.classList.remove('is-open');
        activePopup.setAttribute('aria-hidden', 'true');
      }
      activeFab = triggerFab;
      activePopup = popupEl;
      if (popupEl) {
        popupEl.classList.add('is-open');
        popupEl.setAttribute('aria-hidden', 'false');
      }
      triggerFab.setAttribute('aria-expanded', 'true');
      triggerFab.classList.add('is-on-top');
      if (typeof options.onOpenStart === 'function') options.onOpenStart();
      if (typeof options.onOpened === 'function') options.onOpened();
      isAnimating = false;
      return;
    }

    if (activePopup && activePopup !== popupEl) {
      if (activeFab) alignPopupToFab(activePopup, activeFab);
      activePopup.classList.remove('is-open');
      activePopup.setAttribute('aria-hidden', 'true');
    }

    updateAllBaselines();
    const fabs = getFabList();
    if (fabs.length === 0) {
      isAnimating = false;
      return;
    }

    const lastFab = fabs[fabs.length - 1];
    const lastTop = getBaselineTop(lastFab);
    const profile = PROFILES[triggerFab.id] || PROFILES.generalChatFab;

    activeFab = triggerFab;
    activePopup = popupEl;

    if (popupEl) {
      alignPopupToFab(popupEl, triggerFab, lastTop);
      popupEl.classList.add('is-open');
      popupEl.setAttribute('aria-hidden', 'false');
    }
    triggerFab.setAttribute('aria-expanded', 'true');
    triggerFab.classList.add('is-on-top');
    triggerFab.classList.remove('is-stacked-behind');

    if (typeof options.onOpenStart === 'function') options.onOpenStart();

    for (const btn of fabs) {
      const baseTop = getBaselineTop(btn);
      const prevDelta = parseFloat(btn.dataset.motionY || 0);
      const fromTop = baseTop + prevDelta;
      const finalDelta = lastTop - baseTop;

      btn.classList.add('anim-motion');

      if (btn === triggerFab) {
        spawnWakeForMove(btn, fromTop, lastTop, profile);
        btn.style.transform = `translateY(${finalDelta}px) scale(1)`;
      } else {
        btn.classList.remove('is-on-top', 'is-glowing');
        btn.setAttribute('aria-expanded', 'false');
        btn.classList.add('is-stacked-behind');
        spawnWakeForMove(btn, fromTop, lastTop, PROFILES[btn.id] || profile);
        btn.style.transform = `translateY(${finalDelta}px) scale(0.92)`;
      }
      btn.dataset.motionY = `${finalDelta}`;
    }

    await new Promise(r => setTimeout(r, CONFIG.duration));
    if (typeof options.onOpened === 'function') options.onOpened();
    isAnimating = false;
  }

  /**
   * MASTER CLOSE CHOREOGRAPHY (Single fluid reverse phase)
   */
  async function close(triggerFab, popupEl, options = {}) {
    if (isAnimating) return;
    isAnimating = true;
    clearPendingTrails();

    if (isEffectsDisabled()) {
      if (popupEl) {
        popupEl.classList.remove('is-open');
        popupEl.setAttribute('aria-hidden', 'true');
      }
      triggerFab.setAttribute('aria-expanded', 'false');
      activeFab = null;
      activePopup = null;
      if (typeof options.onClosed === 'function') options.onClosed();
      isAnimating = false;
      return;
    }

    updateAllBaselines();
    const fabs = getFabList();
    if (fabs.length === 0) {
      isAnimating = false;
      return;
    }

    const targetTop = getBaselineTop(triggerFab);

    if (popupEl) {
      alignPopupToFab(popupEl, triggerFab, targetTop);
      popupEl.classList.remove('is-open');
      popupEl.setAttribute('aria-hidden', 'true');
    }
    triggerFab.setAttribute('aria-expanded', 'false');

    const pulseTimer = setTimeout(() => {
      triggerFab.classList.add('fab-absorb-pulse');
      setTimeout(() => triggerFab.classList.remove('fab-absorb-pulse'), 420);
    }, 220);
    pendingTrailTimers.push(pulseTimer);

    for (const btn of fabs) {
      const baseTop = getBaselineTop(btn);
      const prevDelta = parseFloat(btn.dataset.motionY || 0);
      const fromTop = baseTop + prevDelta;

      btn.classList.remove('is-stacked-behind', 'is-glowing');
      if (btn !== triggerFab) {
        btn.classList.remove('is-on-top');
        btn.setAttribute('aria-expanded', 'false');
      }
      btn.classList.add('anim-motion');
      spawnWakeForMove(btn, fromTop, baseTop, PROFILES[btn.id]);
      btn.style.transform = 'translateY(0px) scale(1)';
      btn.dataset.motionY = '0';
    }

    await new Promise(r => setTimeout(r, CONFIG.duration));
    triggerFab.classList.remove('is-on-top');
    fabs.forEach(btn => btn.classList.remove('anim-motion'));

    activeFab = null;
    activePopup = null;
    if (typeof options.onClosed === 'function') options.onClosed();
    isAnimating = false;
  }

  window.addEventListener('resize', () => {
    updateAllBaselines();
    if (activePopup && activeFab) {
      alignPopupToFab(activePopup, activeFab);
    }
  });

  window.FabMotion = {
    open,
    close,
    alignPopupToFab,
    isAnimating: () => isAnimating,
    getActiveFab: () => activeFab,
    getActivePopup: () => activePopup
  };
})();
