import { flicksToSeconds, secondsToFlicks, type FavouriteView, type ProjectView } from "@framewright/engine-wasm";
import { useProject } from "./project";
import { useSource } from "./source";

/** The favourites of one media file, in time order. */
export function favouritesOf(view: ProjectView | null, media: string | null): FavouriteView[] {
  if (!view || !media) return [];
  return (view.favourites ?? []).filter((f) => f.media === media);
}

/** How many favourites each media file has. */
export function favouriteCounts(view: ProjectView | null): Map<string, number> {
  const out = new Map<string, number>();
  for (const f of view?.favourites ?? []) out.set(f.media, (out.get(f.media) ?? 0) + 1);
  return out;
}

/** Keep the source viewer's marked part as a favourite. */
export function saveFavourite(media: string, from: number, to: number): string | null {
  const session = useProject.getState().session;
  if (!session) return null;
  try {
    const id = session.addFavourite(media, secondsToFlicks(from), secondsToFlicks(to));
    useProject.setState({ notice: `Saved a favourite (${(to - from).toFixed(1)} s). Click it later to mark it again.` });
    return id;
  } catch (e) {
    useProject.setState({ notice: `Could not save the favourite: ${e instanceof Error ? e.message : String(e)}` });
    return null;
  }
}

/** Mark a favourite's part in the source viewer and jump to its start. */
export function markFavourite(f: FavouriteView): void {
  const from = flicksToSeconds(f.from);
  useSource.getState().match(f.media, from, from, flicksToSeconds(f.to));
}
