import type { MediaView, ProjectView } from "@framewright/engine-wasm";

// One lookup table per media list. A view's media list is rebuilt only when
// the project changes, so playback and drawing reuse the same table frame
// after frame instead of scanning the list for every layer.
const tables = new WeakMap<readonly MediaView[], Map<string, MediaView>>();

/** The media with this id in the view, or undefined. */
export function mediaOf(view: Pick<ProjectView, "media">, id: string): MediaView | undefined {
  let table = tables.get(view.media);
  if (!table) {
    table = new Map(view.media.map((m) => [m.id, m]));
    tables.set(view.media, table);
  }
  return table.get(id);
}
