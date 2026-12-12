// HomePage section navigation — three modes:
//
//   "quotes"   — Hero / Interlude / Quotes scroll naturally. Reunions,
//                Gallery and Stories are fixed full-viewport layers OUT
//                of the flow, so the document ends at Quotes and the
//                scroll clamps there. Scrolling on past the end drives
//                the hand-off to Reunions (car 0) — photo exit, then the
//                organic curtain — scrubbed, reversible.
//
//   "reunions" — A locked fixed layer: the car slider. Overscroll DOWN
//                advances cars; past the last → curtain → Gallery.
//                Overscroll UP retreats; at car 0 scrolling up drives
//                the same hand-off backwards to Quotes (at its end).
//
//   "gallery"  — Gallery + Stories scroll naturally DOWN (Gallery is a
//                normal 100vh section, Stories below it). Quotes and
//                Reunions are fixed layers OUT of flow. The TOP of
//                Gallery is clamped: wheel-UP there accumulates
//                overscroll → curtain → Reunions (last car). Downward is
//                free. (No visible progress bar: the client asked for it
//                to go — it read as a horizontal scrollbar.)
//
// Validated in isolation at /test-3. Gallery is in the natural flow
// (not a fixed layer), and its on-screen position is read live with
// getBoundingClientRect — robust against the Hero/Interlude pin
// spacers, which make offsetTop unreliable.

import gsap from "gsap";
import { BlobTransition } from "./blob-transition";

type ReunionsSlider = {
  slideCount: number;
  setSlideInstant: (idx: number) => void;
  /** animated car → car (organic mask over the current car) */
  transitionTo?: (idx: number) => Promise<void>;
  revealPanelText?: () => void;
};
type Lenis = {
  scrollTo?: (
    t: number | HTMLElement,
    o?: { immediate?: boolean; duration?: number },
  ) => void;
  stop?: () => void;
  start?: () => void;
  on?: (e: string, cb: () => void) => void;
};
type SliderWin = Window &
  typeof globalThis & { reunionsSlider?: ReunionsSlider; lenis?: Lenis };

export function initSectionSlider() {
  const quotesEl = document.getElementById("testimonials");
  const reunionsEl = document.getElementById("reunions");
  const galleryEl = document.getElementById("gallery");
  const storiesEl = document.getElementById("stories");
  const canvasEl = document.getElementById(
    "section-blob-canvas",
  ) as HTMLCanvasElement | null;

  if (!quotesEl || !reunionsEl || !galleryEl || !canvasEl) {
    console.warn("[section-slider] missing elements");
    return;
  }

  const w = window as SliderWin;
  const getLenis = () => w.lenis;

  type Mode = "quotes" | "reunions" | "gallery";

  // setFlow recomposes which sections live in the document flow.
  // Reunions is always a layer (shown only when active). Gallery and
  // Stories are layers EXCEPT in gallery mode, where they return to the
  // natural flow so the user can scroll Gallery → Stories.
  function setFlow(m: Mode) {
    quotesEl!.classList.toggle("slider-layer", m !== "quotes");
    reunionsEl!.classList.add("slider-layer");
    galleryEl!.classList.toggle("slider-layer", m !== "gallery");
    storiesEl?.classList.toggle("slider-layer", m !== "gallery");
    // In gallery mode, pull Hero + Interlude (and their pin-spacers) out
    // of the flow so Gallery becomes the first in-flow element at the top
    // (offsetTop ≈ 0) — exactly like /test-3. Otherwise the Hero/Interlude
    // pins re-pin on scroll and shift Gallery's position out from under us.
    document.body.classList.toggle("ss-gallery", m === "gallery");
  }
  setFlow("quotes");

  function ready(cb: () => void, tries = 0) {
    if (w.reunionsSlider) cb();
    else if (tries < 200) setTimeout(() => ready(cb, tries + 1), 50);
    else console.warn("[section-slider] reunionsSlider never ready");
  }

  ready(() => {
    const slider = w.reunionsSlider!;
    const LAST_CAR = slider.slideCount - 1;
    // Guard the WebGL curtain: if it throws (no GPU / context limit hit),
    // fall back to instant swaps so section changes still WORK — never
    // let a curtain failure freeze navigation.
    let blob: BlobTransition | null = null;
    try {
      blob = new BlobTransition({
        canvas: canvasEl!,
        color: "#000000",
        duration: 1400,
      });
    } catch (e) {
      console.warn("[section-slider] curtain unavailable, instant swaps", e);
      blob = null;
    }

    let mode: Mode = "quotes";
    let car = 0;
    let overscroll = 0;
    let animating = false;
    let cooldown = 0;
    const OVERSCROLL_MAX = () => Math.round(window.innerHeight * 0.4);

    function lockScroll(lock: boolean) {
      const html = document.documentElement;
      const body = document.body;
      html.style.overflow = lock ? "hidden" : "";
      body.style.overflow = lock ? "hidden" : "";
      // iOS Safari IGNORES overflow:hidden for touch scrolling — the page
      // keeps rubber-banding behind a "locked" slide. touch-action:none +
      // overscroll-behavior:none actually stop the native touch scroll, so
      // the slider's own touch handlers fully own the gesture while locked.
      body.style.touchAction = lock ? "none" : "";
      html.style.overscrollBehavior = lock ? "none" : "";
      const lenis = getLenis();
      if (lock) lenis?.stop?.();
      else lenis?.start?.();
    }
    function scrollToY(y: number) {
      const lenis = getLenis();
      if (lenis?.scrollTo) lenis.scrollTo(y, { immediate: true });
      else window.scrollTo({ top: y, behavior: "auto" });
    }
    function resetOverscroll() { overscroll = 0; }

    // Live, pin-proof positions.
    function maxScrollQuotes(): number {
      return window.scrollY + quotesEl!.getBoundingClientRect().bottom
        - window.innerHeight;
    }
    function galleryTop(): number {
      return galleryEl!.offsetTop;
    }

    function showReunions(on: boolean) {
      reunionsEl!.classList.toggle("slider-layer--active", on);
    }

    async function curtainSwap(apply: () => void) {
      if (!blob) { apply(); return; } // no curtain → instant swap
      canvasEl!.style.opacity = "1";
      blob.setProgress(0);
      apply();
      await blob.play("out");
      canvasEl!.style.opacity = "0";
    }
    const nextFrame = () =>
      new Promise<void>((r) => requestAnimationFrame(() => r()));

    // Fire the panel typing partway through the ~1400ms curtain (not at
    // the end) so the city/model/VIN start writing as the panel is
    // revealed, instead of sitting empty until the curtain fully clears.
    const REVEAL_TEXT_AT = 550; // ms after the curtain starts
    function scheduleTextReveal() {
      setTimeout(() => slider.revealPanelText?.(), REVEAL_TEXT_AT);
    }

    // ---- Mode transitions -------------------------------------------------
    const BRAND_ORANGE = "#fa9702";

    // Plain curtain into Reunions at car `idx`, from any mode.
    async function curtainToReunions(idx: number) {
      animating = true; resetOverscroll(); lockScroll(true);
      car = idx;
      const swap = curtainSwap(() => {
        setFlow("reunions");   // restores Hero/Interlude into the flow
        showReunions(true);
        slider.setSlideInstant(idx);
      });
      scheduleTextReveal();
      await swap;
      mode = "reunions"; animating = false; cooldown = performance.now() + 300;
    }
    // Plain curtain back to the natural-scroll page, landing at `y()`
    // (read inside the swap, once the flow is back).
    async function curtainToQuotes(y: () => number) {
      animating = true; resetOverscroll();
      await curtainSwap(() => {
        showReunions(false);
        setFlow("quotes");
        lockScroll(false);
        scrollToY(y());
      });
      mode = "quotes"; animating = false; cooldown = performance.now() + 300;
    }

    // SUBSTITUTE ⇄ Reunions, driven by the scroll (wheel / touch) both
    // ways — nothing fires on its own, the user can stop or go back at
    // any point (client notes of 2026-12-10):
    //   0 → SWAP  the last quote photo leaves like the hero video: its
    //             mask shrinks (sides + bottom, top anchored, square
    //             corners) while it lifts out through the top;
    //   SWAP      the screen is black: the flows swap under the curtain;
    //   SWAP → 1  the organic curtain opens on the car, its edge glowing
    //             orange, its shape morphing with the scroll; the people
    //             fade in, in place, and the panel texts assemble.
    // Without WebGL, or with reduced motion, the plain curtain is used.
    const SWAP = 0.4;
    const HAND_DIST = () => window.innerHeight * 1.5; // wheel px for 0 → 1
    const people = reunionsEl!.querySelector<HTMLElement>(".s5-people-layers");
    const panels = reunionsEl!.querySelector<HTMLElement>(".s5-panels");
    const canHand = () =>
      !!blob && !window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    let handActive = false;
    let handSide: "quotes" | "reunions" = "quotes";
    let handTarget = 0;
    let handShown = 0;
    let handRaf = 0;
    let panelsIn = false;
    let photoTl: gsap.core.Timeline | null = null;

    function buildPhotoTl(): gsap.core.Timeline | null {
      const photo = quotesEl!.querySelector<HTMLElement>(".quote__image--6");
      if (!photo) return null;
      const fades = quotesEl!.querySelectorAll<HTMLElement>(".slogan, .quote__text--6");
      const r = photo.getBoundingClientRect();
      // the part of the photo that is on screen, as px insets of its box
      const t = Math.max(0, -r.top);
      const l = Math.max(0, -r.left);
      const b = Math.max(0, r.bottom - innerHeight);
      const rt = Math.max(0, r.right - innerWidth);
      const visW = r.width - l - rt;
      const visH = r.height - t - b;
      const tl = gsap.timeline({ paused: true, defaults: { ease: "none" } });
      tl.fromTo(fades, { autoAlpha: 1 }, { autoAlpha: 0, duration: 0.3 }, 0);
      tl.fromTo(
        photo,
        { clipPath: `inset(${t}px ${rt}px ${b}px ${l}px)` },
        {
          clipPath: `inset(${t}px ${rt + visW * 0.25}px ${b + visH * 0.5}px ${l + visW * 0.25}px)`,
          duration: 0.6,
          ease: "power1.inOut",
        },
        0,
      );
      // what is left (the top half, starting at the viewport top) leaves
      // through the top edge
      tl.fromTo(photo, { y: 0 }, { y: -(r.top + t + visH * 0.5 + 24), duration: 0.65, ease: "power1.in" }, 0.35);
      return tl;
    }
    function dropPhotoTl() {
      if (!photoTl) return;
      photoTl.progress(0).kill();
      photoTl = null;
      const photo = quotesEl!.querySelector<HTMLElement>(".quote__image--6");
      if (photo) gsap.set(photo, { clearProps: "clipPath", y: 0 });
      gsap.set(quotesEl!.querySelectorAll(".slogan, .quote__text--6"), {
        clearProps: "opacity,visibility",
      });
    }
    function setPanels(on: boolean) {
      if (on === panelsIn) return;
      panelsIn = on;
      if (!panels) return;
      if (on) {
        gsap.set(panels, { clearProps: "opacity,visibility" });
        slider.revealPanelText?.();
      } else {
        gsap.set(panels, { autoAlpha: 0 });
      }
    }

    // The two flows, swapped while the screen is black.
    function handShowQuotes() {
      handSide = "quotes";
      canvasEl!.style.opacity = "0";
      showReunions(false);
      setFlow("quotes");
      window.scrollTo(0, maxScrollQuotes()); // Lenis is stopped: native
      photoTl ??= buildPhotoTl();
    }
    function handShowReunions() {
      handSide = "reunions";
      car = 0;
      setFlow("reunions");
      showReunions(true);
      slider.setSlideInstant(0);
      if (people) gsap.set(people, { autoAlpha: 0 });
      panelsIn = true; // force the hide below
      setPanels(false);
      canvasEl!.style.opacity = "1";
    }

    function handRender(p: number) {
      if (p < SWAP) {
        if (handSide !== "quotes") handShowQuotes();
        photoTl?.progress(p / SWAP);
        return;
      }
      if (handSide !== "reunions") {
        photoTl?.progress(1);
        handShowReunions();
      }
      const q = (p - SWAP) / (1 - SWAP);
      // the hole starts opening right away (0.18), and the noise field
      // advances with the scroll so the shape keeps morphing as you go
      const open = 0.18 + 0.82 * (0.5 - Math.cos(Math.PI * q) / 2);
      blob!.setProgress(open, 1.2 + q * 3.2);
      if (people) gsap.set(people, { autoAlpha: Math.min(1, Math.max(0, (q - 0.5) / 0.35)) });
      setPanels(q > 0.75);
    }

    function handTick() {
      handRaf = 0;
      handShown += (handTarget - handShown) * 0.12;
      if (Math.abs(handTarget - handShown) < 0.0015) handShown = handTarget;
      handRender(handShown);
      if (handShown === handTarget && (handTarget === 0 || handTarget === 1)) {
        handEnd(handTarget === 1 ? "reunions" : "quotes");
        return;
      }
      if (handShown !== handTarget) handRaf = requestAnimationFrame(handTick);
    }
    function handInput(delta: number) {
      handTarget = Math.min(1, Math.max(0, handTarget + delta / HAND_DIST()));
      if (!handRaf) handRaf = requestAnimationFrame(handTick);
    }
    function handStart(from: "quotes" | "reunions") {
      handActive = true;
      resetOverscroll();
      lockScroll(true);
      blob!.setRim(BRAND_ORANGE);
      if (from === "quotes") {
        handTarget = handShown = 0;
        handSide = "quotes";
        photoTl = buildPhotoTl();
      } else {
        handTarget = handShown = 1;
        handSide = "reunions";
        panelsIn = true;
        canvasEl!.style.opacity = "1";
        handRender(1);
      }
    }
    function handEnd(side: "quotes" | "reunions") {
      if (handRaf) cancelAnimationFrame(handRaf);
      handRaf = 0;
      handActive = false;
      blob!.setRim(null);
      canvasEl!.style.opacity = "0";
      if (side === "reunions") {
        if (handSide !== "reunions") handShowReunions();
        canvasEl!.style.opacity = "0";
        if (people) gsap.set(people, { clearProps: "opacity,visibility" });
        setPanels(true);
        dropPhotoTl(); // Quotes is hidden: restore the photo for later
        mode = "reunions";
      } else {
        if (handSide !== "quotes") handShowQuotes();
        dropPhotoTl();
        // Reunions is hidden now, but the next way in (menu, gallery)
        // is a plain curtain: leave its people and panels visible.
        // (their text is typed in again by that curtain)
        if (people) gsap.set(people, { clearProps: "opacity,visibility" });
        if (panels) gsap.set(panels, { clearProps: "opacity,visibility" });
        panelsIn = true;
        lockScroll(false);
        scrollToY(maxScrollQuotes());
        mode = "quotes";
      }
      // the trackpad's inertia must not carry on into the next car
      cooldown = performance.now() + 600;
      resetOverscroll();
    }
    // Menu clicks during a hand-off: settle on the side being shown.
    function handFinish() {
      if (handActive) handEnd(handShown < SWAP ? "quotes" : "reunions");
    }

    function reunionsToQuotes() {
      return curtainToQuotes(maxScrollQuotes);
    }
    async function reunionsCarTo(next: number) {
      animating = true; resetOverscroll();
      if (slider.transitionTo) {
        // the next car opens over the current one — no black
        car = next;
        await slider.transitionTo(next);
      } else {
        const swap = curtainSwap(() => { car = next; slider.setSlideInstant(car); });
        scheduleTextReveal();
        await swap;
      }
      animating = false; cooldown = performance.now() + 220;
    }
    async function reunionsToGallery(land: () => number = () => galleryEl!.offsetTop) {
      animating = true; resetOverscroll();
      // Cover in black, recompose the flow, then LAND (Gallery's top by
      // default) before revealing. Lenis's immediate scroll only
      // applies on its next rAF tick, so we re-assert across two frames.
      if (blob) { canvasEl!.style.opacity = "1"; blob.setProgress(0); }
      showReunions(false);
      setFlow("gallery");
      lockScroll(false);
      await nextFrame();              // let the new flow reflow
      scrollToY(land());
      await nextFrame();
      scrollToY(land());              // re-assert after Lenis ticks
      await nextFrame();
      galleryParallax();              // parallax state of the landing spot
      if (blob) { await blob.play("out"); canvasEl!.style.opacity = "0"; }
      mode = "gallery"; animating = false; cooldown = performance.now() + 300;
    }
    function galleryToReunions() {
      return curtainToReunions(LAST_CAR);
    }

    // ---- Menu links (/#hero, /#reunions, /#gallery, /#stories) -------------
    // Reunions and Gallery are fixed layers outside the flow, so a native
    // anchor jump (or Lenis scrollTo) cannot reach them: the menu goes
    // through the same curtain hand-offs as the wheel does.
    type NavTarget = "hero" | "reunions" | "gallery" | "stories";
    const NAV_TARGETS: readonly string[] = ["hero", "reunions", "gallery", "stories"];
    function smoothTo(target: number | HTMLElement) {
      const lenis = getLenis();
      if (lenis?.scrollTo) lenis.scrollTo(target, { duration: 1.2 });
      else if (typeof target === "number") window.scrollTo({ top: target, behavior: "smooth" });
      else target.scrollIntoView({ behavior: "smooth", block: "start" });
    }
    // A click made while a curtain is running waits for it; if several
    // arrive meanwhile, only the latest one is followed.
    let navRequest = 0;
    async function goTo(target: NavTarget) {
      const req = ++navRequest;
      while (animating) {
        await nextFrame();
        if (req !== navRequest) return;
      }
      handFinish();
      resetOverscroll();
      // Closing the side menu clears body's overflow lock; in Reunions
      // the page must stay locked whatever the link does.
      if (mode === "reunions") lockScroll(true);
      if (target === "hero") {
        if (mode === "quotes") smoothTo(0);
        else await curtainToQuotes(() => 0);
      } else if (target === "reunions") {
        if (mode !== "reunions") await curtainToReunions(0);
        else if (car !== 0) await reunionsCarTo(0);
      } else {
        const dest = target === "stories" && storiesEl ? storiesEl : galleryEl!;
        if (mode === "gallery") smoothTo(dest);
        else if (dest === galleryEl) await reunionsToGallery(); // works from Quotes too
        // Land on Stories behind the curtain, not with a scroll after it.
        else await reunionsToGallery(() => dest.getBoundingClientRect().top + window.scrollY);
      }
    }
    document.addEventListener(
      "click",
      (e) => {
        // New-tab / new-window clicks keep the browser's behaviour.
        if (e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
        const link = (e.target as Element | null)?.closest<HTMLAnchorElement>('a[href*="#"]');
        if (!link || (link.target && link.target !== "_self")) return;
        const href = link.getAttribute("href") ?? "";
        const hashAt = href.indexOf("#");
        const id = href.slice(hashAt + 1);
        if (!NAV_TARGETS.includes(id)) return;
        const path = href.slice(0, hashAt).replace(/\/$/, "");
        if (path && path !== location.pathname.replace(/\/$/, "")) return;
        // Claim it before smooth-scroll's anchor handler (it skips
        // defaultPrevented clicks). The menu's own close still runs.
        e.preventDefault();
        history.replaceState(null, "", "#" + id);
        // The side menu unlocks body scroll when it finishes closing, which
        // would undo Reunions' scroll lock: move only once it is closed.
        if (document.getElementById("nav-side-menu")?.classList.contains("is-open")) {
          window.addEventListener("navside:closed", () => goTo(id as NavTarget), { once: true });
        } else {
          goTo(id as NavTarget);
        }
      },
      true,
    );
    // Deep links (/#reunions, /#gallery, /#stories, or a reload after a
    // menu click) take the same hand-offs: a native jump can't reach a
    // fixed layer and the Quotes clamp would leave the page at its end.
    // Only once the intro is off the screen: under it the hero video must
    // keep playing (its gate), Hero/Quotes measure their ScrollTriggers in
    // their own flow, and the curtain is actually seen.
    const initialHash = location.hash.slice(1);
    if (initialHash !== "hero" && NAV_TARGETS.includes(initialHash)) {
      const go = () => goTo(initialHash as NavTarget);
      if (document.querySelector("[data-intro]")) {
        window.addEventListener("intro:done", go, { once: true });
      } else {
        go();
      }
    }

    // ---- Natural-scroll clamps -------------------------------------------
    // Gallery → Stories parallax: how far Gallery has scrolled out of the
    // top (0 → 1), read by the CSS in HomePage (--gallery-out).
    const reduceMotion = window.matchMedia("(prefers-reduced-motion: reduce)");
    function galleryParallax() {
      // the CSS only applies in the gallery flow; it must also be fresh
      // before the curtain reveals Gallery (not stale from a last visit)
      if (!document.body.classList.contains("ss-gallery")) return;
      const r = galleryEl!.getBoundingClientRect();
      const p = reduceMotion.matches ? 0 : Math.min(1, Math.max(0, -r.top / r.height));
      galleryEl!.style.setProperty("--gallery-out", p.toFixed(4));
    }

    function onScroll() {
      galleryParallax();
      if (animating) return;
      if (mode === "quotes") {
        const max = maxScrollQuotes();
        if (window.scrollY > max) scrollToY(max);
      } else if (mode === "gallery") {
        const top = galleryTop();
        if (window.scrollY < top) scrollToY(top); // block scrolling up
      }
    }
    window.addEventListener("scroll", onScroll, { passive: true });
    getLenis()?.on?.("scroll", onScroll);

    // Block the event from reaching Lenis (which listens in the bubble
    // phase). preventDefault alone doesn't stop Lenis's smoothWheel from
    // running its own programmatic scroll.
    function block(e: WheelEvent) {
      e.preventDefault();
      // optional: the touch path passes a plain object without it
      e.stopImmediatePropagation?.();
    }

    // ---- Wheel / touch handoff -------------------------------------------
    function onWheel(e: WheelEvent) {
      // A dialog (e.g. the story player) owns the input while it is open:
      // never change section behind it.
      if (document.body.classList.contains("is-dialog-open")) return;
      if (handActive) {
        block(e);
        handInput(e.deltaY);
        return;
      }
      if (animating || performance.now() < cooldown) {
        // During a transition / cooldown, freeze everything (Lenis too).
        if (mode !== "quotes") block(e);
        return;
      }
      const max = OVERSCROLL_MAX();

      if (mode === "quotes") {
        if (e.deltaY > 0 && window.scrollY >= maxScrollQuotes() - 1) {
          block(e);
          scrollToY(maxScrollQuotes());
          if (canHand()) {
            handStart("quotes");
            handInput(e.deltaY);
            return;
          }
          overscroll += e.deltaY;
          if (overscroll >= max) curtainToReunions(0);
        } else if (e.deltaY < 0 && overscroll > 0) {
          overscroll = Math.max(0, overscroll + e.deltaY);
        }
        return;
      }

      if (mode === "gallery") {
        if (e.deltaY < 0 && window.scrollY <= galleryTop() + 1) {
          block(e);
          scrollToY(galleryTop());
          overscroll += -e.deltaY;
          if (overscroll >= max) galleryToReunions();
        } else if (e.deltaY > 0 && overscroll > 0) {
          overscroll = Math.max(0, overscroll - e.deltaY);
        }
        // Downward / mid-section → native (Lenis) scroll into Stories. Free.
        return;
      }

      // reunions: fully locked. Accumulated overscroll drives car nav + crossings.
      block(e);
      if (car === 0 && e.deltaY < 0 && canHand()) {
        handStart("reunions"); // back to SUBSTITUTE, scrubbed
        handInput(e.deltaY);
        return;
      }
      overscroll += e.deltaY;
      if (overscroll >= max) {
        resetOverscroll();
        if (car < LAST_CAR) reunionsCarTo(car + 1);
        else reunionsToGallery();
      } else if (overscroll <= -max) {
        resetOverscroll();
        if (car > 0) reunionsCarTo(car - 1);
        else reunionsToQuotes();
      }
    }
    window.addEventListener("wheel", onWheel, { passive: false, capture: true });

    let lastTouchY: number | null = null;
    window.addEventListener(
      "touchstart",
      (e: TouchEvent) => { lastTouchY = e.touches[0]?.clientY ?? null; },
      { passive: true },
    );
    window.addEventListener(
      "touchmove",
      (e: TouchEvent) => {
        if (lastTouchY === null) return;
        const y = e.touches[0]?.clientY ?? lastTouchY;
        // During the hand-off the page is locked, so a swipe has no
        // momentum to carry it: give the finger twice the reach.
        const delta = (lastTouchY - y) * (handActive ? 2 : 1);
        lastTouchY = y;
        onWheel({ deltaY: delta, preventDefault: () => e.preventDefault() } as WheelEvent);
      },
      { passive: false },
    );

    console.log("[section-slider] ready", { lastCar: LAST_CAR });
  });
}
