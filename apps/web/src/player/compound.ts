import type { ClipView, MediaView, ProjectView, SequenceView, TrackView } from "@framewright/engine-wasm";

/** Fingerprint prefix of the media entry a compound clip plays. */
export const SEQUENCE_PREFIX = "seq:";

/** Whether a media entry is a compound clip's sequence, not a file. */
export function isSequenceMedia(m: Pick<MediaView, "fingerprint"> | undefined): boolean {
  return !!m && m.fingerprint.startsWith(SEQUENCE_PREFIX);
}

/** The sequence a compound clip plays, if `clip` is one. */
export function sequenceOfClip(view: ProjectView, clip: Pick<ClipView, "media">): SequenceView | undefined {
  return view.sequences?.find((s) => s.media === clip.media);
}

/** Deepest nesting played (a sequence cannot contain itself, but guard anyway). */
const MAX_DEPTH = 8;

const flat = new WeakMap<ProjectView, ProjectView>();

/**
 * The view the player and export draw: every compound clip is replaced by
 * its sequence's tracks, laid in just above the compound clip's track and
 * cut to the part the clip shows. Clips keep their own ids (a second copy
 * of the same compound gets "~<compound id>" added), so caches keyed by
 * clip still hit. The compound clip's opacity and volume carry onto the
 * clips inside; a hidden, muted or silent compound hides or mutes them.
 * Cached per view object.
 */
export function flattenView(view: ProjectView): ProjectView {
  if (!view.sequences?.length && !view.tracks.some((t) => t.clips.some((c) => c.disabled))) return view;
  const hit = flat.get(view);
  if (hit) return hit;
  const bySeqMedia = new Map((view.sequences ?? []).map((s) => [s.media, s]));
  const seen = new Set<string>();
  const expand = (list: readonly TrackView[], depth: number, inherit: Inherit | null): TrackView[] => {
    const out: TrackView[] = [];
    for (const t of list) {
      const own: TrackView = inherit ? deriveTrack(t, inherit) : t;
      const kept: ClipView[] = [];
      const nested: TrackView[] = [];
      for (const c0 of t.clips) {
        const c = inherit ? deriveClip(c0, inherit, seen) : c0;
        // A switched-off clip (or compound clip) is neither seen nor heard.
        if (!c || c.disabled) continue;
        const seq = bySeqMedia.get(c.media);
        if (!seq) kept.push(c);
        // Nested tracks land just above the compound clip's track.
        else if (depth < MAX_DEPTH) nested.push(...expand(seq.tracks, depth + 1, inheritFrom(own, c)));
      }
      out.push(!inherit && kept.length === t.clips.length ? t : { ...own, clips: kept }, ...nested);
    }
    return out;
  };
  const tracks = expand(view.tracks, 0, null);
  const out = { ...view, tracks };
  flat.set(view, out);
  return out;
}

/** What a compound clip passes on to the clips it plays. */
interface Inherit {
  /** Compound clip id, for keeping ids apart. */
  host: string;
  /** Timeline time of sequence time 0. */
  offset: number;
  /** The visible window on the timeline. */
  from: number;
  to: number;
  opacity: number;
  volumeMb: number;
  hidden: boolean;
  muted: boolean;
  solo: boolean;
}

function inheritFrom(track: TrackView, c: ClipView): Inherit {
  return {
    host: c.id,
    offset: c.start - c.sourceIn,
    from: c.start,
    to: c.start + c.duration,
    opacity: c.opacity / 1000,
    volumeMb: c.volumeMb + (track.volumeMb ?? 0),
    hidden: !!track.hidden,
    muted: !!track.muted || !!c.silent || !!c.muted || !!c.freeze,
    solo: !!track.solo,
  };
}

function deriveTrack(t: TrackView, h: Inherit): TrackView {
  return {
    ...t,
    id: `${t.id}~${h.host}`,
    hidden: !!t.hidden || h.hidden,
    muted: !!t.muted || h.muted,
    solo: !!t.solo || h.solo,
    volumeMb: (t.volumeMb ?? 0) + h.volumeMb,
  };
}

/** A nested clip moved onto the timeline and cut to the window, or null when it falls outside. */
function deriveClip(c: ClipView, h: Inherit, seen: Set<string>): ClipView | null {
  const start = c.start + h.offset;
  const end = start + c.duration;
  const from = Math.max(start, h.from);
  const to = Math.min(end, h.to);
  if (to <= from) return null;
  const head = from - start;
  const tail = end - to;
  const speed = (c.speed ?? 1000) / 1000;
  const id = seen.has(c.id) ? `${c.id}~${h.host}` : c.id;
  seen.add(id);
  return {
    ...c,
    id,
    start: from,
    duration: to - from,
    // A freeze shows one frame wherever it is cut.
    sourceIn: c.freeze ? c.sourceIn : c.sourceIn + Math.round(head * speed),
    fadeIn: Math.max(0, c.fadeIn - head),
    fadeOut: Math.max(0, c.fadeOut - tail),
    dissolve: head > 0 ? 0 : c.dissolve,
    opacity: Math.round(c.opacity * h.opacity),
  };
}
