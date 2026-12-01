// ============================================
// SIGNATURE DRAW — a signature that is traced, not wiped.
//
// The signature SVGs are filled outlines (no centre-line), so the pen
// stroke is reconstructed from those outlines: the SVG is inlined, every
// shape gets a thin stroke whose dash is animated from hidden to drawn,
// shapes start in the order a hand moves (left → right), and the fill
// comes in behind the pen once the line has passed. It reads as ink
// being written instead of a mask sweeping over a picture.
//
//   drawSignature(container, url, { delay })  → cancel function
// ============================================

import gsap from "gsap";

const cache = new Map<string, Promise<string>>();

function loadSvg(url: string): Promise<string> {
  let p = cache.get(url);
  if (!p) {
    p = fetch(url).then((r) => (r.ok ? r.text() : Promise.reject(r.status)));
    cache.set(url, p);
  }
  return p;
}

export interface DrawSignatureOptions {
  delay?: number;
  /** seconds for the pen to cross the whole signature */
  duration?: number;
  alt?: string;
}

export function drawSignature(
  container: HTMLElement,
  url: string,
  opts: DrawSignatureOptions = {},
): () => void {
  let cancelled = false;
  let tl: gsap.core.Timeline | null = null;
  container.innerHTML = "";

  loadSvg(url)
    .then((markup) => {
      if (cancelled) return;
      const doc = new DOMParser().parseFromString(markup, "image/svg+xml");
      const svg = doc.documentElement as unknown as SVGSVGElement;
      if (!svg || svg.nodeName.toLowerCase() !== "svg") throw new Error("bad svg");
      svg.removeAttribute("width");
      svg.removeAttribute("height");
      svg.setAttribute("role", "img");
      if (opts.alt) svg.setAttribute("aria-label", opts.alt);
      svg.classList.add("sig-svg");
      container.appendChild(document.importNode(svg, true));

      const live = container.querySelector<SVGSVGElement>("svg")!;
      // Only visible ink: skip shapes used as mask / clip definitions.
      const shapes = Array.from(
        live.querySelectorAll<SVGGeometryElement>("path, polygon, polyline, rect, circle, ellipse"),
      ).filter((el) => !el.closest("mask, clipPath, defs"));
      if (!shapes.length) return;

      const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
      if (reduce) return; // static, fully inked

      const vb = live.viewBox.baseVal;
      const width = vb && vb.width ? vb.width : live.getBBox().width || 1;
      const originX = vb ? vb.x : 0;
      const strokeW = Math.max(0.5, (vb?.height || 60) / 90);
      const duration = opts.duration ?? 1.6;
      const penSpan = duration * 0.75; // when the last shape starts

      tl = gsap.timeline({ delay: opts.delay ?? 0 });

      for (const el of shapes) {
        let len = 0;
        let x = 0;
        try {
          len = el.getTotalLength();
          x = (el.getBBox().x - originX) / width;
        } catch {
          continue;
        }
        if (!len) continue;
        const ink = el.getAttribute("fill") || "currentColor";
        el.style.stroke = ink === "none" ? "currentColor" : ink;
        el.style.strokeWidth = String(strokeW);
        el.style.strokeLinecap = "round";
        el.style.strokeLinejoin = "round";
        el.style.strokeDasharray = `${len}`;
        el.style.strokeDashoffset = `${len}`;
        el.style.fillOpacity = "0";

        const at = Math.min(1, Math.max(0, x)) * penSpan;
        // a shape's own drawing time scales with its length, capped, so
        // long strokes glide and specks pop
        const own = gsap.utils.clamp(0.25, 0.9, len / (width * 1.5));
        tl.to(el, { strokeDashoffset: 0, duration: own, ease: "power1.inOut" }, at)
          .to(el, { fillOpacity: 1, duration: 0.45, ease: "power2.out" }, at + own * 0.7)
          .to(el, { strokeOpacity: 0, duration: 0.4, ease: "none" }, at + own);
      }
    })
    .catch(() => {
      // fallback: the plain image (no animation) if the SVG can't be read
      if (cancelled) return;
      container.innerHTML = `<img src="${url}" alt="${opts.alt ?? ""}">`;
    });

  return () => {
    cancelled = true;
    tl?.kill();
  };
}
