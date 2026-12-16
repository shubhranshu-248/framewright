import { MUSIC_STYLES, renderMusic } from "./music";

/** Makes music off the page's thread, so a long track does not freeze the editor. */
self.onmessage = (e: MessageEvent<{ style: string; secs: number; rate: number; variation: number }>) => {
  const { style, secs, rate, variation } = e.data;
  const s = MUSIC_STYLES.find((x) => x.id === style);
  if (!s) {
    self.postMessage({ error: `no music style ${style}` });
    return;
  }
  const [l, r] = renderMusic(s, secs, rate, variation);
  (self as unknown as Worker).postMessage({ l, r }, [l.buffer, r.buffer]);
};
