import { ScrollTrigger } from "gsap/ScrollTrigger";

type W = Window &
  typeof globalThis & {
    lenis?: { stop?: () => void; start?: () => void };
  };

function setImp(el: HTMLElement, prop: string, value: string) {
  el.style.setProperty(prop, value, "important");
}

function clamp(v: number): number {
  return v < 0 ? 0 : v > 1 ? 1 : v;
}

function easeExpoOut(t: number): number {
  return t === 1 ? 1 : 1 - Math.pow(2, -10 * t);
}

function easeInOut(t: number): number {
  return t < 0.5 ? 2 * t * t : 1 - Math.pow(-2 * t + 2, 2) / 2;
}

function easeInOutCubic(t: number): number {
  return t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2;
}

// cubic-bezier(0.65, 0, 0.12, 1): gentle start, long soft landing.
function cubicBezier(x1: number, y1: number, x2: number, y2: number) {
  const cx = 3 * x1, bx = 3 * (x2 - x1) - cx, ax = 1 - cx - bx;
  const cy = 3 * y1, by = 3 * (y2 - y1) - cy, ay = 1 - cy - by;
  const sx = (t: number) => ((ax * t + bx) * t + cx) * t;
  const sy = (t: number) => ((ay * t + by) * t + cy) * t;
  const dsx = (t: number) => (3 * ax * t + 2 * bx) * t + cx;
  return (x: number) => {
    if (x <= 0) return 0;
    if (x >= 1) return 1;
    let t = x;
    for (let i = 0; i < 8; i++) {
      const d = dsx(t);
      if (Math.abs(d) < 1e-6) break;
      t -= (sx(t) - x) / d;
    }
    return sy(clamp(t));
  };
}
const easeLogoTravel = cubicBezier(0.65, 0, 0.12, 1);

function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

function runIntro() {
  const intro = document.querySelector<HTMLElement>("[data-intro]");
  if (!intro) {
    window.dispatchEvent(new CustomEvent("intro:complete"));
    return;
  }

  const reduceMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  if (reduceMotion) {
    intro.remove();
    window.dispatchEvent(new CustomEvent("intro:complete"));
    return;
  }

  const brand = intro.querySelector<HTMLElement>(".intro__brand");
  const brandImg = intro.querySelector<HTMLElement>(".intro__brand-img");
  const curtainTop = intro.querySelector<HTMLElement>(".intro__curtain--top");
  const curtainBot = intro.querySelector<HTMLElement>(".intro__curtain--bottom");

  if (!brand || !brandImg || !curtainTop || !curtainBot) {
    intro.remove();
    window.dispatchEvent(new CustomEvent("intro:complete"));
    return;
  }

  intro.classList.add("is-active");

  const w = window as W;
  w.lenis?.stop?.();

  // Initial state
  setImp(brand, "opacity", "0");
  setImp(brand, "transform", "translate(-50%, -50%) scale(0.15)");
  setImp(brandImg, "mask-size", "8% 100%");
  setImp(brandImg, "-webkit-mask-size", "8% 100%");

  const GROW_MS = 1200;
  const SCALE_FROM = 0.15;
  const SCALE_TO = 1;
  const MASK_FROM = 8;
  const MASK_TO = 260;

  const start = performance.now();

  function growFrame(now: number) {
    let t = (now - start) / GROW_MS;
    if (t > 1) t = 1;

    const opacityT = Math.min(t / 0.12, 1);
    setImp(brand!, "opacity", opacityT.toFixed(3));

    const scale = lerp(SCALE_FROM, SCALE_TO, easeExpoOut(t));
    setImp(brand!, "transform", `translate(-50%, -50%) scale(${scale.toFixed(4)})`);

    const maskSize = lerp(MASK_FROM, MASK_TO, easeInOut(t));
    setImp(brandImg!, "mask-size", `${maskSize.toFixed(1)}% 100%`);
    setImp(brandImg!, "-webkit-mask-size", `${maskSize.toFixed(1)}% 100%`);

    if (t < 1) {
      requestAnimationFrame(growFrame);
    } else {
      // Wait for EVERYTHING to be ready BEFORE the curtains open, so the
      // reveal never lands on half-loaded assets/textures/scripts.
      setTimeout(() => waitForFullReady(runOpenCurtains), 100);
    }
  }

  // PHASE 2b — real preloader. Don't open the curtains until everything
  // the user will see/touch immediately is actually ready: every
  // sub-resource of the HTML (window.load), Reunions' init has exposed
  // its controller (window.reunionsSlider), the WebGL texture pool
  // (.s5-img-pool + .s5-people-layer imgs) is fully decoded, AND the
  // hero video is playing. Each gate has its own safety; the whole
  // thing is capped at MAX_MS so a single hang never blocks the intro.
  function waitForFullReady(cb: () => void) {
    // Hard cap: only as last-resort safety. The intent is to wait for
    // real readiness, not finish on a timer. 20s gives every gate room
    // to actually complete on a cold load.
    const MAX_MS = 20000;
    const gates = { load: false, reunions: false, textures: false, hero: false };
    let done = false;

    // Kick off the light-focus sweeping across the logo while we wait.
    brand!.classList.add("is-preloading");

    function finish() {
      brand!.classList.remove("is-preloading");
      // Force ScrollTrigger to recompute every pin/scrub against the
      // FINAL layout (now that all imgs/textures are decoded). Without
      // this, Hero/Interlude pins were getting baked at start-up — when
      // Sanity/local imgs were still 0-sized — and the user saw broken
      // scroll effects on first load (only a manual reload "fixed" them
      // because the second pass came from cache with images sized).
      try { ScrollTrigger.refresh(); } catch { /* gsap not loaded yet */ }
      setTimeout(cb, 60);
    }
    function maybeFinish() {
      if (done) return;
      if (gates.load && gates.reunions && gates.textures && gates.hero) {
        done = true;
        finish();
      }
    }
    function release() {
      if (done) return;
      done = true;
      finish();
    }
    window.setTimeout(release, MAX_MS);

    // 1. window.load — every <img>, <link>, <script> resolved.
    if (document.readyState === "complete") {
      gates.load = true;
      maybeFinish();
    } else {
      window.addEventListener(
        "load",
        () => { gates.load = true; maybeFinish(); },
        { once: true },
      );
    }

    // 2. window.reunionsSlider — Reunions' init has run and exposed its
    //    API (so the section-slider can drive it the moment we reveal).
    (function pollReunions(i: number) {
      if (done) return;
      const rs = (window as unknown as { reunionsSlider?: unknown }).reunionsSlider;
      if (rs) { gates.reunions = true; maybeFinish(); return; }
      if (i >= 80) { gates.reunions = true; maybeFinish(); return; } // ~8s
      window.setTimeout(() => pollReunions(i + 1), 100);
    })(0);

    // 3. WebGL texture pool decoded — the imgs Reunions will upload to
    //    its canvas. If they aren't ready when the curtain opens you see
    //    a frame with no car.
    (function preloadTextures() {
      const imgs = Array.from(
        document.querySelectorAll<HTMLImageElement>(
          ".s5-img-pool img, .s5-people-layer img",
        ),
      );
      if (imgs.length === 0) { gates.textures = true; maybeFinish(); return; }
      let remaining = imgs.length;
      const tick = () => {
        remaining--;
        if (remaining <= 0) { gates.textures = true; maybeFinish(); }
      };
      imgs.forEach((img) => {
        if (img.complete && img.naturalWidth > 0) { tick(); return; }
        img.addEventListener("load", tick, { once: true });
        img.addEventListener("error", tick, { once: true });
      });
    })();

    // 4. Hero video actually playing (existing behavior).
    waitForHeroPlaying(() => { gates.hero = true; maybeFinish(); });
  }

  // Gate PHASE 3 (curtain open) on the hero video actually playing —
  // so the reveal can never land on a poster freeze. If the video is
  // already playing we proceed immediately; otherwise we wait for the
  // `playing` event with a 1.5s safety fallback.
  function waitForHeroPlaying(cb: () => void) {
    const sel = window.matchMedia("(max-width: 767px)").matches
      ? ".video--mobile"
      : ".video--desktop";
    const v = document.querySelector<HTMLVideoElement>(sel);
    if (!v) {
      setTimeout(cb, 100);
      return;
    }
    const isPlaying = !v.paused && v.currentTime > 0 && v.readyState >= 3;
    if (isPlaying) {
      setTimeout(cb, 100);
      return;
    }
    let done = false;
    const finish = () => {
      if (done) return;
      done = true;
      v.removeEventListener("playing", finish);
      clearTimeout(timer);
      setTimeout(cb, 100);
    };
    v.addEventListener("playing", finish, { once: true });
    // 15s — long enough for slow first-load video buffering on shaky
    // networks. The outer preload cap (MAX_MS) is the ultimate safety.
    const timer = window.setTimeout(finish, 15000);
  }

  // PHASE 3 — Curtains separate vertically; logo migrates to the header
  function runOpenCurtains() {
    // Drop the dark backdrop NOW — the curtains (z-index 5) are about to
    // split, and behind them sits intro__bg (z-index 1, solid dark)
    // which would otherwise keep the hero video hidden through the
    // whole curtain animation. The curtains themselves still cover the
    // viewport at t=0 of this phase, so killing the bg is safe.
    const introBg = intro!.querySelector<HTMLElement>(".intro__bg");
    if (introBg) setImp(introBg, "opacity", "0");

    // Target the header logo that is actually rendered at this breakpoint:
    // the wordmark (direct <img>) on desktop, the crest (<picture> img) on
    // mobile. Picking a hidden one (0×0) made the logo fly to a fallback
    // size and then visibly "jump" when the real header logo faded in.
    const navLogo =
      Array.from(
        document.querySelectorAll<HTMLElement>(
          "header.nav .nav__logo > img, header.nav .nav__logo picture img",
        ),
      ).find((el) => el.getBoundingClientRect().width > 1) ||
      document.querySelector<HTMLElement>("header.nav .nav__logo");
    const brandRect = brand!.getBoundingClientRect();
    const navRect = navLogo ? navLogo.getBoundingClientRect() : null;

    const startCX = brandRect.left + brandRect.width / 2;
    const startCY = brandRect.top + brandRect.height / 2;
    const endW = navRect && navRect.width > 1 ? navRect.width : 84;
    const endCX = navRect && navRect.width > 1 ? navRect.left + navRect.width / 2 : window.innerWidth / 2;
    const endCY = navRect && navRect.width > 1 ? navRect.top + navRect.height / 2 : 36;
    const endScale = endW / brandRect.width;
    const dx = endCX - startCX;
    const dy = endCY - startCY;

    const OPEN_MS = 1500;
    // The logo travels straight to its final header size and settles with
    // a long ease-out tail, so it never brakes abruptly on arrival.
    const brandMoveStart = 0;
    const brandMoveEnd = 1700;
    const clipStart = 0;
    const clipDuration = OPEN_MS;

    // Hide the site header until the migrating logo reaches its final slot
    const siteHeader = document.querySelector<HTMLElement>("header.nav");
    if (siteHeader) {
      siteHeader.style.setProperty("opacity", "0", "important");
      siteHeader.style.setProperty("transition", "opacity 0.35s ease", "important");
    }

    // Fire intro:complete now so the hero video starts loading/playing behind
    window.dispatchEvent(new CustomEvent("intro:complete"));
    const heroVideoWrap = document.querySelector<HTMLElement>(".hero__video");
    if (heroVideoWrap) heroVideoWrap.classList.add("is-ready");

    const t0 = performance.now();
    let finished = false;

    function exitFrame(now: number) {
      const el = now - t0;

      if (el >= brandMoveStart) {
        const bp = clamp((el - brandMoveStart) / (brandMoveEnd - brandMoveStart));
        const bEase = easeLogoTravel(bp);
        const sc = 1 + (endScale - 1) * bEase;
        setImp(
          brand!,
          "transform",
          `translate(calc(-50% + ${(dx * bEase).toFixed(1)}px), calc(-50% + ${(dy * bEase).toFixed(1)}px)) scale(${sc.toFixed(4)})`,
        );
      }

      if (el >= clipStart) {
        const cp = clamp((el - clipStart) / clipDuration);
        const cE = easeInOutCubic(cp);
        setImp(curtainTop!, "transform", `translateY(${(-100 * cE).toFixed(2)}%)`);
        setImp(curtainBot!, "transform", `translateY(${(100 * cE).toFixed(2)}%)`);
      }

      if (el < Math.max(clipDuration, brandMoveEnd) + 100) {
        requestAnimationFrame(exitFrame);
      } else if (!finished) {
        finished = true;
        w.lenis?.start?.();
        if (siteHeader) siteHeader.style.removeProperty("opacity");
        intro.remove();
      }
    }
    requestAnimationFrame(exitFrame);
  }

  requestAnimationFrame(growFrame);
}

if (document.readyState === "loading") {
  document.addEventListener("DOMContentLoaded", runIntro, { once: true });
} else {
  runIntro();
}
