// ============================================
// CURVED IMAGE — a photo as a thin sheet bent around a large cylinder.
//
// The frame keeps its layout box; the visible photo is rebuilt from N
// horizontal strips, each a band of the same image. Every strip sits on
// an arc around a horizontal axis (convex: the middle is nearest), so in
// perspective the sides of the photo bow — a sheet slightly curved that
// flattens as `curve` goes to 0. The same strips carry an inner offset,
// which gives the in-mask parallax (the photo drifts inside its frame).
//
//   const ci = createCurvedImage(picture)
//   ci.setCurve(0.8)   // total arc in radians (0 = flat)
//   ci.setShift(0.04)  // inner drift, fraction of the frame height
// ============================================

export interface CurvedImage {
  setCurve(radians: number): void;
  setShift(fraction: number): void;
  destroy(): void;
}

export interface CurvedImageOptions {
  strips?: number;
  /** how much the photo is oversized inside the frame for the parallax */
  overscan?: number;
}

export function createCurvedImage(
  frame: HTMLElement,
  opts: CurvedImageOptions = {},
): CurvedImage | null {
  const img = frame.querySelector<HTMLImageElement>("img");
  if (!img) return null;

  const N = Math.max(2, opts.strips ?? 10);
  // generous: the drift plus the bend's perspective pull must never
  // expose the frame's edge
  const overscan = opts.overscan ?? 1.26;
  const cs = getComputedStyle(img);

  const stage = document.createElement("div");
  stage.className = "ci-stage";
  stage.setAttribute("aria-hidden", "true");
  Object.assign(stage.style, {
    position: "absolute",
    inset: "0",
    perspective: "1100px",
    pointerEvents: "none",
  });

  const clones: HTMLImageElement[] = [];
  const strips: HTMLElement[] = [];
  const bandPct = 100 / N;

  for (let i = 0; i < N; i++) {
    const strip = document.createElement("div");
    Object.assign(strip.style, {
      position: "absolute",
      left: "0",
      right: "0",
      top: `${i * bandPct}%`,
      // 1px overlap hides anti-aliasing seams between strips
      height: `calc(${bandPct}% + 1px)`,
      overflow: "hidden",
      backfaceVisibility: "hidden",
      transformOrigin: "50% 50%",
      willChange: "transform",
    });

    const clone = document.createElement("img");
    clone.alt = "";
    clone.decoding = "async";
    clone.src = img.currentSrc || img.src;
    Object.assign(clone.style, {
      position: "absolute",
      left: "0",
      width: "100%",
      // the clone is the full frame height, offset so this strip shows
      // its own band of it
      height: `${N * 100}%`,
      top: `${-i * 100}%`,
      maxWidth: "none",
      objectFit: cs.objectFit || "cover",
      objectPosition: cs.objectPosition || "50% 50%",
      // the clone box IS the full image, so its centre is the photo's
      // centre for every strip → all strips scale/shift in lockstep
      transformOrigin: "50% 50%",
      willChange: "transform",
    });

    strip.appendChild(clone);
    stage.appendChild(strip);
    strips.push(strip);
    clones.push(clone);
  }

  // Keep the original <img> for layout (some frames size from it), hide it.
  img.style.visibility = "hidden";
  frame.appendChild(stage);

  let curve = 0;
  let shift = 0;
  let raf = 0;

  function apply() {
    raf = 0;
    const H = frame.clientHeight || 1;
    const theta = curve;
    const R = theta > 1e-4 ? H / theta : 0;
    for (let i = 0; i < N; i++) {
      const s = (i + 0.5) / N - 0.5; // −0.5 … 0.5
      if (R) {
        const a = s * theta;
        const y0 = s * H;
        const y = R * Math.sin(a);
        const z = -R * (1 - Math.cos(a));
        strips[i].style.transform =
          `translate3d(0, ${(y - y0).toFixed(2)}px, ${z.toFixed(2)}px) rotateX(${(-a).toFixed(4)}rad)`;
      } else {
        strips[i].style.transform = "";
      }
    }
    const t = `translate3d(0, ${(shift * H).toFixed(2)}px, 0) scale(${overscan})`;
    for (const c of clones) c.style.transform = t;
  }
  const schedule = () => {
    if (!raf) raf = requestAnimationFrame(apply);
  };

  apply();

  return {
    setCurve(r: number) {
      curve = Math.max(0, r);
      schedule();
    },
    setShift(f: number) {
      shift = f;
      schedule();
    },
    destroy() {
      if (raf) cancelAnimationFrame(raf);
      stage.remove();
      img.style.visibility = "";
    },
  };
}
