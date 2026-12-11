/**
 * LUT values for the compositor, read from the project on first use and kept
 * by id (a stored LUT never changes; a new import gets a new id).
 */
export interface LutData {
  size: number;
  data: Uint16Array;
}

let loader: ((id: string) => LutData | null) | null = null;
const cache = new Map<string, LutData | null>();

/** Where LUT values come from (the open project); clears what was cached. */
export function setLutLoader(load: ((id: string) => LutData | null) | null): void {
  loader = load;
  cache.clear();
}

export function lutFor(id: string): LutData | null {
  if (!cache.has(id)) cache.set(id, loader?.(id) ?? null);
  return cache.get(id) ?? null;
}
