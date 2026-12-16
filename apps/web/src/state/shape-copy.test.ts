import { createRequire } from "node:module";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { FLICKS_PER_SECOND as S, IDENTITY_TRANSFORM, factoryFrom } from "@framewright/engine-wasm";
import { MemoryDir } from "@framewright/storage";
import { FIRST_PROJECT, closeProject, projectId, startProject, useProject } from "./project";
import { openProject, setProjectStorage } from "./projects";
import { SHAPE_SIZE } from "./shape";
import { copyInShape, otherShapes, shapeTargets } from "./shape-copy";

const wasm = createRequire(import.meta.url)("../../../../packages/engine-wasm/pkg-node/fw_wasm.js");
const factory = factoryFrom(wasm.Project);
const dirs = new Map<string, MemoryDir>();

function session() {
  const s = useProject.getState().session;
  if (!s) throw new Error("no session");
  return s;
}

beforeEach(async () => {
  localStorage.clear();
  dirs.clear();
  setProjectStorage({ templates: async () => new MemoryDir(), removeDir: async () => {} });
  await startProject({
    loadFactory: async () => factory,
    openDir: async (id) => {
      if (!dirs.has(id)) dirs.set(id, new MemoryDir());
      return dirs.get(id)!;
    },
    autosaveMs: 5,
  });
});

afterEach(async () => {
  await closeProject();
});

function build() {
  const s = session();
  s.setSettings({ ...s.view(), name: "Vlog" });
  const cam = s.addMedia({ name: "cam.mp4", fingerprint: "v1:cam", duration: 10 * S, hasVideo: true, hasAudio: true });
  const song = s.addMedia({ name: "song.mp3", fingerprint: "v1:song", duration: 10 * S, hasVideo: false, hasAudio: true });
  const a = s.appendToTimeline(cam);
  const b = s.appendToTimeline(cam);
  s.setClipTransform(b, { ...IDENTITY_TRANSFORM, scale: 400, x: 300 });
  s.appendToTimeline(song, "audio");
  const title = s.addTitle("Hi", 0, 2 * S);
  return { a, b, title };
}

describe("copy in another shape", () => {
  it("offers the other shapes", () => {
    expect(otherShapes({ width: 1920, height: 1080 })).toEqual(["9:16", "1:1"]);
    expect(otherShapes({ width: 1080, height: 1920 })).toEqual(["1:1", "16:9"]);
  });

  it("refits only picture clips the editor left alone", () => {
    const { a } = build();
    const { targets, kept } = shapeTargets(session().rootView());
    expect(targets.map((t) => t.clip.id)).toEqual([a]);
    expect(kept).toBe(1);
  });

  it("makes a vertical copy with a blurred fill and leaves the original as it was", async () => {
    const { a, b } = build();
    const n = await copyInShape("9:16", "blur");
    expect(n).toBe(1);
    expect(projectId()).not.toBe(FIRST_PROJECT);
    const v = session().rootView();
    expect([v.width, v.height]).toEqual([SHAPE_SIZE["9:16"].width, SHAPE_SIZE["9:16"].height]);
    expect(v.name).toBe("Vlog (9:16)");
    const clips = v.tracks.flatMap((t) => t.clips);
    expect(clips.find((c) => c.id === a)?.blurFill).toBe(true);
    expect(clips.find((c) => c.id === b)?.blurFill).toBeFalsy();
    expect(useProject.getState().notice).toMatch(/1 clip refitted; 1 you had moved/);
    await openProject(FIRST_PROJECT);
    const o = session().rootView();
    expect([o.width, o.height, o.name]).toEqual([1920, 1080, "Vlog"]);
    expect(o.tracks.flatMap((t) => t.clips).some((c) => c.blurFill)).toBe(false);
  });
});
