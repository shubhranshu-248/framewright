import { createRequire } from "node:module";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { FLICKS_PER_SECOND as S, ProjectSession, factoryFrom } from "@framewright/engine-wasm";
import { MemoryDir } from "@framewright/storage";
import { App } from "../App";
import { closeProject, projectId, restoreSnapshot, startFresh, startProject, useProject } from "./project";

// Node build of the real engine (scripts/build-wasm.sh).
const wasm = createRequire(import.meta.url)("../../../../packages/engine-wasm/pkg-node/fw_wasm.js");
const factory = factoryFrom(wasm.Project);
const loadFactory = async () => factory;
const wait = (ms: number) => act(() => new Promise<void>((r) => setTimeout(r, ms)));

afterEach(async () => {
  cleanup();
  await closeProject();
});

function session() {
  const s = useProject.getState().session;
  if (!s) throw new Error("no session");
  return s;
}

const clipMedia = { name: "beach.mp4", fingerprint: "v1:01", duration: 4 * S, hasVideo: true, hasAudio: true };

describe("project startup, autosave and recovery", () => {
  it("opens an empty project on first run and autosaves edits", async () => {
    const dir = new MemoryDir();
    await startProject({ loadFactory, openDir: async () => dir, autosaveMs: 5 });
    expect(useProject.getState().status).toBe("ready");
    session().addMedia(clipMedia);
    await wait(30);
    const saved = (await dir.list()).filter((n) => n.startsWith("autosave-"));
    expect(saved.length).toBeGreaterThan(0);
  });

  it("reopens the last project after a clean close", async () => {
    const dir = new MemoryDir();
    await startProject({ loadFactory, openDir: async () => dir, autosaveMs: 5 });
    session().addMedia(clipMedia);
    await closeProject();
    await startProject({ loadFactory, openDir: async () => dir, autosaveMs: 5 });
    expect(useProject.getState().status).toBe("ready");
    expect(session().view().media.map((m) => m.name)).toEqual(["beach.mp4"]);
  });

  it("after a crash, asks first; restore brings the work back", async () => {
    const dir = new MemoryDir();
    const old = ProjectSession.create(factory);
    old.addMedia(clipMedia);
    await dir.write("autosave-00000001.fwbin", old.toBytes());
    await dir.write("session.lock", new Uint8Array([1]));

    await startProject({ loadFactory, openDir: async () => dir });
    expect(useProject.getState().status).toBe("recovery");
    expect(useProject.getState().session).toBeNull();

    restoreSnapshot(0);
    expect(useProject.getState().status).toBe("ready");
    expect(session().view().media).toHaveLength(1);
    expect(useProject.getState().notice).toBe("Restored from autosave");
  });

  it("after a crash, start fresh opens an empty project beside the crashed one", async () => {
    const dirs = new Map<string, MemoryDir>();
    const openDir = async (id: string) => dirs.get(id) ?? dirs.set(id, new MemoryDir()).get(id)!;
    const dir = await openDir("current");
    const old = ProjectSession.create(factory);
    old.addMedia(clipMedia);
    await dir.write("autosave-00000001.fwbin", old.toBytes());
    await dir.write("session.lock", new Uint8Array([1]));
    await startProject({ loadFactory, openDir });
    await startFresh();
    expect(session().view().media).toHaveLength(0);
    expect(projectId()).not.toBe("current");
    // The crashed project's save is still there to open from Projects.
    expect(await dir.read("autosave-00000001.fwbin")).not.toBeNull();
  });

  it("opens the save before a damaged newest autosave", async () => {
    const dir = new MemoryDir();
    const good = ProjectSession.create(factory);
    good.addMedia(clipMedia);
    await dir.write("autosave-00000001.fwbin", good.toBytes());
    await dir.write("autosave-00000002.fwbin", new Uint8Array([70, 87, 80, 74, 1, 2, 3]));
    await startProject({ loadFactory, openDir: async () => dir });
    expect(useProject.getState().status).toBe("ready");
    expect(session().view().media).toHaveLength(1);
    expect(useProject.getState().notice).toMatch(/damaged/);
  });
});

describe("edit page", () => {
  // Renders the whole app; the Windows runner can take over 5 s now that it mounts many panels.
  it("lists media, adds it to the timeline on double-click, and undoes with Ctrl+Z", async () => {
    await startProject({ loadFactory, openDir: async () => new MemoryDir() });
    render(<App />);
    act(() => {
      session().addMedia(clipMedia);
    });
    // The Edit page loads lazily, and its first import on a cold Windows CI
    // runner now takes over 5 s (it pulls in every Edit panel).
    const item = await screen.findByRole("button", { name: /beach\.mp4/ }, { timeout: 15_000 });
    expect(item.textContent).toContain("0:04");

    fireEvent.doubleClick(item);
    expect(session().view().tracks[0]?.clips).toHaveLength(1);
    expect(screen.getByLabelText("Timeline").textContent).toContain("beach.mp4");

    fireEvent.keyDown(window, { key: "z", ctrlKey: true });
    expect(session().view().tracks[0]?.clips ?? []).toHaveLength(0);
    expect(screen.getByRole("status").textContent).toMatch(/^Undo/);
  }, 20_000);

  it("shows the recovery banner with both choices", async () => {
    const dir = new MemoryDir();
    await dir.write("autosave-00000001.fwbin", ProjectSession.create(factory).toBytes());
    await dir.write("session.lock", new Uint8Array([1]));
    await startProject({ loadFactory, openDir: async () => dir });
    render(<App />);
    expect(screen.getByRole("alertdialog").textContent).toContain("did not close properly");
    fireEvent.click(screen.getByRole("button", { name: "Restore my work" }));
    expect(screen.queryByRole("alertdialog")).toBeNull();
  });
});
