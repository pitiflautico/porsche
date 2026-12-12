// ============================================
// STORY PLAYER — "Conoce esta historia" in three continuous moments:
//
//   1. the orange button
//   2. hover → the button opens into a small, muted, playing preview of
//      the story's film (it grows out of the button's own box)
//   3. click → that same preview grows into the full-screen player and
//      the film carries on with sound (no cut, no reload)
//
// One player element is shared by every reunion panel; each CTA carries
// its film's YouTube id (data-video) and a 4 s local clip cut from that
// film (data-preview). The clip is what moves on hover — it starts at
// once, unlike an embed. The YouTube embed loads muted behind it during
// the hover; on click the clip keeps looping while the frame grows, then
// dissolves into the film, which starts from the top with sound. Touch
// devices (no hover) skip moment 2: a tap grows the player straight from
// the button.
//
// The films are 2.4:1 inside a letterboxed 16:9, so the frame is 2.4:1
// everywhere and the 16:9 embed is centred inside it: the bars fall
// outside the frame and clip and film line up exactly.
// ============================================

import gsap from "gsap";

const PREVIEW_W = 400;
const ASPECT = 2.4; // footage aspect (clip and film)
const RADIUS = 10;
// The frame starts as the button's orange outline; once it grows into
// the preview (and the player) the line fades out, and it comes back as
// the frame shrinks into the button again.
const LINE_ON = "rgba(250, 151, 2, 1)";
const LINE_OFF = "rgba(250, 151, 2, 0)";

function ytSrc(id: string) {
  const p = new URLSearchParams({
    autoplay: "1",
    mute: "1",
    controls: "0",
    loop: "1",
    playlist: id,
    playsinline: "1",
    rel: "0",
    modestbranding: "1",
    iv_load_policy: "3",
    enablejsapi: "1",
    origin: location.origin,
  });
  return `https://www.youtube-nocookie.com/embed/${id}?${p}`;
}

export function initStoryPlayer(ctas: HTMLElement[]) {
  const root = document.querySelector<HTMLElement>("[data-story-player]");
  if (!root || !ctas.length) return;
  const frame = root.querySelector<HTMLElement>("[data-story-frame]")!;
  const media = root.querySelector<HTMLElement>("[data-story-media]")!;
  const clip = root.querySelector<HTMLVideoElement>("[data-story-clip]")!;
  const backdrop = root.querySelector<HTMLElement>("[data-story-backdrop]")!;
  const closeBtn = root.querySelector<HTMLElement>(".story-player__close");

  const canHover = window.matchMedia("(hover: hover) and (pointer: fine)").matches;
  const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;

  type State = "idle" | "preview" | "open";
  let state: State = "idle";
  let owner: HTMLElement | null = null; // CTA the player belongs to now
  let iframe: HTMLIFrameElement | null = null;
  let currentId = "";
  let leaveTimer = 0;

  gsap.set(root, { autoAlpha: 0 });

  const ytCommand = (func: string, args: unknown[] = []) =>
    iframe?.contentWindow?.postMessage(JSON.stringify({ event: "command", func, args }), "*");

  let iframeReady = false;
  function playClip(src: string | undefined) {
    if (src && !clip.src.endsWith(src)) clip.src = src;
    gsap.killTweensOf(clip);
    gsap.set(clip, { opacity: 1 });
    clip.play().catch(() => {});
  }

  function ensureVideo(id: string, previewSrc?: string) {
    playClip(previewSrc);
    if (currentId === id && iframe) return;
    currentId = id;
    iframeReady = false;
    iframe?.remove();
    iframe = document.createElement("iframe");
    iframe.src = ytSrc(id);
    iframe.title = "Video";
    iframe.allow = "autoplay; encrypted-media; picture-in-picture; fullscreen";
    iframe.setAttribute("allowfullscreen", "");
    iframe.className = "story-player__iframe";
    // loads (muted) under the clip; it only shows once the player opens
    iframe.addEventListener("load", () => {
      iframeReady = true;
    });
    media.appendChild(iframe);
  }

  // ---- geometry -----------------------------------------------------
  const btnRect = () => owner!.getBoundingClientRect();
  function previewRect() {
    const b = btnRect();
    const w = Math.max(PREVIEW_W, b.width);
    const h = w / ASPECT;
    // grows upward from the button, aligned to its left edge, kept on screen
    const left = Math.min(Math.max(16, b.left), innerWidth - w - 16);
    const top = Math.max(16, b.bottom - h);
    return { left, top, width: w, height: h };
  }
  function openRect() {
    const maxW = innerWidth * 0.86;
    const maxH = innerHeight * 0.8;
    const w = Math.min(maxW, maxH * ASPECT);
    const h = w / ASPECT;
    return { left: (innerWidth - w) / 2, top: (innerHeight - h) / 2, width: w, height: h };
  }
  const place = (r: { left: number; top: number; width: number; height: number }) => ({
    left: r.left,
    top: r.top,
    width: r.width,
    height: r.height,
  });

  // ---- transitions --------------------------------------------------
  function showPreview(cta: HTMLElement) {
    const id = cta.dataset.video;
    if (!id) return;
    window.clearTimeout(leaveTimer);
    if (state === "open") return;
    if (state === "preview" && owner === cta) return;
    owner = cta;
    ensureVideo(id, cta.dataset.preview);
    state = "preview";
    root.classList.add("is-preview");
    root.classList.remove("is-open");
    const b = btnRect();
    gsap.killTweensOf([frame, root, backdrop, owner]);
    gsap.set(root, { autoAlpha: 1 });
    gsap.set(backdrop, { autoAlpha: 0 });
    if (frame.dataset.placed !== "1") {
      gsap.set(frame, { ...place(b), borderRadius: 8, borderColor: LINE_ON });
      frame.dataset.placed = "1";
    }
    gsap.to(frame, {
      ...place(previewRect()),
      borderRadius: RADIUS,
      duration: reduce ? 0 : 0.7,
      ease: "expo.out",
    });
    gsap.to(frame, { borderColor: LINE_OFF, duration: reduce ? 0 : 0.5, ease: "power1.out" });
    gsap.to(owner, { autoAlpha: 0, duration: 0.25 });
  }

  function hidePreview() {
    if (state !== "preview" || !owner) return;
    state = "idle";
    const cta = owner;
    const b = cta.getBoundingClientRect();
    gsap.to(cta, { autoAlpha: 1, duration: 0.3, delay: 0.25 });
    gsap.to(frame, {
      ...place(b),
      borderRadius: 8,
      borderColor: LINE_ON,
      duration: reduce ? 0 : 0.5,
      ease: "power3.inOut",
    });
    gsap.to(root, {
      autoAlpha: 0,
      duration: 0.25,
      delay: reduce ? 0 : 0.3,
      onComplete: () => {
        root.classList.remove("is-preview");
        frame.dataset.placed = "";
        clip.pause();
      },
    });
  }

  function open(cta: HTMLElement) {
    const id = cta.dataset.video;
    if (!id) return;
    window.clearTimeout(leaveTimer);
    if (state !== "preview" || owner !== cta) {
      // touch / keyboard: grow straight from the button
      owner = cta;
      ensureVideo(id, cta.dataset.preview);
      gsap.set(root, { autoAlpha: 1 });
      gsap.set(frame, { ...place(btnRect()), borderRadius: 8, borderColor: LINE_ON });
      gsap.set(cta, { autoAlpha: 0 });
    }
    state = "open";
    root.classList.remove("is-preview");
    root.classList.add("is-open");
    root.setAttribute("aria-hidden", "false");
    document.body.classList.add("is-dialog-open");
    (window as any).lenis?.stop?.();
    gsap.killTweensOf([frame, backdrop]);
    gsap.to(backdrop, { autoAlpha: 1, duration: 0.6, ease: "power2.out" });
    const session = ++openSession;
    gsap.to(frame, {
      ...place(openRect()),
      borderRadius: 4,
      duration: reduce ? 0 : 1.05,
      ease: "expo.inOut",
      onComplete: () => handOverToFilm(session),
    });
    gsap.to(frame, { borderColor: LINE_OFF, duration: reduce ? 0 : 0.5, ease: "power1.out" });
    window.setTimeout(() => closeBtn?.focus({ preventScroll: true }), 400);
  }

  // The clip keeps looping while the frame grows; once the embed is
  // ready, the film starts from the top with sound and the clip
  // dissolves into it.
  let openSession = 0;
  function handOverToFilm(session: number) {
    const started = performance.now();
    const go = () => {
      if (session !== openSession || state !== "open") return;
      if (!iframeReady && performance.now() - started < 8000) {
        window.setTimeout(go, 150);
        return;
      }
      ytCommand("seekTo", [0, true]);
      ytCommand("unMute");
      ytCommand("setVolume", [100]);
      ytCommand("playVideo");
      gsap.to(clip, {
        opacity: 0,
        duration: 0.7,
        delay: 0.45,
        ease: "power1.inOut",
        onComplete: () => {
          if (session === openSession) clip.pause();
        },
      });
    };
    go();
  }

  function close() {
    if (state !== "open" || !owner) return;
    const cta = owner;
    state = "idle";
    openSession++;
    ytCommand("mute");
    // the clip comes back over the film so the frame shrinks in motion
    playClip(cta.dataset.preview);
    root.setAttribute("aria-hidden", "true");
    document.body.classList.remove("is-dialog-open");
    (window as any).lenis?.start?.();
    gsap.to(backdrop, { autoAlpha: 0, duration: 0.5, ease: "power2.inOut" });
    gsap.to(frame, {
      ...place(cta.getBoundingClientRect()),
      borderRadius: 8,
      borderColor: LINE_ON,
      duration: reduce ? 0 : 0.8,
      ease: "expo.inOut",
    });
    gsap.to(cta, { autoAlpha: 1, duration: 0.3, delay: reduce ? 0 : 0.6 });
    gsap.to(root, {
      autoAlpha: 0,
      duration: 0.25,
      delay: reduce ? 0 : 0.7,
      onComplete: () => {
        root.classList.remove("is-open");
        frame.dataset.placed = "";
        ytCommand("pauseVideo");
        clip.pause();
        cta.focus({ preventScroll: true });
      },
    });
  }

  // ---- wiring -------------------------------------------------------
  const scheduleHide = () => {
    window.clearTimeout(leaveTimer);
    leaveTimer = window.setTimeout(hidePreview, 120);
  };

  for (const cta of ctas) {
    if (canHover) {
      cta.addEventListener("mouseenter", () => showPreview(cta));
      cta.addEventListener("mouseleave", scheduleHide);
    }
    cta.addEventListener("click", (e) => {
      e.preventDefault();
      open(cta);
    });
  }
  // the preview covers the button: it keeps the hover alive and is the
  // click target while it is up
  frame.addEventListener("mouseenter", () => window.clearTimeout(leaveTimer));
  frame.addEventListener("mouseleave", () => {
    if (state === "preview") scheduleHide();
  });
  frame.addEventListener("click", () => {
    if (state === "preview" && owner) open(owner);
  });
  backdrop.addEventListener("click", close);
  closeBtn?.addEventListener("click", close);
  document.addEventListener("keydown", (e) => {
    if (e.key === "Escape") close();
  });
  window.addEventListener("resize", () => {
    if (state === "open") gsap.set(frame, place(openRect()));
    else if (state === "preview") gsap.set(frame, place(previewRect()));
  });
}
