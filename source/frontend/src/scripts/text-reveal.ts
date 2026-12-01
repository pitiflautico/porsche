// ============================================
// TEXT REVEAL — the site's single "title entrance" language.
//
// It is the white intro titles' effect (THERE / IS / NO / SUBSTITUTE),
// made reusable so every orange subtitle, section title and menu item
// enters the same way: chars rise from under their line's mask, tilted
// back on X (curved → flat), blurred, fading in.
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

const HIDDEN = {
  yPercent: 115,
  rotateX: -65,
  transformPerspective: 900,
  transformOrigin: "50% 100%",
  filter: "blur(8px)",
  opacity: 0,
} as const;

const splits = new WeakMap<HTMLElement, SplitText>();

function charsOf(el: HTMLElement): Element[] {
  let split = splits.get(el);
  if (!split) {
    // lines are masked (overflow clip) so nothing shows below the line's
    // baseline while the chars rise; words keep chars from wrapping apart.
    split = SplitText.create(el, {
      type: "lines,words,chars",
      mask: "lines",
      linesClass: "tr-line",
      wordsClass: "tr-word",
      charsClass: "tr-char",
    });
    splits.set(el, split);
  }
  return split.chars;
}

/** Same per-char rhythm as the white titles, capped so long subtitles
 *  don't take forever: the whole cascade lasts at most `maxSpread` s. */
function staggerFor(count: number, maxSpread = 0.7): number {
  return Math.min(0.055, maxSpread / Math.max(1, count));
}

export function titleHide(el: HTMLElement | null) {
  if (!el) return;
  const chars = charsOf(el);
  gsap.killTweensOf(chars);
  gsap.set(chars, HIDDEN);
}

export interface TitleInOptions {
  delay?: number;
  duration?: number;
  maxSpread?: number;
}

export function titleIn(el: HTMLElement | null, opts: TitleInOptions = {}) {
  if (!el) return null;
  const chars = charsOf(el);
  gsap.killTweensOf(chars);
  return gsap.fromTo(chars, HIDDEN, {
    yPercent: 0,
    rotateX: 0,
    filter: "blur(0px)",
    opacity: 1,
    duration: opts.duration ?? 0.9,
    ease: "power3.out",
    stagger: staggerFor(chars.length, opts.maxSpread),
    delay: opts.delay ?? 0,
  });
}

export interface TitleOutOptions {
  direction?: "up" | "down";
  delay?: number;
}

export function titleOut(el: HTMLElement | null, opts: TitleOutOptions = {}) {
  if (!el) return null;
  const chars = charsOf(el);
  const up = (opts.direction ?? "up") === "up";
  gsap.killTweensOf(chars);
  return gsap.to(chars, {
    yPercent: up ? -110 : 110,
    rotateX: up ? 65 : -65,
    filter: "blur(8px)",
    opacity: 0,
    duration: 0.5,
    ease: "power2.in",
    stagger: { each: staggerFor(chars.length, 0.35), from: up ? "start" : "end" },
    delay: opts.delay ?? 0,
  });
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
