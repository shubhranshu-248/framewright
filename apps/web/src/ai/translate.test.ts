import { describe, expect, it } from "vitest";
import { MtCancelledError, setMtWorkerFactory, translateTexts } from "./translate";
import type { MtMessage, MtRequest } from "./translate-protocol";
import { mtRoute } from "./translate-models";

function fake(reply: (req: MtRequest, send: (m: MtMessage) => void) => void) {
  const w = {
    onmessage: null as ((e: MessageEvent<MtMessage>) => void) | null,
    onerror: null,
    terminated: false,
    terminate() {
      w.terminated = true;
    },
    postMessage(req: MtRequest) {
      reply(req, (m) => queueMicrotask(() => w.onmessage?.({ data: m } as MessageEvent<MtMessage>)));
    },
  };
  return w;
}

describe("translateTexts", () => {
  it("returns one translation per text and reports progress", async () => {
    setMtWorkerFactory(() => fake((req, send) => {
      send({ type: "loading", step: 0, loaded: 5, total: 10 });
      send({ type: "progress", done: req.texts.length, total: req.texts.length });
      send({ type: "done", texts: req.texts.map((t) => t.toUpperCase()) });
    }));
    const seen: string[] = [];
    const out = await translateTexts({ route: mtRoute("en", "de")!, texts: ["a", "b"] }, (p) => seen.push(p.stage));
    expect(out).toEqual(["A", "B"]);
    expect(seen).toEqual(["loading", "translating"]);
  });
  it("refuses an incomplete answer", async () => {
    setMtWorkerFactory(() => fake((_req, send) => send({ type: "done", texts: ["x"] })));
    await expect(translateTexts({ route: mtRoute("en", "de")!, texts: ["a", "b"] })).rejects.toThrow(/incomplete/);
  });
  it("cancels by ending the worker", async () => {
    const w = fake(() => {});
    setMtWorkerFactory(() => w);
    const ctrl = new AbortController();
    const p = translateTexts({ route: mtRoute("en", "de")!, texts: ["a"] }, undefined, ctrl.signal);
    ctrl.abort();
    await expect(p).rejects.toBeInstanceOf(MtCancelledError);
    expect(w.terminated).toBe(true);
  });
});
