// ============================================
// TEXT REVEAL — the site's single "title entrance" language for the
// orange titles.
//
// It is the footer tagline's effect (THERE IS NO SUBSTITUTE, bottom of
// the page): every char moves in on its own — alternately from above and
// below — with its own speed and delay, fading in, and its blur clears
// just after it lands. Same values as gsap-text-random-blur's footer use.
//
//   titleHide(el)            — split (once) and park the chars hidden
//   titleIn(el, opts)        — play the entrance
//   titleOut(el, opts)       — play the exit (up or down)
//   revealWhenVisible(el, …) — titleIn when the element is really on
//                              screen (slider-layer aware), out when it
//                              leaves below
// ============================================

import gsap from "gsap";
import { SplitText } from "gsap/SplitText";

gsap.registerPlugin(SplitText);

const Y = 30; // px each char travels
const BLUR = 6; // px
// non-uniform per-char timing so the cascade never feels mechanical
const ENTER_SPEEDS = [0.45, 0.55, 0.38, 0.5, 0.62, 0.42, 0.52, 0.47, 0.58, 0.44];
const ENTER_DELAYS = [0, 0.06, 0.03, 0.1, 0.05, 0.12, 0.02, 0.08, 0.09, 0.04];
const EXIT_SPEEDS = [0.28, 0.35, 0.22, 0.3, 0.38, 0.25, 0.32, 0.27, 0.36, 0.26];
const EXIT_DELAYS = [0, 0.04, 0.02, 0.07, 0.03, 0.09, 0.01, 0.05, 0.06, 0.02];
const BLUR_ENTER = 0.9;
const BLUR_EXIT = 0.4;

const pick = (arr: number[], i: number) => arr[i % arr.length];
// even chars come from below, odd from above
const yOf = (i: number) => (i % 2 === 0 ? Y : -Y);

const splits = new WeakMap<HTMLElement, SplitText>();

function charsOf(el: HTMLElement): HTMLElement[] {
  let split = splits.get(el);
  if (!split) {
    // words keep chars from wrapping apart; no line mask — chars travel
    // in from both sides of the line
    split = SplitText.create(el, {
      type: "words,chars",
      wordsClass: "tr-word",
      charsClass: "tr-char",
    });
    splits.set(el, split);
  }
  return split.chars as HTMLElement[];
}

function hiddenState(i: number) {
  return { y: yOf(i), opacity: 0, filter: `blur(${BLUR}px)` };
}

export function titleHide(el: HTMLElement | null) {
  if (!el) return;
  const chars = charsOf(el);
  gsap.killTweensOf(chars);
  chars.forEach((c, i) => gsap.set(c, hiddenState(i)));
}

export interface TitleInOptions {
  delay?: number;
  /** kept for callers; the random-blur rhythm has its own timing */
  duration?: number;
  maxSpread?: number;
}

export function titleIn(el: HTMLElement | null, opts: TitleInOptions = {}) {
  if (!el) return null;
  const chars = charsOf(el);
  gsap.killTweensOf(chars);
  const tl = gsap.timeline({ delay: opts.delay ?? 0 });
  chars.forEach((c, i) => {
    const at = pick(ENTER_DELAYS, i);
    tl.set(c, hiddenState(i), 0)
      .to(c, { y: 0, opacity: 1, duration: pick(ENTER_SPEEDS, i), ease: "expo.out" }, at)
      .to(c, { filter: "blur(0px)", duration: BLUR_ENTER, ease: "power1.out" }, at);
  });
  return tl;
}

export interface TitleOutOptions {
  /** kept for callers; chars leave alternately up and down */
  direction?: "up" | "down";
  delay?: number;
}

export function titleOut(el: HTMLElement | null, opts: TitleOutOptions = {}) {
  if (!el) return null;
  const chars = charsOf(el);
  gsap.killTweensOf(chars);
  const tl = gsap.timeline({ delay: opts.delay ?? 0 });
  chars.forEach((c, i) => {
    const at = pick(EXIT_DELAYS, i);
    tl.to(c, { y: -yOf(i), opacity: 0, duration: pick(EXIT_SPEEDS, i), ease: "expo.in" }, at)
      // blur leads the exit
      .to(c, { filter: `blur(${BLUR}px)`, duration: BLUR_EXIT, ease: "power2.in" }, at);
  });
  return tl;
}

export interface RevealWhenVisibleOptions extends TitleInOptions {
  /** fraction of the element that must be on screen (default 0.35) */
  threshold?: number;
  /** IntersectionObserver rootMargin (default trims the bottom 12%) */
  rootMargin?: string;
  /** run alongside the entrance (e.g. chain a tagline / CTA) */
  onShow?: () => void;
  /** run when it is parked hidden again */
  onHide?: () => void;
}

/**
 * Plays titleIn the first time each "visit" the element is really on
 * screen, and parks it hidden again when it leaves through the bottom
 * (scrolling back up), so it re-enters next time.
 *
 * IntersectionObserver instead of ScrollTrigger on purpose: the home's
 * section-slider moves sections in and out of the document flow
 * (fixed .slider-layer ↔ in-flow) without refreshing ScrollTrigger, so
 * precomputed scroll positions go stale. A fixed, inactive layer always
 * "intersects", so it is ignored until it is actually shown.
 */
export function revealWhenVisible(
  el: HTMLElement | null,
  opts: RevealWhenVisibleOptions = {},
) {
  if (!el) return;
  titleHide(el);
  let shown = false;

  const isParkedLayer = () =>
    !!el.closest(".slider-layer:not(.slider-layer--active)");

  const io = new IntersectionObserver(
    (entries) => {
      for (const entry of entries) {
        if (entry.isIntersecting && !isParkedLayer()) {
          if (!shown) {
            shown = true;
            titleIn(el, opts);
            opts.onShow?.();
          }
        } else if (shown && entry.boundingClientRect.top > 0) {
          // left through the bottom → reset for the next entrance
          shown = false;
          titleHide(el);
          opts.onHide?.();
        }
      }
    },
    {
      threshold: opts.threshold ?? 0.35,
      rootMargin: opts.rootMargin ?? "0px 0px -12% 0px",
    },
  );
  io.observe(el);

  // Re-evaluate when a parent layer is activated / returned to the flow
  // (re-observing makes the IO report the current state again).
  const layer = el.closest<HTMLElement>("section");
  if (layer) {
    new MutationObserver(() => {
      io.unobserve(el);
      io.observe(el);
    }).observe(layer, { attributes: true, attributeFilter: ["class"] });
  }
}
