import { describe, expect, it } from "vitest";
import { FLICKS_PER_SECOND as S, type ProjectView } from "@framewright/engine-wasm";
import { pathUrl, toFcpXml, xmlRate, xmlText } from "./fcpxml";

const clip = (o: Record<string, unknown>) => ({ dissolve: 0, sourceIn: 0, ...o });
const view = {
  name: "Trip & <friends>",
  fpsNum: 25,
  fpsDen: 1,
  width: 1920,
  height: 1080,
  sampleRate: 48000,
  media: [
    { id: "a", name: "beach day.mp4", duration: 20 * S, hasVideo: true, hasAudio: true },
    { id: "b", name: "b.mp4", duration: 10 * S, hasVideo: true, hasAudio: false },
    { id: "w", name: "music.wav", duration: 30 * S, hasVideo: false, hasAudio: true },
  ],
  markers: [{ id: "m1", at: 2 * S, name: "Intro" }],
  tracks: [
    { id: "v2", kind: "video", name: "V2", clips: [clip({ id: "t", media: "", start: 0, duration: S, title: { text: "Hello" } })] },
    {
      id: "v1",
      kind: "video",
      name: "V1",
      clips: [
        clip({ id: "c2", media: "b", start: 4 * S, duration: 2 * S, sourceIn: 1 * S, speed: 2000, dissolve: S / 5 }),
        clip({ id: "c1", media: "a", start: 0, duration: 4 * S, sourceIn: 5 * S }),
        clip({ id: "c3", media: "a", start: 8 * S, duration: 2 * S, sourceIn: 3 * S, reversed: true }),
      ],
    },
    { id: "a1", kind: "audio", name: "A1", muted: true, clips: [clip({ id: "s", media: "w", start: S, duration: 3 * S })] },
  ],
} as unknown as ProjectView;

function parse(xml: string): Document {
  const doc = new DOMParser().parseFromString(xml, "application/xml");
  expect(doc.querySelector("parsererror")).toBeNull();
  return doc;
}

const num = (el: Element, tag: string) => Number(el.querySelector(`:scope > ${tag}`)!.textContent);

describe("FCP 7 XML", () => {
  it("escapes text, writes the rate and file URLs", () => {
    expect(xmlText(`a<b>&"c'`)).toBe("a&lt;b&gt;&amp;&quot;c&apos;");
    expect(xmlRate({ fpsNum: 30000, fpsDen: 1001 })).toBe("<rate><timebase>30</timebase><ntsc>TRUE</ntsc></rate>");
    expect(xmlRate({ fpsNum: 25, fpsDen: 1 })).toBe("<rate><timebase>25</timebase><ntsc>FALSE</ntsc></rate>");
    expect(pathUrl("beach day.mp4")).toBe("file://localhost/beach%20day.mp4");
  });

  it("writes a well-formed sequence with every media clip in place", () => {
    const doc = parse(toFcpXml(view));
    const seq = doc.querySelector("sequence")!;
    expect(seq.querySelector(":scope > name")!.textContent).toBe("Trip & <friends>");
    expect(num(seq, "duration")).toBe(250);
    const vTracks = doc.querySelectorAll("media > video > track");
    // V1 first (bottom), then V2, whose only clip is a title and is left out.
    expect(vTracks).toHaveLength(2);
    const v1 = [...vTracks[0]!.querySelectorAll(":scope > clipitem")];
    expect(vTracks[1]!.querySelectorAll("clipitem")).toHaveLength(0);
    expect(v1.map((c) => [num(c, "start"), num(c, "end"), num(c, "in"), num(c, "out")])).toEqual([
      [0, 100, 125, 225],
      // 2x speed: source 1 s = 25 frames, counted in retimed frames as 12.5 -> 13.
      [100, 150, 13, 63],
      // Reversed: real media span is 20 - 3 - 2 = 15 s.
      [200, 250, 375, 425],
    ]);
    for (const c of v1) expect(num(c, "out") - num(c, "in")).toBe(num(c, "end") - num(c, "start"));
  });

  it("carries dissolves, speed, reverse, markers and track switches", () => {
    const doc = parse(toFcpXml(view));
    const tr = doc.querySelector("media > video > track > transitionitem")!;
    expect([num(tr, "start"), num(tr, "end")]).toEqual([100, 105]);
    expect(tr.querySelector("effect > name")!.textContent).toBe("Cross Dissolve");
    const items = [...doc.querySelectorAll("media > video > track")[0]!.querySelectorAll(":scope > clipitem")];
    expect(items[0]!.querySelector("filter")).toBeNull();
    const p = (c: Element, id: string) => [...c.querySelectorAll("parameter")].find((x) => x.querySelector("parameterid")!.textContent === id)!.querySelector("value")!.textContent;
    expect(p(items[1]!, "speed")).toBe("200");
    expect(p(items[1]!, "reverse")).toBe("FALSE");
    expect(p(items[2]!, "speed")).toBe("100");
    expect(p(items[2]!, "reverse")).toBe("TRUE");
    const marker = doc.querySelector("sequence > marker")!;
    expect(marker.querySelector("name")!.textContent).toBe("Intro");
    expect(num(marker, "in")).toBe(50);
    // Linked sound of V1 (only clips whose media has sound), then the muted A1.
    const aTracks = doc.querySelectorAll("media > audio > track");
    expect(aTracks).toHaveLength(2);
    expect(aTracks[0]!.querySelectorAll(":scope > clipitem")).toHaveLength(2);
    expect(aTracks[1]!.querySelector(":scope > enabled")!.textContent).toBe("FALSE");
  });

  it("writes each file once and refers back to it after", () => {
    const doc = parse(toFcpXml(view));
    const full = [...doc.querySelectorAll("file")].filter((f) => f.querySelector("pathurl"));
    expect(full.map((f) => f.getAttribute("id")).sort()).toEqual(["file-a", "file-b", "file-w"]);
    expect(doc.querySelectorAll('file[id="file-a"]').length).toBeGreaterThan(1);
  });
});
