(() => {
  "use strict";

  if (typeof HTMLDialogElement === "undefined") return;

  const proto = HTMLDialogElement.prototype;
  const nativeShowModal = proto.showModal;
  const nativeClose = proto.close;
  if (typeof nativeShowModal !== "function" || typeof nativeClose !== "function") return;
  if (proto.__smartTkbAppZoomInstalled) return;

  Object.defineProperty(proto, "__smartTkbAppZoomInstalled", {
    value: true,
    configurable: false,
    enumerable: false,
    writable: false,
  });

  const states = new WeakMap();
  let lastTrigger = null;
  const OPEN_TRIGGER_TTL = 1800;
  const OPEN_DURATION = 320;
  const CLOSE_DURATION = 260;
  const CLOSE_OPACITY_DURATION = 230;
  const OPEN_EASING = "cubic-bezier(0.16, 1, 0.3, 1)";
  const CLOSE_TRANSFORM_EASING = "cubic-bezier(0.4, 0, 0.2, 1)";
  const CLOSE_OPACITY_EASING = "cubic-bezier(0.4, 0, 1, 1)";
  const reducedMotion = window.matchMedia?.("(prefers-reduced-motion: reduce)");

  const clamp = (value, min, max) => Math.min(max, Math.max(min, value));

  function isEffectsDisabled() {
    return (
      Boolean(reducedMotion?.matches) ||
      document.documentElement.classList.contains("disable-effects") ||
      localStorage.getItem("disable_effects") === "true"
    );
  }

  function isEligible(dialog) {
    return dialog instanceof HTMLDialogElement && dialog.hasAttribute("data-app-zoom");
  }

  function snapshotRect(element) {
    if (!(element instanceof Element)) return null;
    const rect = element.getBoundingClientRect();
    if (!rect.width || !rect.height) return null;
    return {
      left: rect.left,
      top: rect.top,
      width: rect.width,
      height: rect.height,
      centerX: rect.left + rect.width / 2,
      centerY: rect.top + rect.height / 2,
    };
  }

  function rememberTrigger(event) {
    const target = event.target instanceof Element ? event.target : null;
    if (!target) return;

    const trigger = target.closest(
      'button, [role="button"], input[type="button"], input[type="submit"], summary, .appbar-datetime',
    );
    if (!trigger || trigger.closest("dialog")) return;

    const rect = snapshotRect(trigger);
    if (!rect) return;

    lastTrigger = {
      element: trigger,
      rect,
      time: performance.now(),
    };
  }

  document.addEventListener("pointerdown", rememberTrigger, true);
  document.addEventListener(
    "click",
    (event) => {
      // Keyboard activation has no pointerdown. Capture it here before inline onclick runs.
      if (event.detail === 0) rememberTrigger(event);
    },
    true,
  );

  function recentTriggerRect() {
    if (!lastTrigger) return null;
    if (performance.now() - lastTrigger.time > OPEN_TRIGGER_TTL) return null;
    return { ...lastTrigger.rect };
  }

  function transformToTrigger(dialogRect, triggerRect) {
    const dx = triggerRect.centerX - (dialogRect.left + dialogRect.width / 2);
    const dy = triggerRect.centerY - (dialogRect.top + dialogRect.height / 2);

    const rawScaleX = triggerRect.width / Math.max(dialogRect.width, 1);
    const rawScaleY = triggerRect.height / Math.max(dialogRect.height, 1);

    // Keep scale proportional so narrow pill buttons don't brutally squash dialog into 4% height
    const scaleX = clamp(rawScaleX, 0.12, 0.95);
    const scaleY = clamp(Math.max(rawScaleY, scaleX * 0.42), 0.12, 0.95);

    return {
      transform: `translate3d(${dx}px, ${dy}px, 0) scale(${scaleX}, ${scaleY})`,
    };
  }

  function cancelAnimations(animations) {
    if (!animations) return;
    for (const animation of animations) {
      animation?.cancel?.();
    }
  }

  function cleanDialog(dialog) {
    dialog.classList.remove("app-zoom-active", "app-zoom-closing");
    dialog.style.removeProperty("transform-origin");
    dialog.style.removeProperty("will-change");
    dialog.style.removeProperty("overflow");
    dialog.style.removeProperty("opacity");
  }

  function attachCancelHandler(dialog) {
    if (dialog.dataset.appZoomCancelBound === "1") return;
    dialog.dataset.appZoomCancelBound = "1";

    dialog.addEventListener("cancel", (event) => {
      if (!isEligible(dialog)) return;
      const state = states.get(dialog);
      if (!state?.triggerRect || isEffectsDisabled()) return;
      event.preventDefault();
      dialog.close();
    });

    dialog.addEventListener("close", () => {
      const state = states.get(dialog);
      cancelAnimations(state?.animations);
      states.delete(dialog);
      cleanDialog(dialog);
    });
  }

  proto.showModal = function (...args) {
    if (!isEligible(this) || isEffectsDisabled()) {
      return nativeShowModal.apply(this, args);
    }

    attachCancelHandler(this);
    const prevState = states.get(this);
    if (prevState) {
      cancelAnimations(prevState.animations);
      states.delete(this);
      cleanDialog(this);
    }

    const triggerRect = recentTriggerRect();
    const triggerElement = lastTrigger?.element || null;

    // Prevent any 1-frame unstyled flash before Web Animation takes over
    this.style.opacity = "0";
    const result = nativeShowModal.apply(this, args);

    if (!triggerRect) {
      this.style.removeProperty("opacity");
      return result;
    }

    const dialogRect = this.getBoundingClientRect();
    if (!dialogRect.width || !dialogRect.height) {
      this.style.removeProperty("opacity");
      return result;
    }

    const start = transformToTrigger(dialogRect, triggerRect);

    this.classList.add("app-zoom-active");
    this.style.transformOrigin = "center center";
    this.style.willChange = "transform, opacity";
    this.style.overflow = "hidden";
    this.style.removeProperty("opacity");

    // Pure GPU composited transform & opacity: zero CPU rasterization repaints per frame
    const animation = this.animate(
      [
        {
          opacity: 0,
          transform: start.transform,
        },
        {
          opacity: 1,
          transform: "translate3d(0, 0, 0) scale(1, 1)",
        },
      ],
      {
        duration: OPEN_DURATION,
        easing: OPEN_EASING,
        fill: "both",
      },
    );

    const animations = [animation];
    states.set(this, {
      triggerElement,
      triggerRect,
      animations,
      closing: false,
    });

    animation.addEventListener(
      "finish",
      () => {
        const state = states.get(this);
        if (!state || state.animations !== animations || state.closing) return;
        this.classList.remove("app-zoom-active");
        this.style.removeProperty("overflow");
        this.style.removeProperty("will-change");
        this.style.removeProperty("transform-origin");
        cancelAnimations(animations);
        state.animations = null;
      },
      { once: true },
    );

    return result;
  };

  proto.close = function (...args) {
    if (!isEligible(this) || !this.open || isEffectsDisabled()) {
      return nativeClose.apply(this, args);
    }

    const state = states.get(this);
    if (!state?.triggerRect) {
      return nativeClose.apply(this, args);
    }
    if (state.closing) {
      return undefined;
    }

    state.closing = true;
    this.classList.add("app-zoom-active", "app-zoom-closing");

    let currentTriggerRect = state.triggerRect;
    if (state.triggerElement && state.triggerElement.isConnected) {
      const refreshedRect = snapshotRect(state.triggerElement);
      if (refreshedRect) currentTriggerRect = refreshedRect;
    }

    const computed = getComputedStyle(this);
    const currentTransform =
      computed.transform === "none" ? "translate3d(0, 0, 0) scale(1, 1)" : computed.transform;
    const parsedOpacity = Number.parseFloat(computed.opacity || "1");
    const currentOpacity = Number.isFinite(parsedOpacity) ? parsedOpacity : 1;
    cancelAnimations(state.animations);

    const dialogRect = this.getBoundingClientRect();
    const target = transformToTrigger(dialogRect, currentTriggerRect);

    this.style.overflow = "hidden";
    this.style.transformOrigin = "center center";
    this.style.willChange = "transform, opacity";

    // Pure GPU composited closing animation: continuous glide with seamless fade-out
    const transformAnim = this.animate(
      [
        { transform: currentTransform },
        { transform: target.transform },
      ],
      {
        duration: CLOSE_DURATION,
        easing: CLOSE_TRANSFORM_EASING,
        fill: "both",
      },
    );
    const opacityAnim = this.animate(
      [
        { opacity: currentOpacity },
        { opacity: 0 },
      ],
      {
        duration: CLOSE_OPACITY_DURATION,
        easing: CLOSE_OPACITY_EASING,
        fill: "both",
      },
    );

    const animations = [transformAnim, opacityAnim];
    state.animations = animations;

    const finishClose = () => {
      if (!this.open) return;
      states.delete(this);
      nativeClose.apply(this, args);
      cancelAnimations(animations);
      cleanDialog(this);
    };

    transformAnim.addEventListener("finish", finishClose, { once: true });

    return undefined;
  };
})();
