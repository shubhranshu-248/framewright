// Runs the Console on your own computer with a throwaway SQLite database and
// you signed in as the owner, so the pages can be tried without Cloudflare.
//   node apps/console/scripts/dev-local.mjs [--demo] [--moderator]
// --demo fills it with example data. Open http://localhost:8788
import { register } from "node:module";
import { createServer } from "node:http";
import { readFileSync, readdirSync } from "node:fs";
import { extname, join } from "node:path";
import { DatabaseSync } from "node:sqlite";

register("./ts-resolve.mjs", import.meta.url);
const { handle } = await import("../src/worker.ts");

const root = new URL("..", import.meta.url).pathname;
const sqlite = new DatabaseSync(":memory:");
for (const f of readdirSync(join(root, "migrations")).filter((n) => n.endsWith(".sql")).sort()) sqlite.exec(readFileSync(join(root, "migrations", f), "utf8"));
const db = {
  async run(sql, ...p) {
    sqlite.prepare(sql).run(...p);
  },
  async all(sql, ...p) {
    return sqlite.prepare(sql).all(...p);
  },
  async first(sql, ...p) {
    return sqlite.prepare(sql).get(...p) ?? null;
  },
};

const who = process.argv.includes("--moderator") ? { email: "moderator@example.com", role: "moderator" } : { email: "owner@example.com", role: "owner" };
const TYPES = { ".html": "text/html; charset=utf-8", ".js": "text/javascript", ".css": "text/css", ".svg": "image/svg+xml", ".json": "application/json" };
const assets = async (req) => {
  let p = new URL(req.url).pathname;
  if (p === "/") p = "/index.html";
  try {
    return new Response(readFileSync(join(root, "public", p)), { headers: { "Content-Type": TYPES[extname(p)] ?? "application/octet-stream" } });
  } catch {
    return new Response("not found", { status: 404 });
  }
};
const offlineGithub = async () => Response.json([{ tag_name: "v0.1.0", published_at: "2026-12-18T00:00:00Z", prerelease: true, assets: [{ name: "Framewright_0.1.0_x64-setup.exe", download_count: 42 }] }]);
// CONFIG_SIGNING_KEY (from scripts/config-key.mjs) signs the feeds like the
// real Worker; ALLOWED_ORIGINS adds origins, such as the editor's preview.
const origins = ["http://localhost:4321", ...(process.env.ALLOWED_ORIGINS ?? "").split(",").map((s) => s.trim()).filter(Boolean)];
const deps = { db, fetch: offlineGithub, identify: async () => who, repo: "local/demo", assets, allowedOrigins: origins, signingKey: process.env.CONFIG_SIGNING_KEY || undefined };

const call = (method, path, body, headers = {}) => handle(new Request(`http://local${path}`, { method, headers, body: body && JSON.stringify(body) }), { ...deps, identify: async () => ({ email: "owner@example.com", role: "owner" }) });

if (process.argv.includes("--demo")) {
  await db.run("INSERT INTO releases (version, channel, rollout, notes, url, signature, sha256, size_bytes, published_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)", "0.1.0", "beta", 25, "First preview", "https://github.com/local/demo/releases/download/v0.1.0/setup.exe", "sig", "9f2c1e0b7a6d5c4b3a291807f6e5d4c3b2a1908f7e6d5c4b3a29180f7e6d5c4b", 19_874_112, "2026-12-18T00:00:00Z");
  await call("POST", "/api/flags", { key: "ai.captions", description: "Automatic captions", percent: 100 });
  await call("POST", "/api/flags", { key: "ai.voiceover", description: "AI voiceover from text", channels: ["nightly", "beta"], percent: 50 });
  await call("POST", "/api/flags", { key: "export.av1", description: "AV1 export", enabled: false });
  await call("POST", "/api/messages", { text: "Update 0.1.1 fixes export on Intel drivers 31.x.", level: "warning", max_version: "0.1.0" });
  await call("POST", "/api/models", { id: "whisper-base", task: "captions", name: "Whisper base", licence: "MIT", url: "https://huggingface.co/onnx-community/whisper-base_timestamped", bytes: 206_190_057, min_tier: "low" });
  await call("POST", "/api/models", { id: "birefnet-lite", task: "background", name: "BiRefNet lite", licence: "MIT", url: "https://huggingface.co/onnx-community/BiRefNet_lite-ONNX", bytes: 224_000_000, min_tier: "mid" });
  await call("POST", "/api/assets", { id: "whoosh-soft", kind: "sfx", title: "Soft whoosh", tags: ["transition", "air"], licence: "CC0-1.0", url: "https://example.com/whoosh.wav", bytes: 182_000 });
  await call("POST", "/api/public/submissions", { kind: "review", name: "Asha R.", role: "Teacher", text: "I cut a whole semester of lectures in it. Captions in Hindi just worked.", consent: true });
  await call("POST", "/api/public/submissions", { kind: "showcase", name: "Kabir", role: "YouTuber", url: "https://example.com/video", text: "Monsoon in Pune, a short film graded entirely in Framewright.", consent: true });
  await call("POST", "/api/public/contact", { name: "Ravi Menon", email: "ravi@example.com", topic: "Press", message: "I am writing about free video editors for a tech magazine. Could I ask a few questions?" });
  const crash = { version: "0.1.0", os: "Windows 11", gpu: "Intel(R) UHD Graphics", driver: "31.0.101.5186", tier: "mid", message: "TypeError: Cannot read properties of undefined (reading 'width')", stack: "at drawClip (https://app/assets/Timeline.js:1:2345)\nat paint (https://app/assets/Timeline.js:1:999)" };
  for (let i = 0; i < 7; i++) await call("POST", "/api/public/crash", crash, { "CF-Connecting-IP": `10.0.0.${i}` });
  await call("POST", "/api/public/crash", { ...crash, gpu: "NVIDIA GeForce RTX 4080 Laptop GPU", tier: "high", message: "RangeError: Invalid array length", stack: "at mixDown (https://app/assets/audio.js:1:77)" });
  for (let d = 1; d <= 6; d++) {
    const day = new Date(Date.now() - d * 86400000).toISOString().slice(0, 10);
    for (const [tier, n] of [["high", 3], ["mid", 5], ["low", 1]]) await call("POST", "/api/public/usage", { version: "0.1.0", tier, day, counts: { sessions: n + d, exports: n, projects_opened: n + 1, ai_runs: n * 2 } }, { "CF-Connecting-IP": `10.1.${d}.${n}` });
  }
}

createServer(async (req, res) => {
  const chunks = [];
  for await (const c of req) chunks.push(c);
  const body = chunks.length ? Buffer.concat(chunks) : undefined;
  const r = await handle(new Request(`http://localhost:8788${req.url}`, { method: req.method, headers: req.headers, body: ["GET", "HEAD"].includes(req.method) ? undefined : body }), deps);
  res.writeHead(r.status, Object.fromEntries(r.headers));
  res.end(Buffer.from(await r.arrayBuffer()));
}).listen(8788, () => console.log(`Console on http://localhost:8788 as ${who.role}`));
