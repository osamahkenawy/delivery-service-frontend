/**
 * The 3D icons of the number cards (Figma RMbNWDCmzpG8aAZkVjf0zA, page "Number cards", components "Icon 3D/*").
 * Generated with Figma AI as two sheets so the style matches, cut out with a transparent background, 160 px webp
 * (docs/number-cards-2026-11/icons). Only the URLs are bundled: a page downloads just the icons it shows.
 */
const files = import.meta.glob('./*.webp', { eager: true, query: '?url', import: 'default' });

export const NUMBER_ICONS = Object.fromEntries(
  Object.entries(files).map(([path, url]) => [path.slice(2, -'.webp'.length), url]),
);

/** URL of a number card icon by name (parcel, alarm-clock, van, rider, check, stopwatch, wallet, …), or null */
export const numberIcon = (name) => (name && NUMBER_ICONS[name]) || null;
