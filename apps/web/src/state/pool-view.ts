import { create } from "zustand";
import type { MediaView } from "@framewright/engine-wasm";

/**
 * How the media pool lists files: in what order, and as a list or as a
 * grid of big pictures. Kept on this device (it is about the screen, not
 * the project).
 */

export type PoolSort = "added" | "name" | "duration" | "kind" | "rating";

export const POOL_SORTS: readonly { id: PoolSort; label: string }[] = [
  { id: "added", label: "Order added" },
  { id: "name", label: "Name" },
  { id: "duration", label: "Longest first" },
  { id: "kind", label: "Kind" },
  { id: "rating", label: "Best rated first" },
];

const KEY = "fw.poolView";

interface PoolView {
  sort: PoolSort;
  grid: boolean;
  set: (v: Partial<Pick<PoolView, "sort" | "grid">>) => void;
}

function load(): Pick<PoolView, "sort" | "grid"> {
  try {
    const v = JSON.parse(localStorage.getItem(KEY) ?? "{}") as Partial<PoolView>;
    return { sort: POOL_SORTS.some((s) => s.id === v.sort) ? v.sort! : "added", grid: v.grid !== false };
  } catch {
    return { sort: "added", grid: true };
  }
}

export const usePoolView = create<PoolView>((set, get) => ({
  ...load(),
  set: (v) => {
    set(v);
    try {
      localStorage.setItem(KEY, JSON.stringify({ sort: get().sort, grid: get().grid }));
    } catch {
      // Private mode: the choice lasts this session.
    }
  },
}));

const names = new Intl.Collator(undefined, { numeric: true, sensitivity: "base" });

/** 0 video, 1 photo, 2 sound, 3 compound clips and timelines. */
function kindRank(m: MediaView): number {
  if (m.fingerprint.startsWith("seq:")) return 3;
  if (m.still) return 1;
  return m.hasVideo ? 0 : 2;
}

/** The pool's media in `sort` order; ties keep the order they were added. */
export function sortMedia(list: readonly MediaView[], sort: PoolSort): MediaView[] {
  const indexed = list.map((m, i) => ({ m, i }));
  const by: Record<PoolSort, (a: MediaView, b: MediaView) => number> = {
    added: () => 0,
    name: (a, b) => names.compare(a.name, b.name),
    duration: (a, b) => b.duration - a.duration,
    kind: (a, b) => kindRank(a) - kindRank(b) || names.compare(a.name, b.name),
    rating: (a, b) => (b.rating ?? 0) - (a.rating ?? 0),
  };
  return indexed.sort((x, y) => by[sort](x.m, y.m) || x.i - y.i).map((x) => x.m);
}
