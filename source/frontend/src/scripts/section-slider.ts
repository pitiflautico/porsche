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
//                advances cars; past the last it drives the hand-off to
//                Gallery (the curtain closes, the gallery rises) —
//                scrubbed, reversible. Overscroll UP retreats; at car 0
//                it drives the Quotes hand-off backwards (to its end).
//
//   "gallery"  — Gallery + Stories scroll naturally DOWN (Gallery is a
//                normal 100vh section, Stories below it). Quotes and
//                Reunions are fixed layers OUT of flow. The TOP of
//                Gallery is clamped: wheel-UP there drives the Gallery
//                hand-off backwards to the last car. Downward is free.
//                (No visible progress bar: the client asked for it to
//                go — it read as a horizontal scrollbar.)
//
// Without WebGL or with reduced motion, the hand-offs fall back to the
// plain black curtain after an overscroll.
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
  /** keep the person hover off while the scrubbed hand-off is open */
  holdHover?: (hold: boolean) => void;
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
type GallerySlider = {
  /** start a scrubbed change: 0 = photo 1 → 2, 1 = back from the current */
  open(at: 0 | 1): void;
  scrub(p: number): void;
  close(landed: boolean): void;
};
type SliderWin = Window &
  typeof globalThis & {
    reunionsSlider?: ReunionsSlider;
    gallerySlider?: GallerySlider;
    lenis?: Lenis;
  };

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
    // After a hand-off lands, the cooldown lasts until the wheel stream
    // goes quiet: a hard trackpad fling outlives any fixed time and would
    // step on to the next car.
    let settling = false;
    let settleDir = 0; // the direction of that fling
    const OVERSCROLL_MAX = () => Math.round(window.innerHeight * 0.4);
    // A sideways swipe (the gallery's own drag) never crosses sections.
    const vertical = (e: WheelEvent) => Math.abs(e.deltaY) > Math.abs(e.deltaX ?? 0);

    function lockScroll(lock: boolean) {
      const html = document.documentElement;
      const body = document.body;
      // On <html> only: it is what locks the viewport. With both hidden,
      // <body> becomes a scroll box of its own and every sticky element
      // sticks to it instead: SUBSTITUTE vanished in one frame when its
      // exit began (client, 2026-12-23).
      html.style.overflow = lock ? "hidden" : "";
      body.style.overflow = "";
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

    // ---- Scroll-driven hand-offs ----------------------------------------
    // Two section changes follow the scroll (wheel / touch) both ways:
    // nothing fires on its own, the user can stop or turn back anywhere
    // (client notes of 2026-12-10 and 2026-12-17). Each runs p = 0 → 1; at
    // `swap` the screen is black and the flows are swapped under it.
    //
    // SUBSTITUTE ⇄ Reunions (subst):
    //   0 → swap  the last quote photo leaves like the hero video: its
    //             mask shrinks (sides + bottom, top anchored, square
    //             corners) while it lifts out through the top;
    //   swap → 1  the organic curtain opens on the car, its edge glowing
    //             orange; the people fade in, in place, and the panel
    //             texts assemble.
    // Last car ⇄ Gallery (exit), the same played backwards:
    //   0 → swap  the curtain closes over the last car, full screen down
    //             to black, the people and texts going first;
    //   swap → 1  the gallery comes up from below in a narrow frame that
    //             opens to the full width and settles softly; the scroll
    //             then turns photo 1 into photo 2, and past the end it
    //             goes on down to Stories by itself: the wheel never
    //             meets a dead stretch (client, 2026-12-23).
    // Without WebGL, or with reduced motion, the plain curtain is used.
    type HandOff = {
      swap: number;
      /** wheel distance for 0 → 1, in screen heights */
      screens: number;
      /** time (s) what is shown takes to catch up with the scroll at p */
      lag(p: number): number;
      /** the curtain is on screen at p: keep drawing it at rest */
      flames(p: number): boolean;
      /** past its end the page simply scrolls on: no pause there */
      flowsOn?: boolean;
      begin(from: 0 | 1): void;
      render(p: number): void;
      finish(at: 0 | 1): void;
    };
    // Scroll budget of each half, in screen heights. A photo leaves (or
    // arrives) over the same distance as the hero video (its ScrollTrigger
    // runs "+=200%"), so they share one rhythm — at 0.6 screens it went
    // too abruptly (client, 2026-12-17). The curtain takes 0.9.
    const PHOTO_SCREENS = 2;
    const CURTAIN_SCREENS = 0.9;
    // The photo trails the scroll softly, like the hero's scrub: 1; the
    // curtain answers quicker.
    const LAG_PHOTO = 0.3;
    const LAG_CURTAIN = 0.13;
    // The curtain's edge also runs on the clock, so it keeps flaming in
    // place when the scroll rests half-way (client, 2026-12-17, as on
    // grail-app.com). Noise time per second of real time:
    const FLAME = 0.7;

    let hand: HandOff | null = null;
    let handFrom: 0 | 1 = 0;
    let handTarget = 0;
    let handShown = 0;
    let handRaf = 0;
    let handLastT = 0;
    let handT0 = 0;
    // A stray nudge (a trackpad's last tick) must not leave a hand-off
    // open: if it got less than this in total, it glides back and ends
    // once the wheel rests. Under one mouse-wheel notch (~100 px), so a
    // mouse can still go step by step.
    const SNAP_PX = 40;
    const SNAP_IDLE_MS = 350;
    let handSnap = 0;
    let handPushed = 0; // wheel px taken since the hand-off opened
    let handDir = 0; // sign of the last input
    // ended where it began from a mere nudge: no cooldown after it
    let handQuiet = false;
    let handOver = 0; // wheel px pushed past the end of a flowsOn hand-off

    const people = reunionsEl!.querySelector<HTMLElement>(".s5-people-layers");
    const panels = reunionsEl!.querySelector<HTMLElement>(".s5-panels");
    const canHand = () =>
      !!blob && !window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    let panelsIn = false;
    let hoverHold = false;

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
    const easeSine = (t: number) => 0.5 - Math.cos(Math.PI * t) / 2;
    // The organic curtain over a car, q = 0 (black) → 1 (open). The noise
    // field advances with the scroll, so the shape keeps morphing as you
    // go, and with the clock, so it never freezes. The people fade in and
    // the panel texts assemble over the last stretch.
    function drawCurtain(open: number, q: number) {
      const flame = ((performance.now() - handT0) / 1000) * FLAME;
      blob!.setProgress(open, 1.2 + q * 3.2 + flame);
      if (people) gsap.set(people, { autoAlpha: Math.min(1, Math.max(0, (q - 0.5) / 0.35)) });
      setPanels(q > 0.75);
      // Coming in, the rollover answers as soon as the scene has formed
      // (people in, curtain past the corners), not at the very end of the
      // scroll. Leaving, it stays off from the first push.
      const entering = hand === subst ? handFrom === 0 : handFrom === 1;
      const hold = !entering || q < 0.85;
      if (hold !== hoverHold) {
        hoverHold = hold;
        slider.holdHover?.(hold);
      }
    }

    // ---- SUBSTITUTE ⇄ Reunions
    const SUBST_SWAP = PHOTO_SCREENS / (PHOTO_SCREENS + CURTAIN_SCREENS);
    let substSide: "quotes" | "reunions" = "quotes";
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
      // Same timing as the hero video's exit (Hero.astro): linear, the
      // smoothing comes from the scroll lag. The mask closes over the
      // first 60%; the lift starts at 27% and ends with the timeline.
      const tl = gsap.timeline({ paused: true, defaults: { ease: "none" } });
      tl.fromTo(fades, { autoAlpha: 1 }, { autoAlpha: 0, duration: 0.6 }, 0);
      tl.fromTo(
        photo,
        { clipPath: `inset(${t}px ${rt}px ${b}px ${l}px)` },
        {
          clipPath: `inset(${t}px ${rt + visW * 0.25}px ${b + visH * 0.5}px ${l + visW * 0.25}px)`,
          duration: 0.6,
        },
        0,
      );
      // what is left (the top half, starting at the viewport top) leaves
      // through the top edge
      tl.fromTo(photo, { y: 0 }, { y: -(r.top + t + visH * 0.5 + 24), duration: 0.73 }, 0.27);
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

    // The two flows, swapped while the screen is black.
    function substShowQuotes() {
      substSide = "quotes";
      canvasEl!.style.opacity = "0";
      showReunions(false);
      setFlow("quotes");
      window.scrollTo(0, maxScrollQuotes()); // Lenis is stopped: native
      photoTl ??= buildPhotoTl();
    }
    function substShowReunions() {
      substSide = "reunions";
      car = 0;
      setFlow("reunions");
      showReunions(true);
      slider.setSlideInstant(0);
      if (people) gsap.set(people, { autoAlpha: 0 });
      panelsIn = true; // force the hide below
      setPanels(false);
      canvasEl!.style.opacity = "1";
    }
    function substRender(p: number) {
      if (p < SUBST_SWAP) {
        if (substSide !== "quotes") substShowQuotes();
        photoTl?.progress(p / SUBST_SWAP);
        return;
      }
      if (substSide !== "reunions") {
        photoTl?.progress(1);
        substShowReunions();
      }
      const q = (p - SUBST_SWAP) / (1 - SUBST_SWAP);
      // the hole starts opening right away (0.18)
      drawCurtain(0.18 + 0.82 * easeSine(q), q);
    }
    const subst: HandOff = {
      swap: SUBST_SWAP,
      screens: PHOTO_SCREENS + CURTAIN_SCREENS,
      lag: (p) => (p < SUBST_SWAP ? LAG_PHOTO : LAG_CURTAIN),
      flames: (p) => p >= SUBST_SWAP,
      begin(from) {
        if (from === 0) {
          substSide = "quotes";
          photoTl = buildPhotoTl();
        } else {
          substSide = "reunions";
          panelsIn = true;
          canvasEl!.style.opacity = "1";
          substRender(1);
        }
      },
      render: substRender,
      finish(at) {
        if (at === 1) {
          if (substSide !== "reunions") substShowReunions();
          canvasEl!.style.opacity = "0";
          if (people) gsap.set(people, { clearProps: "opacity,visibility" });
          setPanels(true);
          dropPhotoTl(); // Quotes is hidden: restore the photo for later
          mode = "reunions";
        } else {
          if (substSide !== "quotes") substShowQuotes();
          dropPhotoTl();
          // Reunions is hidden now, but the next way in (menu, gallery)
          // may be a plain curtain: leave its people and panels visible.
          // (their text is typed in again by that curtain)
          if (people) gsap.set(people, { clearProps: "opacity,visibility" });
          if (panels) gsap.set(panels, { clearProps: "opacity,visibility" });
          panelsIn = true;
          lockScroll(false);
          scrollToY(maxScrollQuotes());
          mode = "quotes";
        }
      },
    };

    // ---- Last car ⇄ Gallery
    const RISE_SCREENS = 1.7; // the gallery comes up
    const TURN_SCREENS = 1; // photo 1 → 2
    const EXIT_SCREENS = CURTAIN_SCREENS + RISE_SCREENS + TURN_SCREENS;
    const EXIT_SWAP = CURTAIN_SCREENS / EXIT_SCREENS;
    // Photo 2 starts opening over the last, slow stretch of the rise, so
    // the landing never reads as a stop.
    const RISE_END = RISE_SCREENS / (RISE_SCREENS + TURN_SCREENS);
    const TURN_FROM = RISE_END * 0.86;
    let exitSide: "reunions" | "gallery" = "reunions";
    let galleryTl: gsap.core.Timeline | null = null;
    const galleryGrid = galleryEl!.querySelector<HTMLElement>(".gallery-grid");
    const galleryNav = galleryEl!.querySelectorAll<HTMLElement>(".modal-nav");

    // A frame half as wide as the screen comes up from below and opens to
    // the full width. It is full height, so there is never black under
    // the photo, and it lands on a long ease-out: linear, it braked dead
    // (client, 2026-12-23).
    function buildGalleryTl(): gsap.core.Timeline | null {
      if (!galleryGrid) return null;
      const tl = gsap.timeline({ paused: true, defaults: { ease: "none" } });
      tl.fromTo(galleryGrid, { yPercent: 100 }, { yPercent: 0, duration: 1, ease: "sine.out" }, 0);
      tl.fromTo(
        galleryGrid,
        { clipPath: "inset(0% 25% 0% 25%)" },
        { clipPath: "inset(0% 0% 0% 0%)", duration: 0.85, ease: "sine.inOut" },
        0.15,
      );
      tl.fromTo(galleryNav, { autoAlpha: 0 }, { autoAlpha: 1, duration: 0.2 }, 0.8);
      return tl;
    }
    // g = 0 → 1 over the gallery's part: the rise, then the photo change.
    function drawGallery(g: number) {
      galleryTl?.progress(Math.min(1, g / RISE_END));
      const t = Math.min(1, Math.max(0, (g - TURN_FROM) / (1 - TURN_FROM)));
      w.gallerySlider?.scrub(easeSine(t));
    }
    function dropGalleryTl(landed: boolean) {
      w.gallerySlider?.close(landed);
      if (!galleryTl) return;
      galleryTl.progress(1).kill();
      galleryTl = null;
      if (galleryGrid) gsap.set(galleryGrid, { clearProps: "transform,clipPath" });
      gsap.set(galleryNav, { clearProps: "opacity,visibility" });
    }
    function exitShowReunions() {
      exitSide = "reunions";
      setFlow("reunions");
      showReunions(true);
      car = LAST_CAR; // Gallery may have been reached from the menu
      slider.setSlideInstant(LAST_CAR);
      if (people) gsap.set(people, { autoAlpha: 0 });
      panelsIn = true; // force the hide below
      setPanels(false);
      canvasEl!.style.opacity = "1";
    }
    function exitShowGallery() {
      exitSide = "gallery";
      canvasEl!.style.opacity = "0"; // black page behind the rising frame
      showReunions(false);
      setFlow("gallery");
      window.scrollTo(0, galleryTop()); // Lenis is stopped: native
      galleryParallax();
      galleryTl ??= buildGalleryTl();
      w.gallerySlider?.open(0); // (already open when turning back)
    }
    function exitRender(p: number) {
      if (p < EXIT_SWAP) {
        if (exitSide !== "reunions") {
          drawGallery(0);
          exitShowReunions();
        }
        const q = 1 - p / EXIT_SWAP;
        // from just inside the corners (0.85, where the edge shows) down
        // to fully closed, so the swap happens under pure black
        drawCurtain(0.85 * easeSine(q), q);
        return;
      }
      if (exitSide !== "gallery") exitShowGallery();
      drawGallery((p - EXIT_SWAP) / (1 - EXIT_SWAP));
    }
    const exit: HandOff = {
      swap: EXIT_SWAP,
      screens: EXIT_SCREENS,
      flowsOn: true,
      lag: (p) => (p < EXIT_SWAP ? LAG_CURTAIN : LAG_PHOTO),
      flames: (p) => p <= EXIT_SWAP,
      begin(from) {
        if (from === 0) {
          exitSide = "reunions";
          panelsIn = true;
          canvasEl!.style.opacity = "1";
          exitRender(0);
        } else {
          exitSide = "gallery";
          galleryTl = buildGalleryTl();
          w.gallerySlider?.open(1); // the photo on screen turns back first
          drawGallery(1);
        }
      },
      render: exitRender,
      finish(at) {
        if (at === 0) {
          if (exitSide !== "reunions") exitShowReunions();
          canvasEl!.style.opacity = "0";
          if (people) gsap.set(people, { clearProps: "opacity,visibility" });
          setPanels(true);
          dropGalleryTl(false);
          mode = "reunions"; // the page stays locked
        } else {
          if (exitSide !== "gallery") exitShowGallery();
          dropGalleryTl(true);
          // Reunions is hidden now: leave its people and panels visible
          // for the next way in (a curtain types the text in again).
          if (people) gsap.set(people, { clearProps: "opacity,visibility" });
          if (panels) gsap.set(panels, { clearProps: "opacity,visibility" });
          panelsIn = true;
          lockScroll(false);
          scrollToY(galleryTop());
          galleryParallax();
          mode = "gallery";
        }
      },
    };

    // ---- The driver, shared by both
    function handTick(now: number) {
      handRaf = 0;
      const h = hand;
      if (!h) return;
      const dt = handLastT ? Math.min(0.05, (now - handLastT) / 1000) : 1 / 60;
      handLastT = now;
      handShown += (handTarget - handShown) * (1 - Math.exp(-dt / h.lag(handShown)));
      // where the page scrolls on, don't wait for the lag's invisible tail
      const near = h.flowsOn && handTarget === 1 ? 0.02 : 0.0015;
      if (Math.abs(handTarget - handShown) < near) handShown = handTarget;
      h.render(handShown);
      if (handShown === handTarget && (handTarget === 0 || handTarget === 1)) {
        handEnd(handTarget);
        return;
      }
      // keep drawing at rest while the curtain is on screen: its edge
      // keeps moving in place
      if (handShown !== handTarget || h.flames(handShown)) {
        handRaf = requestAnimationFrame(handTick);
      }
    }
    function handRun() {
      if (handRaf) return;
      handLastT = 0; // a fresh start: no stale frame gap
      handRaf = requestAnimationFrame(handTick);
    }
    function handInput(delta: number) {
      if (!hand) return;
      const dist = window.innerHeight * hand.screens; // wheel px for 0 → 1
      const wanted = handTarget + delta / dist;
      handTarget = Math.min(1, Math.max(0, wanted));
      handOver = hand.flowsOn && wanted > 1 ? handOver + (wanted - 1) * dist : 0;
      handPushed += Math.abs(delta);
      if (delta) handDir = Math.sign(delta);
      // pushed back to where it began while still next to it (a nudge,
      // or its glide back): close now and let the next scroll through
      if (handTarget === handFrom && Math.abs(handShown - handFrom) * dist < SNAP_PX) {
        handQuiet = true;
        handEnd(handFrom);
        return;
      }
      handQuiet = false;
      handRun();
      window.clearTimeout(handSnap);
      handSnap = window.setTimeout(snapBack, SNAP_IDLE_MS);
    }
    function snapBack() {
      // only a stray nudge: once it has taken more, resting near the
      // start is the user's choice
      if (!hand || handPushed >= SNAP_PX) return;
      handQuiet = true;
      handTarget = handFrom;
      handRun();
    }
    function handStart(h: HandOff, from: 0 | 1) {
      hand = h;
      handFrom = from;
      handPushed = 0;
      handDir = 0;
      handQuiet = false;
      handT0 = performance.now();
      handTarget = handShown = from;
      handOver = 0;
      hoverHold = true;
      slider.holdHover?.(true);
      resetOverscroll();
      lockScroll(true);
      blob!.setRim(BRAND_ORANGE);
      h.begin(from);
    }
    function handEnd(at: 0 | 1) {
      if (handRaf) cancelAnimationFrame(handRaf);
      handRaf = 0;
      window.clearTimeout(handSnap);
      const h = hand;
      hand = null;
      hoverHold = false;
      slider.holdHover?.(false);
      blob!.setRim(null);
      canvasEl!.style.opacity = "0";
      h?.finish(at);
      if (at === 1 && h?.flowsOn && !handQuiet) {
        // carry on down with what was scrolled past the end meanwhile
        cooldown = 0;
        settling = false;
        const over = Math.min(handOver, window.innerHeight * 0.8);
        if (over > 1) smoothTo(galleryTop() + over);
      } else if (!handQuiet) {
        // the trackpad's inertia must not carry on into the next car (a
        // nudge that closed again has none)
        cooldown = performance.now() + 600;
        settling = true;
        settleDir = handDir;
      }
      resetOverscroll();
    }
    // Menu clicks during a hand-off: settle on the side being shown.
    function handFinish() {
      if (hand) handEnd(handShown < hand.swap ? 0 : 1);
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
      // Behind the open side menu nothing moves: it has no scroll of its own
      // and, unlike the dialogs, does not stop Lenis. Zooming still works.
      if (document.getElementById("nav-side-menu")?.classList.contains("is-open")) {
        if (!e.ctrlKey) block(e);
        return;
      }
      if (hand) {
        block(e);
        if (vertical(e)) handInput(e.deltaY);
        return;
      }
      // turning back right after a hand-off is a new gesture, not its fling
      if (settling && e.deltaY * settleDir < 0) {
        settling = false;
        cooldown = 0;
      }
      if (animating || performance.now() < cooldown) {
        if (settling) cooldown = Math.max(cooldown, performance.now() + 120);
        // During a transition / cooldown, freeze everything (Lenis too).
        if (mode !== "quotes") block(e);
        return;
      }
      settling = false;
      const max = OVERSCROLL_MAX();

      if (mode === "quotes") {
        if (e.deltaY > 0 && vertical(e) && window.scrollY >= maxScrollQuotes() - 1) {
          block(e);
          scrollToY(maxScrollQuotes());
          if (canHand()) {
            handStart(subst, 0);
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
        if (e.deltaY < 0 && vertical(e) && window.scrollY <= galleryTop() + 1) {
          block(e);
          scrollToY(galleryTop());
          if (canHand()) {
            handStart(exit, 1); // back to the last car, scrubbed
            handInput(e.deltaY);
            return;
          }
          overscroll += -e.deltaY;
          if (overscroll >= max) galleryToReunions();
        } else if (e.deltaY > 0 && overscroll > 0) {
          overscroll = Math.max(0, overscroll - e.deltaY);
        }
        // Downward / mid-section → native (Lenis) scroll into Stories. Free.
        return;
      }

      // reunions: fully locked. Accumulated overscroll drives car nav +
      // crossings: leaving takes the same push as changing car, then the
      // hand-off follows the scroll. Sideways swipes don't count.
      block(e);
      if (!vertical(e)) return;
      overscroll += e.deltaY;
      if (overscroll >= max) {
        resetOverscroll();
        if (car < LAST_CAR) reunionsCarTo(car + 1);
        else if (canHand()) {
          handStart(exit, 0); // on to the Gallery, scrubbed
          handInput(e.deltaY);
        } else reunionsToGallery();
      } else if (overscroll <= -max) {
        resetOverscroll();
        if (car > 0) reunionsCarTo(car - 1);
        else if (canHand()) {
          handStart(subst, 1); // back to SUBSTITUTE, scrubbed
          handInput(e.deltaY);
        } else reunionsToQuotes();
      }
    }
    window.addEventListener("wheel", onWheel, { passive: false, capture: true });

    let lastTouchY: number | null = null;
    let lastTouchX = 0;
    window.addEventListener(
      "touchstart",
      (e: TouchEvent) => {
        lastTouchY = e.touches[0]?.clientY ?? null;
        lastTouchX = e.touches[0]?.clientX ?? 0;
      },
      { passive: true },
    );
    window.addEventListener(
      "touchmove",
      (e: TouchEvent) => {
        if (lastTouchY === null) return;
        const y = e.touches[0]?.clientY ?? lastTouchY;
        const x = e.touches[0]?.clientX ?? lastTouchX;
        // During the hand-off the page is locked, so a swipe has no
        // momentum to carry it: give the finger twice the reach.
        const delta = (lastTouchY - y) * (hand ? 2 : 1);
        const deltaX = lastTouchX - x;
        lastTouchY = y;
        lastTouchX = x;
        onWheel({
          deltaY: delta,
          deltaX,
          ctrlKey: e.touches.length > 1, // a pinch, as trackpads report it
          preventDefault: () => e.preventDefault(),
        } as WheelEvent);
      },
      { passive: false },
    );

    console.log("[section-slider] ready", { lastCar: LAST_CAR });
  });
}
