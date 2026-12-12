/**
 * Source of truth for the Gallery section (and the first gallery photo that
 * Reunions uses as the texture for its hand-off into the gallery).
 *
 * The photos used to come from Sanity at build time. They are served from
 * /public/images/gallery since 2026-12-12, when the Sanity project was
 * blocked and its CDN started answering 402.
 * Order = the order they had in Sanity (orderRank).
 */

import type { Locale } from "../i18n/utils";

export interface GalleryPhoto {
  /** Path under /public. */
  src: string;
  city: Record<Locale, string>;
}

const MEXICO = { es: "CIUDAD DE MÉXICO", en: "MEXICO CITY" };
const BOGOTA = { es: "BOGOTÁ", en: "BOGOTA" };
const LIMA = { es: "LIMA", en: "LIMA" };

const photo = (file: string, city: Record<Locale, string>): GalleryPhoto => ({
  src: `/images/gallery/${file}.webp`,
  city,
});

export const galleryPhotos: GalleryPhoto[] = [
  photo("mexico-01", MEXICO),
  photo("mexico-02", MEXICO),
  photo("mexico-03", MEXICO),
  photo("mexico-04", MEXICO),
  photo("mexico-05", MEXICO),
  photo("bogota-01", BOGOTA),
  photo("bogota-02", BOGOTA),
  photo("bogota-03", BOGOTA),
  photo("bogota-04", BOGOTA),
  photo("bogota-05", BOGOTA),
  photo("lima-01", LIMA),
  photo("lima-02", LIMA),
  photo("lima-03", LIMA),
  photo("lima-04", LIMA),
  photo("lima-05", LIMA),
  photo("lima-06", LIMA),
];

/** Caption shown under each photo, e.g. "OWNERS REUNION - LIMA". */
export const galleryCaption = (p: GalleryPhoto, locale: Locale) =>
  `OWNERS REUNION - ${p.city[locale] ?? p.city.es}`;
