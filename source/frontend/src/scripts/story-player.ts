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
// its film's YouTube id in data-video. The YouTube embed is created on
// the first hover and kept, so later hovers are instant. Touch devices
// (no hover) skip moment 2: a tap grows the player straight from the
// button.
// ============================================

import gsap from "gsap";

const PREVIEW_W = 360;
const RADIUS = 10;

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
  const poster = root.querySelector<HTMLImageElement>("[data-story-poster]")!;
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

  function ensureVideo(id: string) {
    if (currentId === id && iframe) return;
    currentId = id;
    poster.src = `https://i.ytimg.com/vi/${id}/hqdefault.jpg`;
    iframe?.remove();
    iframe = document.createElement("iframe");
    iframe.src = ytSrc(id);
    iframe.title = "Video";
    iframe.allow = "autoplay; encrypted-media; picture-in-picture; fullscreen";
    iframe.setAttribute("allowfullscreen", "");
    iframe.className = "story-player__iframe";
    iframe.style.opacity = "0";
    iframe.addEventListener("load", () => {
      // the poster stays up while YouTube shows its start-up title card
      gsap.to(iframe, { opacity: 1, duration: 0.6, delay: 2.2 });
    });
    media.appendChild(iframe);
  }

  // ---- geometry -----------------------------------------------------
  const btnRect = () => owner!.getBoundingClientRect();
  function previewRect() {
    const b = btnRect();
    const w = Math.max(PREVIEW_W, b.width);
    const h = (w * 9) / 16;
    // grows upward from the button, aligned to its left edge, kept on screen
    const left = Math.min(Math.max(16, b.left), innerWidth - w - 16);
    const top = Math.max(16, b.bottom - h);
    return { left, top, width: w, height: h };
  }
  function openRect() {
    const maxW = innerWidth * 0.86;
    const maxH = innerHeight * 0.8;
    const w = Math.min(maxW, (maxH * 16) / 9);
    const h = (w * 9) / 16;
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
    ensureVideo(id);
    state = "preview";
    root.classList.add("is-preview");
    root.classList.remove("is-open");
    const b = btnRect();
    gsap.killTweensOf([frame, root, backdrop, owner]);
    gsap.set(root, { autoAlpha: 1 });
    gsap.set(backdrop, { autoAlpha: 0 });
    if (frame.dataset.placed !== "1") {
      gsap.set(frame, { ...place(b), borderRadius: 8 });
      frame.dataset.placed = "1";
    }
    gsap.to(frame, {
      ...place(previewRect()),
      borderRadius: RADIUS,
      duration: reduce ? 0 : 0.7,
      ease: "expo.out",
    });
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
      ensureVideo(id);
      gsap.set(root, { autoAlpha: 1 });
      gsap.set(frame, { ...place(btnRect()), borderRadius: 8 });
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
    gsap.to(frame, {
      ...place(openRect()),
      borderRadius: 4,
      duration: reduce ? 0 : 1.05,
      ease: "expo.inOut",
    });
    // same film, now with sound, from the start
    ytCommand("seekTo", [0, true]);
    ytCommand("unMute");
    ytCommand("setVolume", [100]);
    ytCommand("playVideo");
    window.setTimeout(() => closeBtn?.focus({ preventScroll: true }), 400);
  }

  function close() {
    if (state !== "open" || !owner) return;
    const cta = owner;
    state = "idle";
    ytCommand("mute");
    root.setAttribute("aria-hidden", "true");
    document.body.classList.remove("is-dialog-open");
    (window as any).lenis?.start?.();
    gsap.to(backdrop, { autoAlpha: 0, duration: 0.5, ease: "power2.inOut" });
    gsap.to(frame, {
      ...place(cta.getBoundingClientRect()),
      borderRadius: 8,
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
