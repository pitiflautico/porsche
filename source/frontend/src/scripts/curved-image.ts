// ============================================
// CURVED IMAGE — a photo as a thin sheet bent around a large cylinder.
//
// The frame keeps its layout box; the visible photo is rebuilt from N
// horizontal strips, each a band of the same image. Every strip sits on
// an arc around a horizontal axis: the top edge hangs upright at the back
// and the sheet sweeps forward towards its bottom edge, like a ramp. In
// perspective the photo's sides start straight at the top and flare out
// below (client's red outline, 2026-12-23; it used to bulge the other
// way). The bend sits in the upper part of the photo, the one on screen
// while it comes up; below it the sheet goes on straight. It flattens as
// `curve` goes to 0, its top edge never leaving its place. The same strips carry an inner offset,
// which gives the in-mask parallax (the photo drifts inside its frame).
//
//   const ci = createCurvedImage(picture)
//   ci.setCurve(0.8)   // slope the sheet reaches, in radians (0 = flat)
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
  const frameCs = getComputedStyle(frame);

  const stage = document.createElement("div");
  stage.className = "ci-stage";
  stage.setAttribute("aria-hidden", "true");
  Object.assign(stage.style, {
    position: "absolute",
    inset: "0",
    perspective: "1100px",
    perspectiveOrigin: "50% 0%", // the top edge stays put as it bends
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
    // the frame's rounded corners, on the sheet itself: bent, it reaches
    // past the frame
    if (i === 0) {
      strip.style.borderTopLeftRadius = frameCs.borderTopLeftRadius;
      strip.style.borderTopRightRadius = frameCs.borderTopRightRadius;
    } else if (i === N - 1) {
      strip.style.borderBottomLeftRadius = frameCs.borderBottomLeftRadius;
      strip.style.borderBottomRightRadius = frameCs.borderBottomRightRadius;
    }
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
    // length of the bend, from the top edge down
    const L = Math.min(innerHeight * 0.45, H * 0.7);
    const R = theta > 1e-4 ? L / theta : 0;
    // The top hangs a little behind the frame's plane and the sheet comes
    // through it as it sweeps forward, so it flares wider than the frame.
    const back = R * (1 - Math.cos(theta)) * 0.8;
    frame.style.overflow = R ? "visible" : "";
    for (let i = 0; i < N; i++) {
      const s = (i + 0.5) / N; // 0 (top) … 1 (bottom)
      if (R) {
        const y0 = s * H;
        const a = Math.min(1, y0 / L) * theta; // slope of the sheet here
        const past = Math.max(0, y0 - L); // straight on after the bend
        const y = R * Math.sin(a) + past * Math.cos(theta);
        const z = R * (1 - Math.cos(a)) + past * Math.sin(theta) - back;
        strips[i].style.transform =
          `translate3d(0, ${(y - y0).toFixed(2)}px, ${z.toFixed(2)}px) rotateX(${a.toFixed(4)}rad)`;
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
