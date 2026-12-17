import type {
  ClipLabel,
  ClipAttribute,
  ChromaKey,
  ClipFrame,
  ClipMask,
  ClipCurves,
  ClipQualifier,
  LumaKey,
  MaskKey,
  ClipEffects,
  DissolveKind,
  LevelKey,
  BlendMode,
  SlowFrames,
  ClipView,
  Cutout,
  Flicks,
  Grade,
  ImportTimeline,
  Look,
  ProjectCore,
  ProjectFactory,
  ProjectSettings,
  ProjectView,
  SequenceView,
  TitleStyle,
  SubtitleCue,
  TrackSwitches,
  TrackView,
  TrackKind,
  KeyEase,
  Level,
  Transform,
  TransformKey,
  TrimEdge,
} from "./types";
import { DEFAULT_SETTINGS } from "./types";

export class EditError extends Error {
  override name = "EditError";
}

type Listener = () => void;

/**
 * One open project. Every edit goes through here so the UI and autosave hear
 * about it exactly once. The view is parsed once per change and the same
 * object is returned until the next change, so React's useSyncExternalStore
 * re-renders only when something really changed.
 *
 * Calls are synchronous today (the engine runs on the main thread in P2).
 * When the engine moves into its worker, this class keeps its surface and
 * forwards to the worker instead.
 */
export class ProjectSession {
  private cached: ProjectView | null = null;
  private rootCached: ProjectView | null = null;
  /** Sequences opened, outermost first (editing inside compound clips). */
  private focusPath: string[] = [];
  private readonly timelines = new Map<string, ProjectView>();
  private readonly listeners = new Set<Listener>();
  private closed = false;

  private constructor(private readonly core: ProjectCore) {}

  static create(factory: ProjectFactory, settings: Partial<ProjectSettings> = {}): ProjectSession {
    return new ProjectSession(factory.create({ ...DEFAULT_SETTINGS, ...settings }));
  }

  static open(factory: ProjectFactory, bytes: Uint8Array): ProjectSession {
    return new ProjectSession(factory.open(bytes));
  }

  /**
   * The project as the editor sees it: inside a compound clip (see
   * openSequence) `tracks` are that sequence's tracks.
   */
  view(): ProjectView {
    if (this.cached) return this.cached;
    const root = this.rootView();
    const seqs = root.sequences ?? [];
    // A sequence that went away (undo, break apart) closes itself.
    const path = this.focusPath.map((id) => seqs.find((s) => s.id === id));
    const gone = path.findIndex((s) => !s);
    if (gone >= 0) this.focusPath = this.focusPath.slice(0, gone);
    const open = path.slice(0, this.focusPath.length) as SequenceView[];
    const inner = open[open.length - 1];
    this.cached = inner
      ? {
          ...root,
          tracks: inner.tracks,
          focus: { id: inner.id, name: inner.name, media: inner.media, path: open.map((s) => ({ id: s.id, name: s.name })) },
        }
      : root;
    return this.cached;
  }

  /** The whole project's timeline, wherever the editor is (for export). */
  rootView(): ProjectView {
    this.rootCached ??= JSON.parse(this.core.viewJson()) as ProjectView;
    return this.rootCached;
  }

  /** Edit inside the sequence of a compound clip (nested from the one open now). */
  openSequence(seq: string): void {
    if (!(this.rootView().sequences ?? []).some((s) => s.id === seq)) throw new EditError(`no sequence ${seq}`);
    if (this.focusPath.includes(seq)) this.focusPath = this.focusPath.slice(0, this.focusPath.indexOf(seq) + 1);
    else this.focusPath = [...this.focusPath, seq];
    this.refocus();
  }

  /** Go back out to `depth` sequences deep (0 = the main timeline). */
  closeSequence(depth = this.focusPath.length - 1): void {
    const next = this.focusPath.slice(0, Math.max(0, depth));
    if (next.length === this.focusPath.length) return;
    this.focusPath = next;
    this.refocus();
  }

  /** Detach a video clip's sound and give it `media` (one undo step). Returns the sound clip. */
  detachAndReplaceMedia(clip: string, media: string, label: string): string {
    return this.edit(() => this.core.detachAndReplaceMedia(clip, media, label));
  }

  /** Fold clips into one compound clip named `name`. Returns its id. */
  makeCompound(clips: string[], name: string): string {
    return this.edit(() => this.core.makeCompound(JSON.stringify(clips), name));
  }

  /** Put a compound clip's clips back where it is. Returns the clips put back. */
  breakCompound(clip: string): string[] {
    return this.edit(() => JSON.parse(this.core.breakCompound(clip)) as string[]);
  }

  /** Add an empty timeline (V1, A1) and open it. Returns its sequence id. */
  newTimeline(name: string): string {
    const seq = this.edit(() => this.core.newSequence(name));
    this.openTimeline(seq);
    return seq;
  }

  /** Show a timeline in the editor: `null` is the main one. */
  openTimeline(seq: string | null): void {
    if (seq !== null && !(this.rootView().sequences ?? []).some((s) => s.id === seq)) throw new EditError(`no sequence ${seq}`);
    this.focusPath = seq === null ? [] : [seq];
    this.refocus();
  }

  /** Remove a timeline, its clips and every clip that plays it (one undo step). */
  deleteTimeline(seq: string): void {
    if (this.focusPath.includes(seq)) this.focusPath = this.focusPath.slice(0, this.focusPath.indexOf(seq));
    this.edit(() => this.core.deleteSequence(seq));
  }

  /**
   * A timeline as export sees it: that sequence's tracks as the top level
   * (`null` = the main timeline), wherever the editor is.
   */
  timelineView(seq: string | null): ProjectView {
    const root = this.rootView();
    if (seq === null) return root;
    const hit = this.timelines.get(seq);
    if (hit) return hit;
    const s = (root.sequences ?? []).find((x) => x.id === seq);
    if (!s) throw new EditError(`no sequence ${seq}`);
    // Cached until the next edit, so React can compare snapshots.
    const out = { ...root, tracks: s.tracks };
    this.timelines.set(seq, out);
    return out;
  }

  renameSequence(seq: string, name: string): void {
    this.edit(() => this.core.renameSequence(seq, name));
  }

  subscribe(listener: Listener): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  /** Steps that can be undone, oldest first. */
  history(): string[] {
    return this.core.history();
  }

  /** Steps that can be redone, in the order they would be redone. */
  future(): string[] {
    return this.core.redoHistory().reverse();
  }

  /**
   * Step back or forward to history position `n` (0 = before every edit,
   * history().length = now). Returns how many steps were taken.
   */
  goTo(n: number): number {
    let steps = 0;
    while (this.core.history().length > n && this.core.undo() !== undefined) steps++;
    while (this.core.history().length < n && this.core.redo() !== undefined) steps++;
    if (steps) this.changed();
    return steps;
  }

  toBytes(): Uint8Array {
    return this.core.toBytes();
  }

  /** Remove media no clip uses (refused otherwise). */
  removeMedia(media: string): void {
    this.edit(() => this.core.removeMedia(media));
  }

  /** Remove several media no clip uses, as one undo step; returns how many went. */
  removeMediaMany(media: readonly string[]): number {
    if (!media.length) return 0;
    return this.edit(() => this.core.removeMediaMany(JSON.stringify(media)));
  }

  /** Rename media in the project; the file keeps its name. */
  renameMedia(media: string, name: string): void {
    this.edit(() => this.core.renameMedia(media, name));
  }

  addMedia(m: { name: string; fingerprint: string; duration: Flicks; hasVideo: boolean; hasAudio: boolean }): string {
    return this.edit(() => this.core.addMedia(m.name, m.fingerprint, m.duration, m.hasVideo, m.hasAudio));
  }

  /** Add a still picture; `duration` is how long its clips are when first placed. */
  addStill(m: { name: string; fingerprint: string; duration: Flicks }): string {
    return this.edit(() => this.core.addStill(m.name, m.fingerprint, m.duration));
  }

  /** Add a track: to the main timeline, or inside the compound clip being edited. */
  addTrack(kind: TrackKind, name: string): string {
    const inside = this.focusPath[this.focusPath.length - 1];
    return this.edit(() => (inside ? this.core.addSequenceTrack(inside, kind, name) : this.core.addTrack(kind, name)));
  }

  /** Source viewer edit at `start`: insert pushes everything later on every unlocked track; overwrite replaces what is under it on `track` only. One undo step. */
  placeSource(track: string, media: string, start: Flicks, sourceIn: Flicks, duration: Flicks, overwrite: boolean): string {
    return this.edit(() => this.core.placeSource(track, media, start, sourceIn, duration, overwrite));
  }

  insertClip(track: string, media: string, start: Flicks, sourceIn: Flicks, duration: Flicks): string {
    return this.edit(() => this.core.insertClip(track, media, start, sourceIn, duration));
  }

  moveClip(clip: string, track: string, start: Flicks): void {
    this.edit(() => this.core.moveClip(clip, track, start));
  }

  trimClip(clip: string, edge: TrimEdge, delta: Flicks): void {
    this.edit(() => this.core.trimClip(clip, edge, delta));
  }

  /** Trim one edge and shift every later clip on the track by the change. */
  rippleTrim(clip: string, edge: TrimEdge, delta: Flicks): void {
    this.edit(() => this.core.rippleTrim(clip, edge, delta));
  }

  /** Move the cut at the end of `clip` and the start of the clip after it. */
  rollEdit(clip: string, delta: Flicks): void {
    this.edit(() => this.core.rollEdit(clip, delta));
  }

  /** Slip: keep the clip in place and show its media `delta` (timeline time) later. */
  slipClip(clip: string, delta: Flicks): void {
    this.edit(() => this.core.slipClip(clip, delta));
  }

  /** Slide: move the clip by `delta`; clips touching it trim to keep the track closed. */
  slideClip(clip: string, delta: Flicks): void {
    this.edit(() => this.core.slideClip(clip, delta));
  }

  deleteClip(clip: string): void {
    this.edit(() => this.core.deleteClip(clip));
  }

  rippleDelete(clip: string): void {
    this.edit(() => this.core.rippleDelete(clip));
  }

  /** Magnetic move: the clip's old place closes up and it is inserted at `at` (out of any clip it lands in); returns where it landed. */
  magneticMove(clip: string, track: string, at: Flicks): Flicks {
    return this.edit(() => this.core.magneticMove(clip, track, at));
  }

  /** Delete clips and close every gap they leave, in one undo step. */
  rippleDeleteClips(ids: readonly string[]): void {
    this.edit(() => this.core.rippleDeleteClips(JSON.stringify(ids)));
  }

  /** Remove `from..to` from every unlocked track: extract closes the gap, lift leaves it. Returns clips touched. */
  removeRange(from: Flicks, to: Flicks, closeGap: boolean): number {
    return this.edit(() => this.core.removeRange(from, to, closeGap));
  }

  /** Cut `clip` at timeline time `at`; returns the right part's id. */
  splitClip(clip: string, at: Flicks): string {
    return this.edit(() => this.core.splitClip(clip, at));
  }

  /** Cut several clips at one time, as one undo step; returns the new right parts' ids. */
  splitClips(clips: readonly string[], at: Flicks): string[] {
    return this.edit(() => this.core.splitClips(JSON.stringify(clips), at));
  }

  /** Clip gain in millibels (-6000..1200, i.e. -60 dB..+12 dB). */
  /** Stereo position of one or more clips, -100 (left) to 100 (right), in one undo step. */
  setClipPan(clips: string | readonly string[], pan: number): void {
    const ids = typeof clips === "string" ? [clips] : clips;
    this.edit(() => this.core.setClipPan(JSON.stringify(ids), Math.round(pan)));
  }

  /** Put the chosen groups of settings on clips back to how a clip comes, keyframes included; one undo step. */
  removeAttributes(clips: readonly string[], attributes: readonly ClipAttribute[]): void {
    if (!clips.length || !attributes.length) return;
    this.edit(() => this.core.removeAttributes(JSON.stringify(clips), JSON.stringify(attributes)));
  }

  /** Copy the chosen groups of settings from one clip onto others, keyframes included; one undo step. */
  pasteAttributes(from: string, to: readonly string[], attributes: readonly ClipAttribute[]): void {
    if (!to.length || !attributes.length) return;
    this.edit(() => this.core.pasteAttributes(from, JSON.stringify(to), JSON.stringify(attributes)));
  }

  /** Colour-label clips, or clear the label with "". One undo step. */
  /** Name clips (or clear with ""): shown on the timeline instead of the file name. One undo step. */
  setClipName(clips: string | readonly string[], name: string): void {
    const ids = typeof clips === "string" ? [clips] : [...clips];
    this.edit(() => this.core.setClipName(JSON.stringify(ids), name));
  }

  setClipLabel(clips: string | readonly string[], label: ClipLabel | ""): void {
    const ids = typeof clips === "string" ? [clips] : clips;
    this.edit(() => this.core.setClipLabel(JSON.stringify(ids), label));
  }

  /** Many transitions (length in flicks, look) in one undo step. */
  setTransitions(items: readonly { clip: string; length: Flicks; kind: DissolveKind }[]): void {
    if (!items.length) return;
    this.edit(() => this.core.setTransitions(JSON.stringify(items.map((i) => [i.clip, Math.round(i.length), i.kind]))));
  }

  /** Fade in and out on several clips in one undo step. */
  setManyFades(items: readonly { clip: string; fadeIn: Flicks; fadeOut: Flicks }[]): void {
    if (!items.length) return;
    this.edit(() => this.core.setManyFades(JSON.stringify(items.map((i) => [i.clip, Math.round(i.fadeIn), Math.round(i.fadeOut)]))));
  }

  /** Several clips' volumes (millibels) in one undo step. */
  setClipVolumes(items: readonly { clip: string; mb: number }[], label: string): void {
    if (!items.length) return;
    this.edit(() => this.core.setClipVolumes(JSON.stringify(items.map((i) => [i.clip, Math.round(i.mb)])), label));
  }

  /** A track's stereo position, -100 (left) to 100 (right). */
  setTrackPan(track: string, pan: number): void {
    this.edit(() => this.core.setTrackPan(track, Math.round(pan)));
  }

  setClipVolume(clip: string, millibels: number): void {
    this.edit(() => this.core.setClipVolume(clip, Math.round(millibels)));
  }

  setClipFades(clip: string, fadeIn: Flicks, fadeOut: Flicks): void {
    this.edit(() => this.core.setClipFades(clip, fadeIn, fadeOut));
  }

  /** Mute, solo, hide and lock switches; unspecified ones keep their value. */
  setTrackFlags(track: string, flags: { muted?: boolean; solo?: boolean; hidden?: boolean; locked?: boolean }): void {
    const t = this.view().tracks.find((x) => x.id === track);
    if (!t) throw new EditError(`no track with id ${track}`);
    const next = { muted: !!t.muted, solo: !!t.solo, hidden: !!t.hidden, locked: !!t.locked, ...flags };
    this.edit(() => this.core.setTrackFlags(track, next.muted, next.solo, next.hidden, next.locked));
  }

  /** Replace the beats (timeline flicks); an empty list clears them. One undo step. */
  setBeats(beats: readonly Flicks[]): void {
    this.edit(() => this.core.setBeats(Float64Array.from(beats)));
  }

  /** Add a marker; returns its id. */
  addMarker(at: Flicks, name: string): string {
    return this.edit(() => this.core.addMarker(at, name));
  }

  setMarker(id: string, at: Flicks, name: string): void {
    this.edit(() => this.core.setMarker(id, at, name));
  }

  /** A marker's colour ("" for the default), note and done tick (one undo step). */
  setMarkerNote(id: string, colour: string, note: string, done: boolean): void {
    this.edit(() => this.core.setMarkerNote(id, colour, note, done));
  }

  /** A marker covering from..to; returns its id. */
  addRangeMarker(from: Flicks, to: Flicks, name: string): string {
    return this.edit(() => this.core.addRangeMarker(from, to, name));
  }

  /** Many markers as one undo step (a pasted chapter list); returns their ids. */
  addMarkers(list: readonly { at: Flicks; name: string; length?: Flicks }[]): string[] {
    return this.edit(() => this.core.addMarkers(JSON.stringify(list)));
  }

  /** How long a marker runs; 0 makes it a point marker. */
  setMarkerLength(id: string, length: Flicks): void {
    this.edit(() => this.core.setMarkerLength(id, length));
  }

  deleteMarker(id: string): void {
    this.edit(() => this.core.deleteMarker(id));
  }

  /** Track fader in millibels (-6000..1200). */
  /** Track EQ in millibels per band (low shelf, mid, high shelf), the voice compressor and clean-up. */
  /** A track's EQ (millibels per band) and processing switches; switches left out are off. */
  setTrackFx(track: string, eq: [number, number, number], compressor: boolean, clean = false, more: TrackSwitches = {}): void {
    const bits = (compressor ? 1 : 0) | (clean ? 2 : 0) | (more.deEss ? 4 : 0) | (more.reverb ? 8 : 0) | (more.limiter ? 16 : 0);
    this.edit(() => this.core.setTrackFx(track, eq[0], eq[1], eq[2], bits));
  }

  /** Clips' own EQ and processing, in one undo step; all flat and off clears it. */
  setClipSoundFx(clips: string | readonly string[], eq: [number, number, number], sw: TrackSwitches & { compressor?: boolean; clean?: boolean } = {}): void {
    const ids = typeof clips === "string" ? [clips] : clips;
    const bits = (sw.compressor ? 1 : 0) | (sw.clean ? 2 : 0) | (sw.deEss ? 4 : 0) | (sw.reverb ? 8 : 0) | (sw.limiter ? 16 : 0);
    this.edit(() => this.core.setClipSoundFx(JSON.stringify(ids), eq[0], eq[1], eq[2], bits));
  }

  /** Add a mix bus; returns its id. */
  addMixBus(name: string): string {
    return this.edit(() => this.core.addMixBus(name));
  }

  /** Rename a mix bus, set its fader (millibels) or mute it. */
  setMixBus(bus: string, name: string, millibels: number, muted: boolean): void {
    this.edit(() => this.core.setMixBus(bus, name, millibels, muted));
  }

  /** A mix bus's EQ and processing switches, as setTrackFx. */
  setMixBusFx(bus: string, eq: [number, number, number], compressor: boolean, clean = false, more: TrackSwitches = {}): void {
    const bits = (compressor ? 1 : 0) | (clean ? 2 : 0) | (more.deEss ? 4 : 0) | (more.reverb ? 8 : 0) | (more.limiter ? 16 : 0);
    this.edit(() => this.core.setMixBusFx(bus, eq[0], eq[1], eq[2], bits));
  }

  /** Delete a mix bus; its tracks go back to the master in the same step. */
  deleteMixBus(bus: string): void {
    this.edit(() => this.core.deleteMixBus(bus));
  }

  /** Route a track to a bus ("" = master) and send it to another ("" = none) at `sendMb` millibels. */
  routeTrack(track: string, out: string, send = "", sendMb = 0): void {
    this.edit(() => this.core.routeTrack(track, out, send, sendMb));
  }

  setTrackVolume(track: string, millibels: number): void {
    this.edit(() => this.core.setTrackVolume(track, millibels));
  }

  /** Rename the project and change its frame size and rate (sample rate stays). */
  setSettings(s: Pick<ProjectSettings, "name" | "fpsNum" | "fpsDen" | "width" | "height">): void {
    this.edit(() => this.core.setSettings(s.name, s.fpsNum, s.fpsDen, s.width, s.height));
  }

  /** Speed in thousandths (1000 = normal). The clip's length changes and later clips move. */
  /** Lay clips out on screen together from `start`: the first stays on its track, the rest go on new video tracks. One undo step; returns the new tracks. */
  arrangeClips(list: readonly (readonly [string, Transform])[], start: Flicks, label: string): string[] {
    return this.edit(() => this.core.arrangeClips(JSON.stringify(list), start, label));
  }

  /** Copy part of a video clip onto a new top track, silent, with its background removed; one undo step. Returns the new track and clip. */
  cutoutCopyAbove(clip: string, from: Flicks, to: Flicks, cutout: "people" | "subject", label: string): { track: string; clip: string } {
    const [track, copy] = this.edit(() => this.core.cutoutCopyAbove(clip, from, to, cutout, label));
    return { track: track!, clip: copy! };
  }

  /** Speed a clip so it lasts `length` from its start, nothing else moving; one undo step. Returns the new speed (thousandths). */
  fitToFill(clip: string, length: Flicks): number {
    return this.edit(() => this.core.fitToFill(clip, length));
  }

  /** Blur part of a video clip: a silent copy on a new top track, cut to `mask` and blurred (1..1000); one undo step. Returns the new track and clip. */
  blurCopyAbove(clip: string, from: Flicks, to: Flicks, mask: Omit<ClipMask, "invert">, blur: number, label: string): { track: string; clip: string } {
    const [track, copy] = this.edit(() =>
      this.core.blurCopyAbove(clip, from, to, mask.shape === "ellipse", mask.x, mask.y, mask.width, mask.height, mask.feather, Math.round(blur), label),
    );
    return { track: track!, clip: copy! };
  }

  /** Spotlight part of a video clip: a darkened silent copy (`dim` thousandths of a stop, 1..4000) on a new top track with `mask` cut out of it; one undo step. Returns the new track and clip. */
  spotlightCopyAbove(clip: string, from: Flicks, to: Flicks, mask: Omit<ClipMask, "invert">, dim: number, label: string): { track: string; clip: string } {
    const [track, copy] = this.edit(() =>
      this.core.spotlightCopyAbove(clip, from, to, mask.shape === "ellipse", mask.x, mask.y, mask.width, mask.height, mask.feather, Math.round(dim), label),
    );
    return { track: track!, clip: copy! };
  }

  /** Rounded corners, border and drop shadow for video clips; a plain frame takes it off. One undo step; returns how many clips changed. */
  setClipFrames(clips: readonly string[], frame: ClipFrame, label: string): number {
    return this.edit(() => this.core.setClipFrames(JSON.stringify(clips), Math.round(frame.radius), Math.round(frame.border), frame.borderColor, Math.round(frame.shadow), label));
  }

  /** Fill the frame around video clips with a blurred copy of their picture, or not. One undo step; returns how many clips changed. */
  /** Mirror clips: `flip` 1 left to right, 2 upside down, 3 both, 0 as shot; returns how many changed. */
  /** Switch clips off (kept, but not seen, heard or exported) or back on; returns how many changed. */
  setClipsDisabled(clips: readonly string[], disabled: boolean): number {
    return this.edit(() => this.core.setClipsDisabled(JSON.stringify(clips), disabled));
  }

  /** Link two or more clips so they are selected and moved together; returns the link id. */
  linkClips(clips: readonly string[]): string {
    return this.edit(() => this.core.linkClips(JSON.stringify(clips)));
  }

  /** Unlink clips and everything linked to them; returns how many changed. */
  unlinkClips(clips: readonly string[]): number {
    return this.edit(() => this.core.unlinkClips(JSON.stringify(clips)));
  }

  /** Mute or unmute clips' sound in one undo step; returns how many changed. */
  setClipsMuted(clips: readonly string[], muted: boolean): number {
    return this.edit(() => this.core.setClipsMuted(JSON.stringify(clips), muted));
  }

  setClipsFlip(clips: readonly string[], flip: number): number {
    return this.edit(() => this.core.setClipsFlip(JSON.stringify(clips), flip));
  }

  /** Step clips to `fps` pictures a second (6, 8, 12 or 15), or smooth with 0; returns how many changed. */
  setClipsStopMotion(clips: readonly string[], fps: number): number {
    return this.edit(() => this.core.setClipsStopMotion(JSON.stringify(clips), fps));
  }

  setClipsBlurFill(clips: readonly string[], on: boolean, label: string): number {
    return this.edit(() => this.core.setClipsBlurFill(JSON.stringify(clips), on, label));
  }

  /** Make a title move with a video clip's tracked mask, or stop with "". One undo step. */
  setClipFollow(clip: string, target: string): void {
    this.edit(() => this.core.setClipFollow(clip, target));
  }

  /** Store a 3D LUT (values 0..65535, red fastest); returns its id. */
  addLut(name: string, size: number, data: Uint16Array): string {
    return this.edit(() => this.core.addLut(name, size, data));
  }

  /** A stored LUT's values (size from the view), or null. */
  lutData(id: string): Uint16Array | null {
    return this.core.lutData(id) ?? null;
  }

  removeLut(id: string): void {
    this.edit(() => this.core.removeLut(id));
  }

  /** Apply a LUT after the clip's grade (null takes it off); `mix` in thousandths. */
  setClipLut(clip: string, lut: string | null, mix = 1000): void {
    this.edit(() => this.core.setClipLut(clip, lut ?? undefined, mix));
  }

  /** Hold the frame at timeline time `at` for `hold`; later clips on the track move. Returns the still's id. */
  /** Move a video clip's sound to an audio clip (a new audio track if none has room); returns its id. */
  detachAudio(clip: string): string {
    return this.edit(() => this.core.detachAudio(clip));
  }

  /**
   * J or L cut at the cut between `left` and the clip right after it: both
   * clips' sound is detached and the sound cut moves `offset` flicks
   * (positive: L cut, the left sound runs on; negative: J cut, the right
   * sound starts early). Returns the left and right sound clips' ids.
   */
  splitEdit(left: string, right: string, offset: Flicks): [string, string] {
    return this.edit(() => this.core.splitEdit(left, right, offset) as [string, string]);
  }

  freezeFrame(clip: string, at: Flicks, hold: Flicks): string {
    return this.edit(() => this.core.freezeFrame(clip, at, hold));
  }

  /** Keep the pitch (time-stretch) or let it follow the speed like tape. */
  /** Set a clip's blur, sharpen, vignette, glow, grain, denoise and skin smoothing. */
  setClipEffects(clip: string, fx: ClipEffects): void {
    this.edit(() => this.core.setClipEffects(clip, effectAmounts(fx)));
  }

  /** A ready-made look: grade, curves and effects together, as one undo step named `label`. */
  applyLook(clip: string, look: { grade: Grade; curves: ClipCurves; effects: ClipEffects }, label: string): void {
    const fx = look.effects;
    this.edit(() =>
      this.core.applyLook(clip, JSON.stringify(look.grade), JSON.stringify(look.curves), effectAmounts(fx), label),
    );
  }

  /** A piece of media's star rating (0..5), tags and note; one undo step. */
  setMediaMeta(media: string, meta: { rating: number; tags: string[]; note: string }): void {
    this.edit(() => this.core.setMediaMeta(media, Math.round(meta.rating), JSON.stringify(meta.tags), meta.note));
  }

  /** Save a media pool search as a smart bin; returns its id. */
  /** Swap the media every clip of `old` uses for `media` (one undo step); returns how many clips changed. */
  replaceMedia(old: string, media: string): number {
    return this.edit(() => this.core.replaceMedia(old, media));
  }

  /** Swap the media of `clips` for `media`, as one undo step named `label`; returns how many changed. */
  replaceClipMedia(clips: string[], media: string, label = "Replace clip"): number {
    return this.edit(() => this.core.replaceClipMedia(JSON.stringify(clips), media, label));
  }

  /** Keep `from..to` (flicks inside the file) of a media file as a favourite. One undo step. */
  addFavourite(media: string, from: Flicks, to: Flicks, name = ""): string {
    return this.edit(() => this.core.addFavourite(media, from, to, name));
  }

  renameFavourite(id: string, name: string): void {
    this.edit(() => this.core.renameFavourite(id, name));
  }

  deleteFavourite(id: string): void {
    this.edit(() => this.core.deleteFavourite(id));
  }

  addBin(name: string, query: string): string {
    return this.edit(() => this.core.addBin(name, query));
  }

  setBin(bin: string, name: string, query: string): void {
    this.edit(() => this.core.setBin(bin, name, query));
  }

  deleteBin(bin: string): void {
    this.edit(() => this.core.deleteBin(bin));
  }

  /** Another editor's timeline as new tracks with their clips and markers, in one undo step. Returns the new tracks' ids. */
  importTimeline(t: ImportTimeline): string[] {
    return this.edit(() => this.core.importTimeline(JSON.stringify(t)));
  }

  /** A still's whole look onto every clip in `clips`, as one undo step named `label`. */
  applyLookTo(clips: string[], look: Look, label: string): void {
    this.edit(() => this.core.applyLookTo(JSON.stringify(clips), JSON.stringify(look), label));
  }

  /** Set a clip's tone curves (STRAIGHT_CURVES straightens them). */
  setClipCurves(clip: string, curves: ClipCurves): void {
    this.edit(() => this.core.setClipCurves(clip, JSON.stringify(curves)));
  }

  /** Set or (null) remove a clip's HSL qualifier and its correction. */
  setClipQualifier(clip: string, q: ClipQualifier | null): void {
    this.edit(() => this.core.setClipQualifier(clip, JSON.stringify(q)));
  }

  /** Set or (null) remove a clip's shape mask. */
  setClipMask(clip: string, m: ClipMask | null): void {
    this.edit(() =>
      m
        ? this.core.setClipMask(clip, true, m.shape === "ellipse", m.x, m.y, m.width, m.height, m.feather, m.invert)
        : this.core.setClipMask(clip, false, false, 0, 0, 1, 1, 0, false),
    );
  }

  setClipKey(clip: string, key: ChromaKey | null): void {
    this.edit(() => (key ? this.core.setClipKey(clip, key.color, key.tolerance, key.softness, key.spill) : this.core.setClipKey(clip, -1, 0, 0, 0)));
  }

  /** Set a clip's luma key; null takes it off. */
  setClipLumaKey(clip: string, key: LumaKey | null): void {
    this.edit(() => this.core.setClipLumaKey(clip, !!key, key?.low ?? 0, key?.high ?? 0, key?.softness ?? 0));
  }

  setClipKeepPitch(clip: string, keep: boolean): void {
    this.edit(() => this.core.setClipKeepPitch(clip, keep));
  }

  /** Remove the clip's background, keeping people or the main subject; null shows the whole picture. */
  setClipCutout(clip: string, kind: Cutout | null): void {
    this.edit(() => this.core.setClipCutout(clip, kind ?? ""));
  }

  /** Keep only the object picked at (x, y), 0..1 of the frame, at media time `at` (flicks). */
  setClipCutoutObject(clip: string, x: number, y: number, at: number): void {
    const milli = (v: number) => Math.round(Math.min(1, Math.max(0, v)) * 1000);
    this.edit(() => this.core.setClipCutoutObject(clip, milli(x), milli(y), Math.max(0, Math.round(at))));
  }

  /** Blur every face in the clip, 1..100, or 0 to show them. */
  setClipFaceBlur(clip: string, amount: number): void {
    this.edit(() => this.core.setClipFaceBlur(clip, Math.round(amount)));
  }

  /** How faces are hidden: "blur", "pixelate" or "bar". One undo step. */
  setClipFaceStyle(clip: string, style: "blur" | "pixelate" | "bar"): void {
    this.edit(() => this.core.setClipFaceStyle(clip, style));
  }

  /** Smoother slow motion: mix the two nearest frames. */
  setClipFrameBlend(clip: string, on: boolean): void {
    this.edit(() => this.core.setClipFrameBlend(clip, on));
  }

  /** How slow motion fills its in-between frames (one undo step). */
  setClipSlowFrames(clip: string, mode: SlowFrames): void {
    this.edit(() => this.core.setClipSlowFrames(clip, mode));
  }

  /** A voice effect on a clip's sound ("" = off). */
  setClipVoice(clip: string, voice: string): void {
    this.edit(() => this.core.setClipVoice(clip, voice));
  }

  /** Motion blur on a clip's movement: shutter in thousandths of a frame (0 = off). */
  setClipMotionBlur(clip: string, shutter: number): void {
    this.edit(() => this.core.setClipMotionBlur(clip, shutter));
  }

  /** On export, sharpen a clip smaller than the frame with the AI upscaler. */
  setClipUpscale(clip: string, on: boolean): void {
    this.edit(() => this.core.setClipUpscale(clip, on));
  }

  /** Follow a video clip with 1..4 copies playing backwards and forwards in turn; returns their ids. */
  boomerang(clip: string, bounces: number): string[] {
    return this.edit(() => this.core.boomerang(clip, bounces));
  }

  /** Join a clip with the next one on its track when the cut between them changed nothing (a through edit); one undo step. */
  joinClip(clip: string): string {
    return this.edit(() => this.core.joinClip(clip));
  }

  setClipReversed(clip: string, reversed: boolean): void {
    this.edit(() => this.core.setClipReversed(clip, reversed));
  }

  setClipSpeed(clip: string, speed: number): void {
    this.edit(() => this.core.setClipSpeed(clip, speed));
  }

  /** Move clips together, as one undo step. */
  moveClips(items: { clip: string; track: string; start: Flicks }[]): void {
    this.edit(() => this.core.moveClips(JSON.stringify(items.map((i) => [i.clip, i.track, i.start]))));
  }

  /** New starts and lengths for several clips together, as one undo step named `label`. */
  retimeClips(items: { clip: string; start: Flicks; duration: Flicks }[], label: string): void {
    this.edit(() => this.core.retimeClips(JSON.stringify(items.map((i) => [i.clip, i.start, i.duration])), label));
  }

  /** Remove clips together, as one undo step. */
  deleteClips(ids: string[]): void {
    this.edit(() => this.core.deleteClips(JSON.stringify(ids)));
  }

  renameTrack(track: string, name: string): void {
    this.edit(() => this.core.renameTrack(track, name));
  }

  /** Remove a track and its clips (one undo step). */
  deleteTrack(track: string): void {
    this.edit(() => this.core.deleteTrack(track));
  }

  /** Copy a track and every clip on it next to it, named "<name> copy" (one undo step). Returns the new track's id. */
  duplicateTrack(track: string): string {
    return this.edit(() => this.core.duplicateTrack(track));
  }

  /** Move a track to index `to` in the track order (bottom first). */
  moveTrack(track: string, to: number): void {
    this.edit(() => this.core.moveTrack(track, to));
  }

  /** How a clip's dissolve looks. */
  setDissolveKind(clip: string, kind: DissolveKind): void {
    this.edit(() => this.core.setDissolveKind(clip, kind));
  }

  /** Copy clips (all settings) to new tracks and starts in one undo step; returns the new ids. */
  /** Paste at `at` and push everything later by the pasted length (every unlocked track, markers too). One undo step. */
  pasteInsert(items: { clip: string; track: string; start: Flicks }[], at: Flicks): string[] {
    return this.edit(() => JSON.parse(this.core.pasteInsert(JSON.stringify(items.map((i) => [i.clip, i.track, i.start])), at)) as string[]);
  }

  /** Push everything from `at` on later by `span` (every unlocked track, clips crossing `at` cut, markers too). One undo step. */
  insertSpace(at: Flicks, span: Flicks): void {
    this.edit(() => this.core.insertSpace(at, span));
  }

  pasteClips(items: { clip: string; track: string; start: Flicks }[]): string[] {
    return this.edit(() => JSON.parse(this.core.pasteClips(JSON.stringify(items.map((i) => [i.clip, i.track, i.start])))) as string[]);
  }

  /** Add or replace a transform keyframe at media time `at`. */
  /** Replace all of a clip's transform keyframes (media flicks) in one undo step; [] clears them. */
  setTransformKeys(clip: string, keys: readonly TransformKey[], label: string): void {
    this.edit(() => this.core.setTransformKeys(clip, JSON.stringify(keys), label));
  }

  setTransformKey(clip: string, at: Flicks, transform: Transform): void {
    this.edit(() => this.core.setTransformKey(clip, at, JSON.stringify(transform)));
  }

  /** Add or replace an opacity (thousandths) or volume (millibels) keyframe at media time `at`. */
  /** Replace several clips' opacity or volume keys in one undo step called `label` (an empty list clears). */
  /** Cover `ranges` (flicks) with the tone media on a new "Bleeps" track and set the clips' volume keys in `mutes`; one undo step "Bleep". */
  bleep(tone: string, ranges: readonly (readonly [number, number])[], mutes: { clip: string; keys: LevelKey[] }[]): string[] {
    return this.edit(() => this.core.bleep(tone, new Float64Array(ranges.flat()), JSON.stringify(mutes)));
  }

  /**
   * A slideshow as one undo step: `slides` back to back on video track
   * `track` from `start` (each with its own movement and transition in),
   * and `music` from `start` underneath. Returns the clip ids, pictures first.
   */
  makeSlideshow(
    track: string,
    start: Flicks,
    slides: readonly { media: string; duration: Flicks; keys?: readonly TransformKey[]; transition?: { length: Flicks; kind: DissolveKind } }[],
    music?: { track: string; media: string; duration: Flicks; fadeOut: Flicks },
  ): string[] {
    const json = slides.map((s) => ({
      media: s.media,
      duration: Math.round(s.duration),
      keys: s.keys ?? [],
      ...(s.transition ? { transition: [Math.round(s.transition.length), s.transition.kind] } : {}),
    }));
    const m = music ? JSON.stringify({ ...music, duration: Math.round(music.duration), fadeOut: Math.round(music.fadeOut) }) : "";
    return this.edit(() => this.core.makeSlideshow(track, start, JSON.stringify(json), m));
  }

  setLevelKeys(level: Level, edits: { clip: string; keys: LevelKey[] }[], label: string): void {
    this.edit(() => this.core.setLevelKeys(level, JSON.stringify(edits), label));
  }

  setLevelKey(clip: string, level: Level, at: Flicks, value: number): void {
    this.edit(() => this.core.setLevelKey(clip, level, at, value));
  }

  /** Move a transform, opacity or volume keyframe to another media time (one undo step). */
  moveKey(clip: string, prop: Level | "transform", from: Flicks, to: Flicks): void {
    this.edit(() => this.core.moveKey(clip, prop, from, to));
  }

  /** Set how a property moves on from its key at `at`, or from every key when `at` is left out (one undo step). */
  setKeyEase(clip: string, prop: Level | "transform", ease: KeyEase, at?: Flicks): void {
    this.edit(() => this.core.setKeyEase(clip, prop, at, ease));
  }

  /** Remove an opacity or volume keyframe at `at`, or all of that property's keys. */
  deleteLevelKey(clip: string, level: Level, at?: Flicks): void {
    this.edit(() => this.core.deleteLevelKey(clip, level, at));
  }

  /** Remove the keyframe at media time `at`, or every keyframe when `at` is left out. */
  deleteTransformKey(clip: string, at?: Flicks): void {
    this.edit(() => this.core.deleteTransformKey(clip, at));
  }

  /** Position, size, rotation and crop; pass IDENTITY_TRANSFORM to reset. */
  setClipTransform(clip: string, transform: Transform): void {
    this.edit(() => this.core.setClipTransform(clip, JSON.stringify(transform)));
  }

  /** Primary colour correction; pass NEUTRAL_GRADE to reset. */
  setClipGrade(clip: string, grade: Grade): void {
    this.edit(() => this.core.setClipGrade(clip, JSON.stringify(grade)));
  }

  /** Many clips' grades as one undo step named `label`. */
  setClipGrades(grades: readonly (readonly [string, Grade])[], label: string): void {
    this.edit(() => this.core.setClipGrades(JSON.stringify(grades), label));
  }

  /** Several clips' transform keyframes (media flicks) in one undo step (all or nothing). */
  setManyTransformKeys(list: readonly (readonly [string, readonly TransformKey[]])[], label: string): void {
    this.edit(() => this.core.setManyTransformKeys(JSON.stringify(list), label));
  }

  /** Many clips' transforms in one undo step (all or nothing). */
  setClipTransforms(list: readonly (readonly [string, Transform])[], label: string): void {
    this.edit(() => this.core.setClipTransforms(JSON.stringify(list), label));
  }

  /** Cross-dissolve from the clip before; 0 makes it a straight cut again. */
  setClipDissolve(clip: string, length: Flicks): void {
    this.edit(() => this.core.setClipDissolve(clip, length));
  }

  /**
   * Add a title at `at` lasting `duration`: on `trackId` when given and
   * free there, else on the highest video track with room, else on a new
   * video track above the others.
   */
  addTitle(text: string, at: Flicks, duration: Flicks, trackId?: string): string {
    const free = (t: TrackView) =>
      t.kind === "video" && t.clips.every((c) => at + duration <= c.start || at >= c.start + c.duration);
    const tracks = this.view().tracks;
    const chosen = tracks.find((t) => t.id === trackId && free(t)) ?? [...tracks].reverse().find(free);
    const track = chosen?.id ?? this.addNextTrack("video");
    return this.edit(() => this.core.insertTitle(track, at, duration, text));
  }

  /** As addTitle, with a whole look (a shape, a lower third), as an undo step named `label`. */
  addStyledTitle(style: TitleStyle, at: Flicks, duration: Flicks, label: string, trackId?: string): string {
    const free = (t: TrackView) =>
      t.kind === "video" && t.clips.every((c) => at + duration <= c.start || at >= c.start + c.duration);
    const tracks = this.view().tracks;
    const chosen = tracks.find((t) => t.id === trackId && free(t)) ?? [...tracks].reverse().find(free);
    const track = chosen?.id ?? this.addNextTrack("video");
    return this.edit(() => this.core.insertStyledTitle(track, at, duration, JSON.stringify(style), label));
  }

  /** Several titles over the same time, each on its own video track (new ones on top when needed); one undo step. */
  stackTitles(styles: readonly TitleStyle[], at: Flicks, duration: Flicks, label: string): string[] {
    return this.edit(() => this.core.stackTitles(at, duration, JSON.stringify(styles), label));
  }

  /** Replace a clip's tracked mask path (empty stops tracking). One undo step. */
  setMaskPath(clip: string, keys: readonly MaskKey[]): void {
    this.edit(() => this.core.setMaskPath(clip, Float64Array.from(keys.flatMap((k) => [k.at, k.x, k.y]))));
  }

  /**
   * Add an adjustment layer at `at` lasting `duration`, placed like a
   * title: on `trackId` when free there, else the highest video track with
   * room, else a new video track on top.
   */
  addAdjustment(at: Flicks, duration: Flicks, trackId?: string): string {
    const free = (t: TrackView) =>
      t.kind === "video" && t.clips.every((c) => at + duration <= c.start || at >= c.start + c.duration);
    const tracks = this.view().tracks;
    const chosen = tracks.find((t) => t.id === trackId && free(t)) ?? [...tracks].reverse().find(free);
    const track = chosen?.id ?? this.addNextTrack("video");
    return this.edit(() => this.core.insertAdjustment(track, at, duration));
  }

  setTitle(clip: string, style: TitleStyle): void {
    this.edit(() => this.core.setTitle(clip, JSON.stringify(style)));
  }

  /** Many titles' styles as one undo step named `label`. */
  setTitles(list: readonly (readonly [string, TitleStyle])[], label: string): void {
    if (!list.length) return;
    this.edit(() => this.core.setTitles(JSON.stringify(list), label));
  }

  /** Give every title on `clip`'s track this look, each keeping its text; one undo step. Returns how many changed. */
  restyleTitlesLike(clip: string, style: TitleStyle): number {
    return this.edit(() => this.core.restyleTitlesLike(clip, JSON.stringify(style)));
  }

  /**
   * Put subtitle cues, in time order and not overlapping, on a new video
   * track at the top as title clips in `style`; one undo step. Returns the
   * track id.
   */
  importSubtitles(name: string, cues: readonly SubtitleCue[], style: TitleStyle): string {
    return this.edit(() => this.core.importSubtitles(name, JSON.stringify(cues), JSON.stringify(style)));
  }

  /** Captions whose cues carry word times, on a new track, one undo step ("Auto captions"). */
  importCaptions(name: string, cues: readonly SubtitleCue[], style: TitleStyle): string {
    return this.edit(() => this.core.importCaptions(name, JSON.stringify(cues), JSON.stringify(style)));
  }

  /**
   * Translated captions on a new track, hiding the track they came from so
   * the two never show at once; one undo step ("Translate captions").
   * Returns the new track id.
   */
  importTranslation(name: string, cues: readonly SubtitleCue[], style: TitleStyle, source = ""): string {
    return this.edit(() => this.core.importTranslation(name, JSON.stringify(cues), JSON.stringify(style), source));
  }

  /**
   * Take several stretches (flicks) out of every unlocked track and close
   * up, in one undo step named `label`; captions lose the words inside.
   * Returns flicks removed.
   */
  removeRanges(ranges: readonly (readonly [Flicks, Flicks])[], label: string): Flicks {
    return this.edit(() => this.core.removeRanges(Float64Array.from(ranges.flat()), label));
  }

  /**
   * Ramp a clip's speed: one part per value in `speeds` (thousandths, 100
   * to 10000), each playing an equal share of the clip's media. One undo
   * step; returns the parts' ids in order.
   */
  /** Cut a clip at several timeline times (flicks) in one undo step; new ids earliest first. */
  /** Copies of a clip back to back until `until` or the next clip; returns their ids. */
  repeatClip(clip: string, until: Flicks): string[] {
    return this.edit(() => this.core.repeatClip(clip, until));
  }

  /** Cut every clip on an unlocked track at each time, as one undo step; returns how many cuts. */
  splitAtTimes(times: readonly Flicks[]): number {
    return this.edit(() => this.core.splitAtTimes(Float64Array.from(times)));
  }

  splitClipAt(clip: string, times: readonly Flicks[]): string[] {
    return this.edit(() => this.core.splitClipAt(clip, Float64Array.from(times)));
  }

  /** Cut timeline ranges (flicks) out of a clip and close the gaps, one undo step; returns flicks removed. */
  cutRanges(clip: string, ranges: readonly (readonly [Flicks, Flicks])[]): Flicks {
    return this.edit(() => this.core.cutRanges(clip, Float64Array.from(ranges.flat())));
  }

  /** Play timeline ranges (flicks) of a clip `times` thousandths faster, closing up after them; one undo step. Returns flicks saved. */
  speedUpRanges(clip: string, ranges: readonly (readonly [Flicks, Flicks])[], times: number, label: string): Flicks {
    return this.edit(() => this.core.speedUpRanges(clip, Float64Array.from(ranges.flat()), times, label));
  }

  /** Replace a clip by pieces of its media (in-point, length in flicks) back to back, joined with short fades; one undo step. */
  remixClip(clip: string, pieces: readonly (readonly [Flicks, Flicks])[], joinFade: Flicks, endFade: Flicks, label: string): string[] {
    return this.edit(() => this.core.remixClip(clip, Float64Array.from(pieces.flat()), joinFade, endFade, label));
  }

  speedRamp(clip: string, speeds: readonly number[]): string[] {
    return this.edit(() => this.core.speedRamp(clip, Uint32Array.from(speeds)));
  }

  /** Clips that `at` falls strictly inside, on every track. */
  clipsAt(at: Flicks): { clip: string; track: string }[] {
    return this.view()
      .tracks.flatMap((t) => t.clips.filter((c) => c.start < at && at < c.start + c.duration).map((c) => ({ clip: c.id, track: t.id })));
  }

  /** `opacity` in thousandths, 0..1000. */
  setClipOpacity(clip: string, opacity: number): void {
    this.edit(() => this.core.setClipOpacity(clip, Math.round(opacity)));
  }

  setClipBlend(clip: string, blend: BlendMode): void {
    this.edit(() => this.core.setClipBlend(clip, blend));
  }

  /** Returns the label of the undone step, or undefined if nothing to undo. */
  undo(): string | undefined {
    const label = this.core.undo();
    if (label !== undefined) this.changed();
    return label;
  }

  redo(): string | undefined {
    const label = this.core.redo();
    if (label !== undefined) this.changed();
    return label;
  }

  /**
   * Add a clip of `media` at the end of `trackId`, or of the first track of
   * `kind` (created if the project has none).
   */
  appendToTimeline(media: string, kind: TrackKind = "video", trackId?: string): string {
    const v = this.view();
    const m = v.media.find((x) => x.id === media);
    if (!m) throw new EditError(`unknown media ${media}`);
    let track = trackId ? v.tracks.find((t) => t.id === trackId && t.kind === kind) : undefined;
    track ??= v.tracks.find((t) => t.kind === kind);
    const id = track?.id ?? this.addTrack(kind, kind === "video" ? "V1" : "A1");
    track = this.view().tracks.find((t) => t.id === id);
    const end = endOf(track?.clips ?? []);
    return this.insertClip(id, media, end, 0, m.duration);
  }

  /** Add a track named V2, V3... or A2, A3... after the existing ones. */
  addNextTrack(kind: TrackKind): string {
    const n = this.view().tracks.filter((t) => t.kind === kind).length + 1;
    return this.addTrack(kind, `${kind === "video" ? "V" : "A"}${n}`);
  }

  close(): void {
    if (this.closed) return;
    this.closed = true;
    this.listeners.clear();
    this.core.free();
  }

  private edit<T>(fn: () => T): T {
    if (this.closed) throw new EditError("project is closed");
    let out: T;
    try {
      out = fn();
    } catch (e) {
      // A refused edit may have written part of itself first: drop that so
      // the next edit's undo step does not carry it.
      if (this.core.rollbackPending()) this.changed();
      throw new EditError(e instanceof Error ? e.message : String(e));
    }
    this.changed();
    return out;
  }

  private refocus(): void {
    this.cached = null;
    for (const l of [...this.listeners]) l();
  }

  private changed(): void {
    this.cached = null;
    this.rootCached = null;
    this.timelines.clear();
    for (const l of [...this.listeners]) l();
  }
}

export function endOf(clips: readonly ClipView[]): Flicks {
  return clips.reduce((e, c) => Math.max(e, c.start + c.duration), 0);
}

/** Effects in the order the engine takes them. */
function effectAmounts(fx: ClipEffects): Uint16Array {
  return Uint16Array.from([fx.blur, fx.sharpen, fx.vignette, fx.glow ?? 0, fx.grain ?? 0, fx.denoise ?? 0, fx.smoothSkin ?? 0, fx.rgbSplit ?? 0, fx.shake ?? 0, fx.posterize ?? 0, fx.vhs ?? 0, fx.kaleidoscope ?? 0, fx.tiltShift ?? 0, fx.bulge ?? 0, fx.glitch ?? 0, fx.halftone ?? 0, fx.zoomBlur ?? 0, fx.cartoon ?? 0, fx.pixelate ?? 0, fx.sketch ?? 0, fx.ripple ?? 0, fx.neonEdges ?? 0, fx.swirl ?? 0, fx.outline ?? 0, fx.dropShadow ?? 0, fx.lensFlare ?? 0]);
}
