// Heavy images far down the page (Reunions' cars and people, the gallery)
// carry data-defer-src instead of src: they are requested only once the
// intro is done AND the page has loaded, so they never compete with the
// hero video nor hold back `load` (the scroll scripts — section-slider,
// Hero, Quotes — start on it). The ones marked data-defer-first (the car
// textures) go alone first, so a visit that reaches Reunions early gets
// its car without waiting for the whole gallery.
//
// The intro calls this as it opens; on pages without an intro the
// components that carry deferred images call it themselves.

const FIRST_WAVE_CAP_MS = 4000; // never hold the rest back for longer

let started = false;

function assign(imgs: HTMLImageElement[]) {
  imgs.forEach((img) => {
    img.src = img.dataset.deferSrc ?? "";
    img.removeAttribute("data-defer-src");
  });
}

function settled(img: HTMLImageElement): Promise<void> {
  if (img.complete) return Promise.resolve();
  return new Promise((resolve) => {
    img.addEventListener("load", () => resolve(), { once: true });
    img.addEventListener("error", () => resolve(), { once: true });
  });
}

export function loadDeferredMedia() {
  if (started) return;
  started = true;
  const run = () => {
    const first = Array.from(
      document.querySelectorAll<HTMLImageElement>("img[data-defer-src][data-defer-first]"),
    );
    assign(first);
    const rest = () =>
      assign(Array.from(document.querySelectorAll<HTMLImageElement>("img[data-defer-src]")));
    Promise.race([
      Promise.all(first.map(settled)),
      new Promise((r) => setTimeout(r, FIRST_WAVE_CAP_MS)),
    ]).then(rest);
  };
  if (document.readyState === "complete") run();
  else window.addEventListener("load", run, { once: true });
}

// For components: start now unless an intro is on the page (it will).
export function loadDeferredMediaUnlessIntro() {
  if (!document.querySelector("[data-intro]")) loadDeferredMedia();
}
