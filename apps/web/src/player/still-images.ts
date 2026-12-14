/**
 * Pictures that never change once drawn: cached titles, colour fills and
 * fitted stills. The compositor uploads one of these to a layer only when
 * that layer last showed something else, instead of on every frame.
 * Decoded video canvases are reused by the decoder for new frames, so they
 * are never marked.
 */
const still = new WeakSet<object>();

export function markStill<T extends object>(image: T): T {
  still.add(image);
  return image;
}

export function isStill(image: object): boolean {
  return still.has(image);
}
