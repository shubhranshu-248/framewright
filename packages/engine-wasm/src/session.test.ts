import { createRequire } from "node:module";
import { describe, expect, it, vi } from "vitest";
import { factoryFrom } from "./load";
import { EditError, ProjectSession } from "./session";
import { FLICKS_PER_SECOND as S, NEUTRAL_GRADE } from "./types";

// Single-threaded Node build of crates/fw-wasm (scripts/build-wasm.sh).
const wasm = createRequire(import.meta.url)("../pkg-node/fw_wasm.js");
const factory = factoryFrom(wasm.Project);

function withClip() {
  const s = ProjectSession.create(factory, { name: "Test" });
  const media = s.addMedia({ name: "a.mp4", fingerprint: "v1:aa", duration: 10 * S, hasVideo: true, hasAudio: true });
  const clip = s.appendToTimeline(media);
  return { s, media, clip };
}

describe("ProjectSession over the real engine", () => {
  it("walks the history panel back and forward", () => {
    const { s, clip } = withClip();
    s.setClipOpacity(clip, 500);
    s.setClipVolume(clip, -600);
    const now = s.history().length;
    expect(s.history().slice(-2)).toEqual(["Opacity", "Volume"]);
    expect(s.goTo(now - 2)).toBe(2);
    expect(s.future()).toEqual(["Opacity", "Volume"]);
    expect(s.view().tracks[0]!.clips[0]!.opacity).toBe(1000);
    expect(s.goTo(now - 1)).toBe(1);
    expect(s.view().tracks[0]!.clips[0]!.opacity).toBe(500);
    expect(s.future()).toEqual(["Volume"]);
    expect(s.goTo(now - 1)).toBe(0);
  });

  it("locks a track against edits", () => {
    const { s, clip } = withClip();
    const track = s.view().tracks[0]!.id;
    s.setTrackFlags(track, { locked: true });
    expect(s.view().tracks[0]!.locked).toBe(true);
    expect(() => s.setClipOpacity(clip, 500)).toThrow(/locked/);
    s.setTrackFlags(track, { locked: false });
    s.setClipOpacity(clip, 500);
  });

  it("adds titles on a free video track and edits their style", () => {
    const { s } = withClip();
    // V1 is busy at 2 s, so the title goes on a new V2.
    const t = s.addTitle("Hello", 2 * S, 3 * S);
    const v = s.view();
    expect(v.tracks.find((x) => x.clips.some((c) => c.id === t))?.name).toBe("V2");
    const clip = v.tracks.flatMap((x) => x.clips).find((c) => c.id === t)!;
    expect(clip.media).toBe("");
    expect(clip.title).toMatchObject({ text: "Hello", size: 96, color: "#ffffff" });
    s.setTitle(t, { text: "Bye", size: 120, color: "#ff0000", x: 500, y: 500, backdrop: true });
    expect(s.view().tracks.flatMap((x) => x.clips).find((c) => c.id === t)!.title).toMatchObject({ text: "Bye", backdrop: true });
    expect(() => s.setTitle(t, { text: "x", size: 2, color: "#ff0000", x: 0, y: 0, backdrop: false })).toThrow(EditError);
    expect(s.view().tracks.flatMap((x) => x.clips).find((c) => c.id === t)!.title).toMatchObject({ color2: "", outlineColor: "#000000", shadow: 60 });
    s.setTitle(t, { text: "Glow", size: 120, color: "#ffffff", x: 500, y: 500, backdrop: false, color2: "#f0a63a", outlineColor: "#5fb4d6", shadow: 20, animation: "letters" });
    expect(s.view().tracks.flatMap((x) => x.clips).find((c) => c.id === t)!.title).toMatchObject({ color2: "#f0a63a", outlineColor: "#5fb4d6", shadow: 20, animation: "letters" });
    expect(() => s.setTitle(t, { text: "x", size: 96, color: "#ffffff", x: 0, y: 0, backdrop: false, shadow: 300 })).toThrow(EditError);
    s.setTitle(t, { text: "Ring", size: 96, color: "#ffffff", x: 500, y: 500, backdrop: false, path: "circle", bend: -20 });
    expect(s.view().tracks.flatMap((x) => x.clips).find((c) => c.id === t)!.title).toMatchObject({ path: "circle", bend: -20 });
    expect(() => s.setTitle(t, { text: "x", size: 96, color: "#ffffff", x: 0, y: 0, backdrop: false, bend: 500 })).toThrow(EditError);
  });

  it("imports subtitle cues onto a new top track in one undo step", () => {
    const { s } = withClip();
    const style = { text: "", size: 54, color: "#ffffff", x: 500, y: 880, backdrop: false, outline: 4 };
    const track = s.importSubtitles("Subtitles", [
      { start: 1 * S, duration: 2 * S, text: "One" },
      { start: 4 * S, duration: S / 2, text: "Two" },
    ], style);
    const v = s.view();
    expect(v.tracks.at(-1)?.id).toBe(track);
    expect(v.tracks.at(-1)?.clips.map((c) => [c.start, c.title?.text, c.title?.y])).toEqual([
      [1 * S, "One", 880],
      [4 * S, "Two", 880],
    ]);
    s.undo();
    expect(s.view().tracks.some((t) => t.id === track)).toBe(false);
    expect(() => s.importSubtitles("Subtitles", [], style)).toThrow(EditError);
  });

  it("keeps auto captions' word times and cuts words out in one undo step", () => {
    const { s, clip } = withClip();
    const style = { text: "", size: 54, color: "#ffffff", x: 500, y: 880, backdrop: false, animation: "karaoke" as const };
    const track = s.importCaptions("Captions", [{ start: 1 * S, duration: 3 * S, text: "um hello there", words: [[0, 400], [1000, 1500], [2000, 2500]] }], style);
    const cap = () => s.view().tracks.find((t) => t.id === track)!.clips[0]!;
    expect(cap().title?.words).toEqual([[0, 400], [1000, 1500], [2000, 2500]]);
    const removed = s.removeRanges([[1 * S, 1.5 * S]], "Remove filler words");
    expect(removed).toBeCloseTo(S / 2, -2);
    expect(cap().title?.text).toBe("hello there");
    expect(cap().title?.words).toEqual([[500, 1000], [1500, 2000]]);
    expect(s.view().tracks.flatMap((t) => t.clips).filter((c) => c.media).reduce((n, c) => n + c.duration, 0)).toBeCloseTo(9.5 * S, -2);
    s.undo();
    expect(cap().title?.text).toBe("um hello there");
    expect(s.view().tracks.flatMap((t) => t.clips).find((c) => c.id === clip)?.duration).toBe(10 * S);
  });

  it("ramps a clip's speed in one undo step", () => {
    const { s, clip } = withClip();
    const parts = s.speedRamp(clip, [1000, 2000, 1000]);
    expect(parts[0]).toBe(clip);
    const clips = s.view().tracks.flatMap((t) => t.clips);
    expect(clips.map((c) => c.speed ?? 1000)).toEqual([1000, 2000, 1000]);
    expect(clips.reduce((n, c) => n + c.duration, 0)).toBeCloseTo((10 / 3 + 10 / 6 + 10 / 3) * S, -2);
    s.undo();
    expect(s.view().tracks.flatMap((t) => t.clips).length).toBe(1);
  });

  it("sets volume and fades as undoable edits", () => {
    const { s, clip } = withClip();
    s.setClipVolume(clip, -600);
    s.setClipFades(clip, S, 2 * S);
    expect(s.view().tracks[0]!.clips[0]).toMatchObject({ volumeMb: -600, fadeIn: S, fadeOut: 2 * S });
    expect(() => s.setClipVolume(clip, 2000)).toThrow(EditError);
    expect(() => s.setClipFades(clip, 6 * S, 6 * S)).toThrow(EditError);
    expect(s.undo()).toBe("Fades");
    expect(s.view().tracks[0]!.clips[0]).toMatchObject({ fadeIn: 0, fadeOut: 0 });
  });

  it("switches a track's mute, solo and hide", () => {
    const { s } = withClip();
    const id = s.view().tracks[0]!.id;
    s.setTrackFlags(id, { muted: true });
    s.setTrackFlags(id, { hidden: true });
    expect(s.view().tracks[0]).toMatchObject({ muted: true, solo: false, hidden: true });
    expect(s.undo()).toBe("Track switches");
    expect(s.view().tracks[0]).toMatchObject({ muted: true, hidden: false });
    expect(() => s.setTrackFlags("nope", { solo: true })).toThrow(EditError);
    s.setTrackVolume(id, -600);
    expect(s.view().tracks[0]!.volumeMb).toBe(-600);
    expect(() => s.setTrackVolume(id, 5000)).toThrow(EditError);
  });

  it("adds, edits and deletes markers", () => {
    const { s } = withClip();
    const id = s.addMarker(2 * S, "Intro");
    expect(s.view().markers).toEqual([{ id, at: 2 * S, name: "Intro" }]);
    s.setMarker(id, 3 * S, "Start");
    expect(s.view().markers![0]).toMatchObject({ at: 3 * S, name: "Start" });
    s.deleteMarker(id);
    expect(s.view().markers).toEqual([]);
    expect(s.undo()).toBe("Delete marker");
    expect(() => s.deleteMarker("nope")).toThrow(EditError);
  });

  it("sets a colour grade as an undoable edit", () => {
    const { s, clip } = withClip();
    expect(s.view().tracks[0]!.clips[0]!.grade ?? NEUTRAL_GRADE).toEqual(NEUTRAL_GRADE);
    s.setClipGrade(clip, { ...NEUTRAL_GRADE, exposure: 1000, saturation: 0 });
    expect(s.view().tracks[0]!.clips[0]!.grade).toMatchObject({ exposure: 1000, saturation: 0, gamma: 1000 });
    expect(() => s.setClipGrade(clip, { ...NEUTRAL_GRADE, gain: 9000 })).toThrow(EditError);
    expect(s.undo()).toBe("Colour");
    expect(s.view().tracks[0]!.clips[0]!.grade ?? NEUTRAL_GRADE).toEqual(NEUTRAL_GRADE);
  });

  it("imports another editor's timeline as new tracks in one undo step", () => {
    const { s, media } = withClip();
    const before = s.view().tracks.length;
    const ids = s.importTimeline({
      tracks: [{ kind: "video", name: "V1 (imported)", clips: [{ media, start: 0, sourceIn: S, duration: 2 * S }, { media, start: 2 * S, sourceIn: 0, duration: S, speed: 2000, dissolve: S / 4 }] }],
      markers: [{ at: S, name: "Cut here" }],
    });
    expect(ids).toHaveLength(1);
    const t = s.view().tracks.find((x) => x.id === ids[0])!;
    expect(t.clips.map((c) => [c.start, c.sourceIn, c.duration, c.speed ?? 1000])).toEqual([
      [0, S, 2 * S, 1000],
      [2 * S, 0, S, 2000],
    ]);
    expect(s.view().markers?.map((m) => m.name)).toEqual(["Cut here"]);
    expect(s.undo()).toBe("Import timeline");
    expect(s.view().tracks).toHaveLength(before);
    expect(() => s.importTimeline({ tracks: [{ kind: "video", name: "x", clips: [{ media: "nope", start: 0, sourceIn: 0, duration: S }] }], markers: [] })).toThrow();
  });

  it("puts a still's look on several clips in one undo step", () => {
    const { s, media, clip } = withClip();
    const second = s.appendToTimeline(media);
    const look = {
      grade: { ...NEUTRAL_GRADE, saturation: 1300, gainX: -50 },
      curves: { master: [[0, 40], [1000, 960]] as [number, number][], red: [], green: [], blue: [], hueHue: [], hueSat: [], hueLum: [] },
      effects: { blur: 0, sharpen: 0, vignette: 300, glow: 0, grain: 120 },
      qualifier: null,
      lut: "",
      lutMix: 1000,
    };
    s.applyLookTo([clip, second], look, "Apply still");
    for (const c of s.view().tracks[0]!.clips) {
      expect(c.grade?.saturation).toBe(1300);
      expect(c.grade?.gainX).toBe(-50);
      expect(c.effects?.vignette).toBe(300);
      expect(c.curves?.master).toEqual([[0, 40], [1000, 960]]);
    }
    expect(s.history().at(-1)).toBe("Apply still");
    s.undo();
    expect((s.view().tracks[0]!.clips[1]!.grade ?? NEUTRAL_GRADE).saturation).toBe(NEUTRAL_GRADE.saturation);
    expect(() => s.applyLookTo([clip, "nope"], look, "x")).toThrow();
  });

  it("keeps media ratings, tags and notes, and smart bins", () => {
    const { s, media } = withClip();
    s.setMediaMeta(media, { rating: 4, tags: ["Interview", " b-roll ", "interview"], note: "Good take" });
    const m = s.view().media[0]!;
    expect([m.rating, m.tags, m.note]).toEqual([4, ["Interview", "b-roll"], "Good take"]);
    const bin = s.addBin("Selects", "rating>=4");
    expect(s.view().bins).toEqual([{ id: bin, name: "Selects", query: "rating>=4" }]);
    s.setBin(bin, "Best", "rating>=5");
    s.deleteBin(bin);
    expect(s.view().bins).toEqual([]);
    expect(s.undo()).toBe("Delete smart bin");
    expect(s.view().bins?.[0]?.name).toBe("Best");
    expect(() => s.setMediaMeta(media, { rating: 9, tags: [], note: "" })).toThrow();
  });

  it("routes tracks through mix buses and sends", () => {
    const { s } = withClip();
    const audio = s.view().tracks[0]!.id;
    const dx = s.addMixBus("Dialogue");
    const verb = s.addMixBus("Reverb");
    s.setMixBus(verb, "Room", -600, false);
    s.setMixBusFx(verb, [0, 0, 300], false, false, { reverb: true });
    s.routeTrack(audio, dx, verb, -1200);
    const t = s.view().tracks.find((x) => x.id === audio)!;
    expect([t.outBus, t.sendBus, t.sendMb]).toEqual([dx, verb, -1200]);
    const room = s.view().mixBuses![1]!;
    expect([room.name, room.volumeMb, room.reverb, room.eq]).toEqual(["Room", -600, true, [0, 0, 300]]);
    expect(() => s.routeTrack(audio, dx, dx, 0)).toThrow(EditError);
    s.deleteMixBus(dx);
    expect(s.view().tracks.find((x) => x.id === audio)!.outBus).toBeUndefined();
    expect(s.undo()).toBe("Delete bus");
    expect(s.view().tracks.find((x) => x.id === audio)!.outBus).toBe(dx);
  });

  it("adds a shape title in one named step", () => {
    const { s } = withClip();
    const id = s.addStyledTitle({ text: "", size: 96, color: "#ffffff", x: 500, y: 500, backdrop: false, shape: "ellipse", shapeW: 300, shapeH: 300, shapeFill: "" , shapeStroke: 6, shapeStrokeColor: "#f0a63a" }, 0, 2 * S, "Add shape");
    expect(s.history().at(-1)).toBe("Add shape");
    const t = s.view().tracks.flatMap((x) => x.clips).find((c) => c.id === id)!.title!;
    expect([t.shape, t.shapeW, t.shapeFill, t.shapeStroke, t.radius]).toEqual(["ellipse", 300, "", 6, 0]);
    expect(() => s.addStyledTitle({ text: "", size: 96, color: "#ffffff", x: 500, y: 500, backdrop: false, shape: "rect", radius: 900 }, 5 * S, S, "Add shape")).toThrow(EditError);
  });

  it("swaps a clip's media, keeping its place", () => {
    const { s, media, clip } = withClip();
    const real = s.addMedia({ name: "real.mp4", fingerprint: "v1:bb", duration: 20 * S, hasVideo: true, hasAudio: true });
    s.setClipOpacity(clip, 400);
    expect(s.replaceMedia(media, real)).toBe(1);
    const c = s.view().tracks[0]!.clips[0]!;
    expect([c.media, c.opacity]).toEqual([real, 400]);
    expect(s.undo()).toBe("Replace media");
    expect(s.replaceClipMedia([clip], real)).toBe(1);
    expect(s.undo()).toBe("Replace clip");
    expect(() => s.replaceClipMedia([clip], "nope")).toThrow(EditError);
  });

  it("sets a dissolve as an undoable edit", () => {
    const { s, clip } = withClip();
    expect(s.view().tracks[0]!.clips[0]!.dissolve).toBe(0);
    s.setClipDissolve(clip, S);
    expect(s.view().tracks[0]!.clips[0]!.dissolve).toBe(S);
    expect(() => s.setClipDissolve(clip, 60 * S)).toThrow(EditError);
    expect(s.undo()).toBe("Dissolve");
    expect(s.view().tracks[0]!.clips[0]!.dissolve).toBe(0);
  });

  it("splits a clip at a time and finds clips under the playhead", () => {
    const { s, clip } = withClip();
    expect(s.clipsAt(4 * S)).toEqual([{ clip, track: s.view().tracks[0]!.id }]);
    const right = s.splitClip(clip, 4 * S);
    const clips = s.view().tracks[0]!.clips;
    expect(clips.map((c) => [c.id, c.start, c.sourceIn, c.duration])).toEqual([
      [clip, 0, 0, 4 * S],
      [right, 4 * S, 4 * S, 6 * S],
    ]);
    expect(s.clipsAt(4 * S)).toEqual([]);
    expect(() => s.splitClip(clip, 0)).toThrow(EditError);
    expect(s.undo()).toBe("Split clip");
  });

  it("splits several clips at once as one undo step", () => {
    const { s, clip } = withClip();
    const right = s.splitClip(clip, 4 * S);
    expect(() => s.splitClips([clip, right], 6 * S)).toThrow(EditError);
    expect(s.view().tracks[0]!.clips).toHaveLength(2);
    const [third] = s.splitClips([right, right], 6 * S);
    expect(s.view().tracks[0]!.clips.map((c) => c.id)).toEqual([clip, right, third]);
    expect(s.undo()).toBe("Split clip");
    expect(s.view().tracks[0]!.clips).toHaveLength(2);
  });

  it("creates a project with the given settings", () => {
    const s = ProjectSession.create(factory, { name: "Trip", fpsNum: 25 });
    const v = s.view();
    expect(v.name).toBe("Trip");
    expect(v.fpsNum).toBe(25);
    expect(v.width).toBe(1920);
    expect(v.tracks).toEqual([]);
  });

  it("appends media to a new V1 track, then after the last clip", () => {
    const { s, media } = withClip();
    s.appendToTimeline(media);
    const [v1] = s.view().tracks;
    expect(v1?.name).toBe("V1");
    expect(v1?.clips.map((c) => [c.start, c.duration])).toEqual([
      [0, 10 * S],
      [10 * S, 10 * S],
    ]);
  });

  it("appends to a chosen track and names new tracks in order", () => {
    const { s, media } = withClip();
    const v2 = s.addNextTrack("video");
    s.appendToTimeline(media, "video", v2);
    const tracks = s.view().tracks;
    expect(tracks.map((t) => t.name)).toEqual(["V1", "V2"]);
    expect(tracks[1]?.clips).toHaveLength(1);
    expect(tracks[1]?.clips[0]?.start).toBe(0);
  });

  it("keeps the same view object until something changes", () => {
    const { s, clip } = withClip();
    const a = s.view();
    expect(s.view()).toBe(a);
    s.trimClip(clip, "tail", -S);
    const b = s.view();
    expect(b).not.toBe(a);
    expect(b.tracks[0]?.clips[0]?.duration).toBe(9 * S);
  });

  it("notifies listeners once per edit, undo and redo", () => {
    const { s, clip } = withClip();
    const fn = vi.fn();
    const off = s.subscribe(fn);
    s.moveClip(clip, s.view().tracks[0]!.id, 2 * S);
    expect(s.undo()).toBeDefined();
    expect(s.redo()).toBeDefined();
    expect(fn).toHaveBeenCalledTimes(3);
    off();
    s.deleteClip(clip);
    expect(fn).toHaveBeenCalledTimes(3);
  });

  it("undo with nothing to undo returns undefined and stays quiet", () => {
    const s = ProjectSession.create(factory);
    const fn = vi.fn();
    s.subscribe(fn);
    expect(s.undo()).toBeUndefined();
    expect(fn).not.toHaveBeenCalled();
  });

  it("rejects an overlapping clip with EditError and leaves the project unchanged", () => {
    const { s, media } = withClip();
    const before = s.view();
    const track = before.tracks[0]!.id;
    expect(() => s.insertClip(track, media, 5 * S, 0, 2 * S)).toThrow(EditError);
    expect(s.view()).toEqual(before);
  });

  it("round-trips through save bytes", () => {
    const { s } = withClip();
    const bytes = s.toBytes();
    const t = ProjectSession.open(factory, bytes);
    expect(t.view()).toEqual(s.view());
  });

  it("sets opacity and blend mode, undoably", () => {
    const { s, clip } = withClip();
    expect(s.view().tracks[0]?.clips[0]).toMatchObject({ opacity: 1000, blend: "normal" });
    s.setClipOpacity(clip, 450);
    s.setClipBlend(clip, "screen");
    expect(s.view().tracks[0]?.clips[0]).toMatchObject({ opacity: 450, blend: "screen" });
    expect(() => s.setClipOpacity(clip, 1200)).toThrow(EditError);
    expect(s.undo()).toBe("Blend mode");
    expect(s.view().tracks[0]?.clips[0]?.blend).toBe("normal");
  });

  it("pans tracks and clips", () => {
    const { s, clip } = withClip();
    const track = s.view().tracks[0]!.id;
    expect(s.view().tracks[0]!.pan).toBeUndefined();
    s.setTrackPan(track, -30);
    s.setClipPan([clip], 75);
    expect(s.view().tracks[0]!.pan).toBe(-30);
    expect(s.view().tracks[0]!.clips[0]!.pan).toBe(75);
    expect(() => s.setClipPan(clip, 150)).toThrow(/pan/);
    expect(s.undo()).toBe("Pan");
    expect(s.view().tracks[0]!.clips[0]!.pan).toBeUndefined();
  });

  it("eases keyframes and keeps the easing through key lists", () => {
    const { s, clip } = withClip();
    s.setLevelKey(clip, "opacity", 0, 0);
    s.setLevelKey(clip, "opacity", 2 * S, 1000);
    s.setKeyEase(clip, "opacity", "in-out", 0);
    const keys = () => s.view().tracks[0]!.clips[0]!.opacityKeys!;
    expect(keys().map((k) => k.ease)).toEqual(["in-out", undefined]);
    s.setLevelKeys("opacity", [{ clip, keys: keys().map((k) => ({ ...k, at: k.at + S })) }], "Shift keys");
    expect(keys()[0]).toMatchObject({ at: S, ease: "in-out" });
    s.setTransformKey(clip, S, { x: 10, y: 0, scale: 1000, rotation: 0, cropLeft: 0, cropRight: 0, cropTop: 0, cropBottom: 0 });
    s.setKeyEase(clip, "transform", "bounce");
    expect(s.view().tracks[0]!.clips[0]!.transformKeys![0]!.ease).toBe("bounce");
    expect(s.undo()).toBe("Easing");
    expect(() => s.setKeyEase(clip, "volume", "in", 0)).toThrow(EditError);
    expect(() => s.setKeyEase(clip, "opacity", "wobble" as never, S)).toThrow(/easing/);
  });

  it("gives clips their own sound processing", () => {
    const { s, clip } = withClip();
    expect(s.view().tracks[0]!.clips[0]!.soundFx).toBeUndefined();
    s.setClipSoundFx([clip], [-300, 0, 200], { clean: true, limiter: true });
    expect(s.view().tracks[0]!.clips[0]!.soundFx).toEqual({ eq: [-300, 0, 200], compressor: false, clean: true, deEss: false, reverb: false, limiter: true });
    expect(() => s.setClipSoundFx(clip, [0, 0, 5000])).toThrow(EditError);
    s.setClipSoundFx(clip, [0, 0, 0]);
    expect(s.view().tracks[0]!.clips[0]!.soundFx).toBeUndefined();
    expect(s.undo()).toBe("Clip sound");
  });

  it("keyframes picture effects", () => {
    const { s, clip } = withClip();
    s.setLevelKey(clip, "blur", 0, 800);
    s.setLevelKey(clip, "blur", S, 0);
    const c = () => s.view().tracks[0]!.clips[0]!;
    expect(c().effectKeys?.blur?.map((k) => k.value)).toEqual([800, 0]);
    expect(c().effectKeys?.glow).toBeUndefined();
    expect(() => s.setLevelKey(clip, "grain", 0, 1200)).toThrow(EditError);
    s.deleteLevelKey(clip, "blur");
    expect(c().effectKeys).toBeUndefined();
  });

  it("keyframes clip pan", () => {
    const { s, clip } = withClip();
    s.setLevelKey(clip, "pan", 0, -100);
    s.setLevelKey(clip, "pan", S, 100);
    expect(s.view().tracks[0]!.clips[0]!.panKeys?.map((k) => k.value)).toEqual([-100, 100]);
    expect(() => s.setLevelKey(clip, "pan", 0, 120)).toThrow(EditError);
    s.deleteLevelKey(clip, "pan");
    expect(s.view().tracks[0]!.clips[0]!.panKeys).toBeUndefined();
  });

  it("pastes chosen attributes from one clip onto another", () => {
    const { s, clip } = withClip();
    const v = s.view();
    const track = v.tracks[0]!.id;
    const [copy] = s.pasteClips([{ clip, track, start: 10 * S }]);
    s.setClipVolume(clip, -600);
    s.setClipOpacity(clip, 400);
    s.pasteAttributes(clip, [copy!], ["audio"]);
    const c = () => s.view().tracks[0]!.clips.find((x) => x.id === copy)!;
    expect(c().volumeMb).toBe(-600);
    expect(c().opacity).toBe(1000);
    expect(s.undo()).toBe("Paste attributes");
    expect(c().volumeMb).toBe(0);
    expect(() => s.pasteAttributes(clip, [copy!], ["smell" as never])).toThrow(/attribute/);
  });

  it("moves clips the magnetic way and ripple-deletes several", () => {
    const { s, clip, media } = withClip();
    const second = s.appendToTimeline(media);
    const track = s.view().tracks[0]!.id;
    expect(s.magneticMove(second, track, 2 * S)).toBe(0);
    const at = (id: string) => s.view().tracks[0]!.clips.find((c) => c.id === id)!.start;
    expect(at(clip)).toBe(10 * S);
    s.rippleDeleteClips([second]);
    expect(at(clip)).toBe(0);
    expect(s.undo()).toBe("Ripple delete");
  });

  it("lifts and extracts a timeline range", () => {
    const { s, media } = withClip();
    s.appendToTimeline(media);
    const clips = () => s.view().tracks[0]!.clips.map((c) => [c.start / S, c.duration / S]);
    expect(s.removeRange(8 * S, 12 * S, false)).toBe(2);
    expect(clips()).toEqual([[0, 8], [12, 8]]);
    expect(s.undo()).toBe("Lift");
    s.removeRange(8 * S, 12 * S, true);
    expect(clips()).toEqual([[0, 8], [8, 8]]);
    expect(s.undo()).toBe("Extract");
    expect(() => s.removeRange(5 * S, 5 * S, true)).toThrow(EditError);
  });

  it("colour-labels clips", () => {
    const { s, clip } = withClip();
    s.setClipLabel([clip], "cyan");
    expect(s.view().tracks[0]!.clips[0]!.label).toBe("cyan");
    expect(() => s.setClipLabel(clip, "plaid" as never)).toThrow(EditError);
    s.setClipLabel(clip, "");
    expect(s.view().tracks[0]!.clips[0]!.label).toBeUndefined();
    expect(s.undo()).toBe("Clip colour");
  });

  it("spotlights part of a clip on a darkened copy in one step", () => {
    const { s, clip } = withClip();
    const c = s.view().tracks[0]!.clips[0]!;
    const out = s.spotlightCopyAbove(clip, c.start, c.start + c.duration, { shape: "ellipse", x: 500, y: 500, width: 300, height: 400, feather: 100 }, 1500, "Spotlight");
    const copy = s.view().tracks.at(-1)!.clips[0]!;
    expect(copy.id).toBe(out.clip);
    expect(copy.mask).toMatchObject({ shape: "ellipse", invert: true, width: 300 });
    expect(copy.grade?.exposure).toBe(-1500);
    expect(() => s.spotlightCopyAbove(clip, c.start, c.start + c.duration, { shape: "ellipse", x: 500, y: 500, width: 300, height: 400, feather: 100 }, 0, "Spotlight")).toThrow(EditError);
    expect(s.undo()).toBe("Spotlight");
  });

  it("sets many transitions in one step", () => {
    const { s, media } = withClip();
    const b = s.appendToTimeline(media);
    const c = s.appendToTimeline(media);
    s.setTransitions([{ clip: b, length: S, kind: "black" }, { clip: c, length: S / 2, kind: "wipe-left" }]);
    const clips = s.view().tracks[0]!.clips;
    expect(clips.map((x) => [x.dissolve, x.dissolveKind ?? "cross"])).toEqual([[0, "cross"], [S, "black"], [S / 2, "wipe-left"]]);
    expect(() => s.setTransitions([{ clip: b, length: S, kind: "twirl" as never }])).toThrow(EditError);
    expect(s.undo()).toBe("Transitions");
  });

  it("sets several clip volumes in one step", () => {
    const { s, clip, media } = withClip();
    const second = s.appendToTimeline(media);
    s.setClipVolumes([{ clip, mb: -300 }, { clip: second, mb: 450 }], "Normalise loudness");
    expect(s.view().tracks[0]!.clips.map((c) => c.volumeMb)).toEqual([-300, 450]);
    expect(() => s.setClipVolumes([{ clip, mb: 99999 }], "x")).toThrow(EditError);
    expect(s.undo()).toBe("Normalise loudness");
    expect(s.view().tracks[0]!.clips.map((c) => c.volumeMb)).toEqual([0, 0]);
  });

  it("refuses edits after close", () => {
    const s = ProjectSession.create(factory);
    s.close();
    expect(() => s.addTrack("audio", "A1")).toThrow(/closed/);
  });
});

describe("compound clips", () => {
  it("folds clips, opens the sequence, adds a track inside and breaks apart", () => {
    const { s, media, clip } = withClip();
    const second = s.appendToTimeline(media);
    const comp = s.makeCompound([clip, second], "Intro");
    const root = s.view();
    expect(root.tracks[0]!.clips.map((c) => c.id)).toEqual([comp]);
    const seq = root.sequences![0]!;
    expect(seq.name).toBe("Intro");
    expect(root.media.find((m) => m.id === seq.media)!.fingerprint).toBe(`seq:${seq.id}`);

    s.openSequence(seq.id);
    const inside = s.view();
    expect(inside.focus).toEqual({ id: seq.id, name: "Intro", media: seq.media, path: [{ id: seq.id, name: "Intro" }] });
    expect(inside.tracks[0]!.clips.map((c) => c.id)).toEqual([clip, second]);
    expect(s.rootView().tracks[0]!.clips[0]!.id).toBe(comp);
    s.addTrack("video", "V2");
    expect(s.view().tracks).toHaveLength(2);
    expect(s.rootView().tracks).toHaveLength(1);

    s.closeSequence();
    expect(s.view().focus).toBeUndefined();
    const back = s.breakCompound(comp);
    expect(back).toHaveLength(2);
    expect(s.view().sequences).toBeUndefined();
  });

  it("closes a sequence that undo takes away", () => {
    const { s, clip } = withClip();
    s.makeCompound([clip], "One");
    s.openSequence(s.view().sequences![0]!.id);
    expect(s.view().focus).toBeDefined();
    s.undo();
    expect(s.view().focus).toBeUndefined();
    expect(s.view().tracks[0]!.clips[0]!.id).toBe(clip);
  });
});

describe("more timelines", () => {
  it("makes, opens, exports and deletes a second timeline", () => {
    const { s, media } = withClip();
    const seq = s.newTimeline("Vertical cut");
    const inside = s.view();
    expect(inside.focus?.id).toBe(seq);
    expect(inside.sequences!.find((x) => x.id === seq)!.timeline).toBe(true);
    expect(inside.tracks.map((t) => t.name)).toEqual(["V1", "A1"]);
    s.appendToTimeline(media);
    expect(s.view().tracks[0]!.clips).toHaveLength(1);
    expect(s.timelineView(seq).tracks[0]!.clips).toHaveLength(1);
    expect(s.timelineView(null).tracks[0]!.clips).toHaveLength(1);
    s.openTimeline(null);
    expect(s.view().focus).toBeUndefined();
    s.openTimeline(seq);
    s.deleteTimeline(seq);
    expect(s.view().focus).toBeUndefined();
    expect(s.view().sequences).toBeUndefined();
    expect(() => s.timelineView(seq)).toThrow(EditError);
  });
});
