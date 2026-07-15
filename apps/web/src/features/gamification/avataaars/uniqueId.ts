// @ts-nocheck -- vendored avataaars SVG library (see avataaars/README-VENDOR.md)
/**
 * Tiny replacement for lodash's `uniqueId`, used only to generate collision-free
 * SVG mask/clip ids when several avatars render on the same page. Keeping this
 * local removes the lodash dependency (and its supply-chain surface) from the
 * vendored library.
 */
let counter = 0;

export function uniqueId(prefix = ''): string {
  counter += 1;
  return `${prefix}${counter}`;
}
