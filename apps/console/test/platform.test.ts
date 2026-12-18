import { readFileSync, readdirSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import { describe, expect, it } from "vitest";
import type { Db } from "../src/db";
import { scrub, signatureOf } from "../src/diagnostics";
import { verifyBody } from "../src/sign";
import { daily, handle, type Deps } from "../src/worker";

function memoryDb(): Db {
  const db = new DatabaseSync(":memory:");
  const dir = new URL("../migrations/", import.meta.url);
  for (const f of readdirSync(dir).filter((n) => n.endsWith(".sql")).sort()) db.exec(readFileSync(new URL(f, dir), "utf8"));
  const p = (params: unknown[]) => params as (string | number | null)[];
  return {
    async run(sql, ...params) {
      db.prepare(sql).run(...p(params));
    },
    async all<T>(sql: string, ...params: unknown[]) {
      return db.prepare(sql).all(...p(params)) as T[];
    },
    async first<T>(sql: string, ...params: unknown[]) {
      return (db.prepare(sql).get(...p(params)) as T | undefined) ?? null;
    },
  };
}

const OWNER = { email: "owner@example.com", role: "owner" as const };
const MOD = { email: "mod@example.com", role: "moderator" as const };
const NOW = new Date("2026-12-19T10:00:00Z");

function setup(who: typeof OWNER | typeof MOD | null = OWNER, extra: Partial<Deps> = {}): Deps {
  return { db: memoryDb(), fetch: (async () => new Response("[]")) as unknown as typeof fetch, identify: async () => who, repo: "o/r", now: () => NOW, allowedOrigins: ["https://site.test"], ...extra };
}

// Test responses are read as loose JSON.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Res = Omit<Response, "json"> & { json(): Promise<any> };
const call = (deps: Deps, method: string, path: string, body?: unknown, headers: Record<string, string> = {}): Promise<Res> =>
  handle(new Request(`https://console.test${path}`, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) }), deps);

describe("flags and remote config", () => {
  it("serves flags per channel with kill switches and rollout share", async () => {
    const deps = setup();
    expect((await call(deps, "POST", "/api/flags", { key: "ai.captions", description: "Automatic captions", percent: 50 })).status).toBe(200);
    await call(deps, "POST", "/api/flags", { key: "ai.voiceover", channels: ["nightly"] });
    await call(deps, "POST", "/api/flags", { key: "export.av1", enabled: false });
    const stable = await (await call(deps, "GET", "/config/stable.json")).json();
    expect(stable.flags).toEqual({ "ai.captions": { on: true, percent: 50 }, "ai.voiceover": { on: false, percent: 100 }, "export.av1": { on: false, percent: 100 } });
    const nightly = await (await call(deps, "GET", "/config/nightly.json")).json();
    expect(nightly.flags["ai.voiceover"].on).toBe(true);
    // changing one field keeps the others
    await call(deps, "POST", "/api/flags", { key: "ai.captions", enabled: false });
    const f = (await (await call(deps, "GET", "/api/flags")).json()) as { key: string; percent: number; enabled: number; description: string }[];
    expect(f.find((x) => x.key === "ai.captions")).toMatchObject({ percent: 50, enabled: 0, description: "Automatic captions" });
  });

  it("refuses bad flag keys and values", async () => {
    const deps = setup();
    expect((await (await call(deps, "POST", "/api/flags", { key: "Bad Key" })).json()).error).toMatch(/lowercase/);
    expect((await call(deps, "POST", "/api/flags", { key: "a.b", percent: 101 })).status).toBe(400);
    expect((await call(deps, "POST", "/api/flags", { key: "a.b", channels: ["weekly"] })).status).toBe(400);
  });

  it("signs feeds when a key is set, and the signature verifies", async () => {
    const pair = (await crypto.subtle.generateKey({ name: "Ed25519" }, true, ["sign", "verify"])) as CryptoKeyPair;
    const secret = Buffer.from(await crypto.subtle.exportKey("pkcs8", pair.privateKey)).toString("base64");
    const pub = Buffer.from(await crypto.subtle.exportKey("raw", pair.publicKey)).toString("base64");
    const deps = setup(OWNER, { signingKey: secret });
    await call(deps, "POST", "/api/flags", { key: "ai.captions" });
    const res = await call(deps, "GET", "/config/stable.json");
    const sig = res.headers.get("X-Framewright-Signature")!;
    const text = await res.text();
    expect(await verifyBody(text, sig, pub)).toBe(true);
    expect(await verifyBody(text.replace("true", "false"), sig, pub)).toBe(false);
    expect((await call(setup(), "GET", "/config/stable.json")).headers.get("X-Framewright-Signature")).toBeNull();
  });

  it("shows in-app messages only while live and on their channels", async () => {
    const deps = setup();
    await call(deps, "POST", "/api/messages", { text: "Update fixes export on Intel drivers", level: "warning", channels: ["beta", "stable"], max_version: "0.2.0" });
    await call(deps, "POST", "/api/messages", { text: "Later news", starts_at: "2027-01-01T00:00:00Z" });
    const r = (await call(deps, "POST", "/api/messages", { text: "Ended", starts_at: "2026-12-01T00:00:00Z", ends_at: "2026-12-02T00:00:00Z" })).status;
    expect(r).toBe(201);
    const stable = await (await call(deps, "GET", "/config/stable.json")).json();
    expect(stable.messages).toEqual([{ id: 1, text: "Update fixes export on Intel drivers", level: "warning", maxVersion: "0.2.0" }]);
    expect((await (await call(deps, "GET", "/config/nightly.json")).json()).messages).toEqual([]);
    await call(deps, "POST", "/api/messages/1/hide");
    expect((await (await call(deps, "GET", "/config/stable.json")).json()).messages).toEqual([]);
  });
});

describe("model registry and assets", () => {
  it("lists only enabled models with allowed licences", async () => {
    const deps = setup();
    const ok = await call(deps, "POST", "/api/models", { id: "whisper-base", task: "captions", name: "Whisper base", licence: "MIT", url: "https://huggingface.co/x/y", bytes: 1000, sha256: "a".repeat(64), mirrors: ["https://mirror.example/y"], min_tier: "mid" });
    expect(ok.status).toBe(200);
    expect((await (await call(deps, "POST", "/api/models", { id: "rmbg", task: "matte", name: "RMBG", licence: "CC-BY-NC-4.0", url: "https://h.example" })).json()).error).toMatch(/licence/);
    expect((await call(deps, "POST", "/api/models", { id: "x1", task: "t", name: "n", licence: "MIT", url: "http://insecure.example" })).status).toBe(400);
    await call(deps, "POST", "/api/models", { id: "old", task: "t", name: "Old", licence: "MIT", url: "https://h.example", enabled: false });
    const feed = await (await call(deps, "GET", "/registry/models.json")).json();
    expect(feed.models).toEqual([{ id: "whisper-base", task: "captions", name: "Whisper base", version: "", bytes: 1000, sha256: "a".repeat(64), licence: "MIT", urls: ["https://huggingface.co/x/y", "https://mirror.example/y"], minTier: "mid" }]);
  });

  it("keeps an asset catalogue", async () => {
    const deps = setup();
    await call(deps, "POST", "/api/assets", { id: "whoosh-1", kind: "sfx", title: "Whoosh", tags: ["transition", "air"], licence: "CC0-1.0", url: "https://cdn.example/whoosh.wav" });
    const feed = await (await call(deps, "GET", "/registry/assets.json")).json();
    expect(feed.assets[0]).toMatchObject({ id: "whoosh-1", tags: ["transition", "air"], licence: "CC0-1.0" });
    expect((await call(deps, "DELETE", "/api/assets/whoosh-1")).status).toBe(204);
    expect((await (await call(deps, "GET", "/registry/assets.json")).json()).assets).toEqual([]);
  });
});

describe("website forms and moderation", () => {
  it("takes a review, publishes it only after approval, and deletes on request", async () => {
    const deps = setup(MOD);
    const origin = { Origin: "https://site.test" };
    const sent = await call(deps, "POST", "/api/public/submissions", { kind: "review", name: "Asha", role: "Teacher", text: "Cut my whole lecture series in it.", consent: true }, origin);
    expect(sent.status).toBe(201);
    expect(sent.headers.get("Access-Control-Allow-Origin")).toBe("https://site.test");
    expect((await (await call(deps, "GET", "/site/content.json")).json()).reviews).toEqual([]);
    expect((await call(deps, "POST", "/api/submissions/1", { state: "approved" })).status).toBe(200);
    const site = await (await call(deps, "GET", "/site/content.json")).json();
    expect(site.reviews).toEqual([{ name: "Asha", role: "Teacher", quote: "Cut my whole lecture series in it.", date: expect.stringMatching(/^\d{4}-\d{2}-\d{2}$/) }]);
    expect((await call(deps, "DELETE", "/api/submissions/1")).status).toBe(204);
    expect((await (await call(deps, "GET", "/site/content.json")).json()).reviews).toEqual([]);
  });

  it("needs consent, a link for showcases, and drops honeypot posts", async () => {
    const deps = setup();
    expect((await (await call(deps, "POST", "/api/public/submissions", { kind: "review", name: "A B", text: "Lovely editor here", consent: false })).json()).error).toMatch(/tick/);
    expect((await call(deps, "POST", "/api/public/submissions", { kind: "showcase", name: "A B", text: "My film about rain", consent: true })).status).toBe(400);
    expect((await call(deps, "POST", "/api/public/submissions", { kind: "review", name: "Bot", text: "spam spam spam", consent: true, website: "x" })).status).toBe(201);
    expect(await (await call(deps, "GET", "/api/submissions")).json()).toEqual([]);
  });

  it("limits each sender per day without storing the address", async () => {
    const deps = setup();
    const ip = { "CF-Connecting-IP": "203.0.113.9" };
    const msg = { name: "Ravi", email: "ravi@example.com", message: "Can schools use this for free?" };
    for (let i = 0; i < 5; i++) expect((await call(deps, "POST", "/api/public/contact", msg, ip)).status).toBe(201);
    expect((await call(deps, "POST", "/api/public/contact", msg, ip)).status).toBe(429);
    expect((await call(deps, "POST", "/api/public/contact", msg, { "CF-Connecting-IP": "198.51.100.1" })).status).toBe(201);
    const keys = await deps.db.all<{ key: string }>("SELECT key FROM rate");
    expect(keys.every((k) => !k.key.includes("203.0.113.9"))).toBe(true);
  });

  it("keeps an inbox moderators can work through", async () => {
    const deps = setup(MOD);
    await call(deps, "POST", "/api/public/contact", { name: "Ravi", email: "ravi@example.com", topic: "Press", message: "Writing an article about it." });
    expect((await call(deps, "POST", "/api/public/contact", { name: "Ravi", email: "not-an-email", message: "Hello there friend" })).status).toBe(400);
    const inbox = await (await call(deps, "GET", "/api/inbox")).json();
    expect(inbox[0]).toMatchObject({ topic: "Press", done: 0 });
    expect((await call(deps, "POST", "/api/inbox/1", { done: true })).status).toBe(200);
    expect((await call(deps, "GET", "/api/dashboard")).status).toBe(200);
  });

  it("lets moderators edit website text but not flags or models", async () => {
    const deps = setup(MOD);
    expect((await call(deps, "POST", "/api/content", { key: "announcement", value: { text: "First preview is out" } })).status).toBe(200);
    expect((await (await call(deps, "GET", "/site/content.json")).json()).announcement).toEqual({ text: "First preview is out" });
    expect((await call(deps, "POST", "/api/flags", { key: "a.b" })).status).toBe(403);
    expect((await call(deps, "POST", "/api/models", { id: "m1" })).status).toBe(403);
    expect((await call(deps, "POST", "/api/messages", { text: "hello" })).status).toBe(403);
  });
});

describe("opt-in diagnostics", () => {
  const crash = (over: Record<string, unknown> = {}) => ({
    version: "0.1.0",
    os: "Windows 11",
    gpu: "Intel(R) UHD Graphics",
    driver: "31.0.101.5186",
    tier: "mid",
    message: "TypeError: Cannot read properties of undefined (reading 'width')",
    stack: "at drawClip (https://app.test/assets/index-abc.js:1:2345)\nat C:\\Users\\shubh\\Videos\\wedding.mp4",
    ...over,
  });

  it("groups crashes by signature and strips paths", async () => {
    const deps = setup();
    expect((await call(deps, "POST", "/api/public/crash", crash())).status).toBe(201);
    await call(deps, "POST", "/api/public/crash", crash({ version: "0.1.1", stack: "at drawClip (https://app.test/assets/index-abc.js:9:99)\nat C:\\Users\\other\\Videos\\trip.mp4" }));
    const groups = await (await call(deps, "GET", "/api/crashes")).json();
    expect(groups).toHaveLength(1);
    expect(groups[0].count).toBe(2);
    expect(JSON.parse(groups[0].versions)).toEqual({ "0.1.0": 1, "0.1.1": 1 });
    expect(groups[0].sample).not.toMatch(/shubh|wedding/);
    expect(groups[0].sample).toContain("<path>");
  });

  it("reopens a fixed crash when it comes back in a new version", async () => {
    const deps = setup();
    const { signature } = await (await call(deps, "POST", "/api/public/crash", crash())).json();
    await call(deps, "POST", `/api/crashes/${signature}`, { state: "fixed" });
    await call(deps, "POST", "/api/public/crash", crash());
    expect((await (await call(deps, "GET", "/api/crashes")).json())[0].state).toBe("fixed");
    await call(deps, "POST", "/api/public/crash", crash({ version: "0.2.0" }));
    expect((await (await call(deps, "GET", "/api/crashes")).json())[0].state).toBe("open");
  });

  it("adds daily counters and refuses unknown metrics", async () => {
    const deps = setup();
    expect((await call(deps, "POST", "/api/public/usage", { version: "0.1.0", tier: "high", day: "2026-12-18", counts: { sessions: 2, exports: 3 } })).status).toBe(204);
    await call(deps, "POST", "/api/public/usage", { version: "0.1.0", tier: "mid", day: "2026-12-18", counts: { sessions: 1, exports: 1 } });
    expect((await call(deps, "POST", "/api/public/usage", { version: "0.1.0", tier: "mid", day: "2026-12-18", counts: { file_names: 1 } })).status).toBe(400);
    expect((await call(deps, "POST", "/api/public/usage", { version: "0.1.0", tier: "mid", day: "2025-01-01", counts: { sessions: 1 } })).status).toBe(400);
    const u = await (await call(deps, "GET", "/api/usage")).json();
    expect(u.byDay).toContainEqual({ day: "2026-12-18", metric: "exports", total: 4, reports: 2 });
    expect(u.tiers).toEqual(expect.arrayContaining([{ tier: "high", reports: 1 }, { tier: "mid", reports: 1 }]));
  });

  it("deletes old data in the daily clean-up", async () => {
    const deps = setup();
    await call(deps, "POST", "/api/public/crash", crash());
    await call(deps, "POST", "/api/public/usage", { version: "0.1.0", tier: "high", day: "2026-12-18", counts: { sessions: 1 } });
    await daily(deps.db, new Date("2027-04-01T00:00:00Z"));
    expect(await (await call(deps, "GET", "/api/crashes")).json()).toEqual([]);
    expect(await deps.db.all("SELECT * FROM usage")).toEqual([]);
    expect(await deps.db.all("SELECT * FROM rate")).toEqual([]);
  });

  it("scrubs paths, file URLs, emails and long numbers", () => {
    expect(scrub("at C:\\Users\\me\\a.mp4 and /home/me/b.mov and file:///x/y blob:https://a/b")).toBe("at <path> and <path> and <url> <url>");
    expect(scrub("mail me@site.com id 12345678")).toBe("mail <email> id <n>");
    expect(scrub("https://app.test/media/clip.mp4?token=1")).toBe("https://app.test/media/<file>");
  });

  it("gives the same signature when only line numbers change", async () => {
    expect(await signatureOf("E 12", "at f (a.js:1:2)\nat g (a.js:3:4)")).toBe(await signatureOf("E 99", "at f (a.js:7:8)\nat g (a.js:9:1)"));
  });
});
