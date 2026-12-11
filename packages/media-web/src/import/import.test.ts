import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { decideProxy, fingerprintMedia, probeMedia, UnsupportedMediaError, type ProbeResult } from "./index";

let hasFfmpeg = true;
try {
  execFileSync("ffmpeg", ["-version"], { stdio: "ignore" });
} catch {
  hasFfmpeg = false;
}

const dir = mkdtempSync(join(tmpdir(), "fw-import-"));
const clip = (name: string) => new Blob([readFileSync(join(dir, name))]);

function make(name: string, args: string[]) {
  execFileSync("ffmpeg", ["-y", "-hide_banner", "-loglevel", "error", ...args, join(dir, name)]);
}

beforeAll(() => {
  if (!hasFfmpeg) return;
  make("hd.mp4", [
    "-f", "lavfi", "-i", "testsrc2=size=1920x1080:rate=30", "-f", "lavfi", "-i", "sine=frequency=1000:sample_rate=48000",
    "-t", "2", "-c:v", "libx264", "-preset", "veryfast", "-pix_fmt", "yuv420p", "-c:a", "aac", "-shortest",
  ]);
  make("uhd60.mp4", [
    "-f", "lavfi", "-i", "testsrc2=size=3840x2160:rate=60", "-t", "1", "-c:v", "libx264", "-preset", "ultrafast", "-pix_fmt", "yuv420p",
  ]);
  make("voice.wav", ["-f", "lavfi", "-i", "sine=frequency=440:sample_rate=44100", "-t", "1.5"]);
}, 60_000);

afterAll(() => rmSync(dir, { recursive: true, force: true }));

describe.skipIf(!hasFfmpeg)("probeMedia", () => {
  it("reads video and audio facts from the headers", async () => {
    const p = await probeMedia(clip("hd.mp4"), "hd.mp4");
    expect(p.durationSecs).toBeCloseTo(2, 1);
    expect(p.video).toMatchObject({ codec: "avc", width: 1920, height: 1080, constantFrameRate: true });
    expect(p.video!.fps).toBeCloseTo(30, 3);
    expect(p.video!.codecString).toMatch(/^avc1\./);
    expect(p.audio).toMatchObject({ codec: "aac", sampleRate: 48000 });
  });

  it("handles audio-only files", async () => {
    const p = await probeMedia(clip("voice.wav"), "voice.wav");
    expect(p.video).toBeNull();
    expect(p.audio).toMatchObject({ sampleRate: 44100, channels: 1 });
    expect(p.durationSecs).toBeCloseTo(1.5, 2);
  });

  it("rejects files that are not media", async () => {
    await expect(probeMedia(new Blob(["just some notes"]), "notes.txt")).rejects.toBeInstanceOf(UnsupportedMediaError);
  });
});

describe.skipIf(!hasFfmpeg)("fingerprintMedia", () => {
  it("is stable for the same bytes and changes when the file changes", async () => {
    const a = await fingerprintMedia(clip("hd.mp4"));
    expect(await fingerprintMedia(clip("hd.mp4"))).toBe(a);
    expect(a).toMatch(/^v1:[0-9a-f]{64}$/);
    expect(await fingerprintMedia(clip("uhd60.mp4"))).not.toBe(a);
  });

  it("covers the end of large files, not just the start", async () => {
    const big = new Uint8Array(3 * 1024 * 1024);
    const other = big.slice();
    other[other.length - 1] = 1;
    expect(await fingerprintMedia(new Blob([big]))).not.toBe(await fingerprintMedia(new Blob([other])));
  });
});

describe("decideProxy", () => {
  const base: ProbeResult = {
    name: "x.mp4", bytes: 1, mimeType: "video/mp4", durationSecs: 10, audio: null,
    video: { codec: "avc", codecString: "avc1.640028", width: 1920, height: 1080, fps: 30, constantFrameRate: true, rotation: 0, hdr: false, canDecode: true },
  };
  const withVideo = (v: Partial<NonNullable<ProbeResult["video"]>>): ProbeResult => ({ ...base, video: { ...base.video!, ...v } });

  it("edits 1080p30 originals directly on mid tier", () => {
    expect(decideProxy(base, "mid")).toEqual({ proxy: false, reasons: [], height: 1080 });
  });

  it("proxies 4K on mid tier but not on high tier", () => {
    const uhd = withVideo({ width: 3840, height: 2160 });
    expect(decideProxy(uhd, "mid")).toMatchObject({ proxy: true, reasons: ["above-tier-resolution"], height: 1080 });
    expect(decideProxy(uhd, "high").proxy).toBe(false);
  });

  it("proxies anything the browser cannot decode and variable frame rate footage", () => {
    expect(decideProxy(withVideo({ canDecode: false }), "high").reasons).toContain("cannot-decode");
    expect(decideProxy(withVideo({ constantFrameRate: false }), "high").reasons).toContain("variable-frame-rate");
  });

  it("never proxies audio-only files", () => {
    expect(decideProxy({ ...base, video: null }, "phone").proxy).toBe(false);
  });
});
