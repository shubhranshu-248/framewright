import { readFileSync, readdirSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import { beforeEach, describe, expect, it } from "vitest";
import { identify, resetKeyCache, roleOf } from "../src/access";
import type { Db } from "../src/db";
import { compareVersions } from "../src/releases";
import { handle, type Deps } from "../src/worker";

export function memoryDb(): Db {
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

const ghRelease = (tag: string) => ({
  tag_name: tag,
  name: tag,
  body: `Notes for ${tag}`,
  published_at: "2026-12-12T00:00:00Z",
  draft: false,
  prerelease: true,
  assets: [
    { name: `Framewright_${tag}_x64-setup.exe`, browser_download_url: `https://github.com/o/r/releases/download/${tag}/setup.exe`, size: 12_345_678, download_count: 7, digest: "sha256:abc123" },
    { name: `Framewright_${tag}_x64-setup.exe.sig`, browser_download_url: `https://github.com/o/r/releases/download/${tag}/setup.exe.sig`, size: 400, download_count: 0 },
  ],
});

function fakeGithub(): typeof fetch {
  return (async (input: RequestInfo | URL) => {
    const u = String(input);
    const tag = /releases\/tags\/(.+)$/.exec(u)?.[1];
    if (tag) return tag.startsWith("v9") ? new Response("", { status: 404 }) : Response.json(ghRelease(decodeURIComponent(tag)));
    if (u.endsWith(".sig")) return new Response("dW50cnVzdGVkIGNvbW1lbnQ=\n");
    if (/\/releases\?/.test(u)) return Response.json([ghRelease("v0.1.0")]);
    return new Response("", { status: 404 });
  }) as typeof fetch;
}

function setup(who: typeof OWNER | typeof MOD | null = OWNER): Deps {
  return { db: memoryDb(), fetch: fakeGithub(), identify: async () => who, repo: "o/r" };
}

const call = (deps: Deps, method: string, path: string, body?: unknown) =>
  handle(new Request(`https://console.test${path}`, { method, body: body === undefined ? undefined : JSON.stringify(body) }), deps);

describe("releases and the update feed", () => {
  it("imports a GitHub release as Nightly and serves it on the Nightly feed only", async () => {
    const deps = setup();
    const r = await call(deps, "POST", "/api/releases/import", { tag: "v0.1.0" });
    expect(r.status).toBe(201);
    expect(await r.json()).toMatchObject({ version: "0.1.0", channel: "nightly", rollout: 100, sha256: "abc123", size_bytes: 12_345_678 });
    const nightly = await call(deps, "GET", "/feed/nightly.json");
    expect(await nightly.json()).toMatchObject({
      version: "0.1.0",
      platforms: { "windows-x86_64": { signature: "dW50cnVzdGVkIGNvbW1lbnQ=", url: expect.stringContaining("setup.exe") } },
    });
    const empty = await call(deps, "GET", "/feed/stable.json");
    expect(empty.status).toBe(204);
    expect(empty.headers.get("Access-Control-Allow-Origin")).toBe("*");
  });

  it("promotes, stages, pauses and falls back to the previous live release", async () => {
    const deps = setup();
    await call(deps, "POST", "/api/releases/import", { tag: "v0.1.0" });
    await call(deps, "POST", "/api/releases/0.1.0/channel", { channel: "stable" });
    await call(deps, "POST", "/api/releases/import", { tag: "v0.2.0" });
    await call(deps, "POST", "/api/releases/0.2.0/channel", { channel: "beta" });
    await call(deps, "POST", "/api/releases/0.2.0/rollout", { rollout: 25 });

    // Beta takes the newest beta-or-stable release; Stable still gets 0.1.0.
    expect(await (await call(deps, "GET", "/feed/beta.json")).json()).toMatchObject({ version: "0.2.0", framewright: { rollout: 25, channel: "beta" } });
    expect(await (await call(deps, "GET", "/feed/stable.json")).json()).toMatchObject({ version: "0.1.0" });

    await call(deps, "POST", "/api/releases/0.2.0/pause");
    expect(await (await call(deps, "GET", "/feed/beta.json")).json()).toMatchObject({ version: "0.1.0" });
    await call(deps, "POST", "/api/releases/0.2.0/resume");
    expect(await (await call(deps, "GET", "/feed/nightly.json")).json()).toMatchObject({ version: "0.2.0" });

    const log = (await (await call(deps, "GET", "/api/audit")).json()) as { action: string; actor: string }[];
    expect(log.map((l) => l.action)).toEqual(["release.resume", "release.pause", "release.rollout", "release.channel", "release.add", "release.channel", "release.add"]);
    expect(log.every((l) => l.actor === OWNER.email)).toBe(true);
  });

  it("refuses bad input with a plain message", async () => {
    const deps = setup();
    await call(deps, "POST", "/api/releases/import", { tag: "v0.1.0" });
    expect((await call(deps, "POST", "/api/releases/import", { tag: "v0.1.0" })).status).toBe(409);
    expect((await call(deps, "POST", "/api/releases/import", { tag: "v9.0.0" })).status).toBe(404);
    const bad = await call(deps, "POST", "/api/releases/0.1.0/rollout", { rollout: 150 });
    expect(bad.status).toBe(400);
    expect(await bad.json()).toEqual({ error: "rollout must be a whole number from 0 to 100" });
    expect((await call(deps, "POST", "/api/releases/0.1.0/channel", { channel: "canary" })).status).toBe(400);
    expect((await call(deps, "POST", "/api/releases/3.0.0/pause")).status).toBe(404);
  });

  it("needs a signed-in owner for changes; moderators can only look", async () => {
    expect((await call(setup(null), "GET", "/api/releases")).status).toBe(401);
    const mod = setup(MOD);
    expect((await call(mod, "GET", "/api/releases")).status).toBe(200);
    expect((await call(mod, "POST", "/api/releases/import", { tag: "v0.1.0" })).status).toBe(403);
  });

  it("dashboard counts installer downloads from GitHub", async () => {
    const d = (await (await call(setup(), "GET", "/api/dashboard")).json()) as { downloads: { tag: string; downloads: number }[] };
    expect(d.downloads).toEqual([{ tag: "v0.1.0", published: "2026-12-12T00:00:00Z", prerelease: true, downloads: 7 }]);
  });

  it("orders versions like semver", () => {
    expect(["0.10.0", "0.2.0", "0.2.0-beta.1", "1.0.0"].sort(compareVersions)).toEqual(["0.2.0-beta.1", "0.2.0", "0.10.0", "1.0.0"]);
  });
});

describe("Cloudflare Access check", () => {
  const env = { ACCESS_TEAM_DOMAIN: "team.cloudflareaccess.com", ACCESS_AUD: "aud123", OWNER_EMAILS: "Owner@Example.com", MODERATOR_EMAILS: "mod@example.com" };
  let pair: CryptoKeyPair;
  let certs: typeof fetch;

  const b64 = (b: ArrayBuffer | Uint8Array) => Buffer.from(b instanceof Uint8Array ? b : new Uint8Array(b)).toString("base64url");
  async function token(payload: Record<string, unknown>, kid = "k1", key = pair.privateKey): Promise<string> {
    const h = b64(new TextEncoder().encode(JSON.stringify({ alg: "RS256", kid })));
    const p = b64(new TextEncoder().encode(JSON.stringify(payload)));
    const sig = await crypto.subtle.sign("RSASSA-PKCS1-v1_5", key, new TextEncoder().encode(`${h}.${p}`));
    return `${h}.${p}.${b64(sig)}`;
  }
  const req = (t?: string) => new Request("https://console.test/api/me", { headers: t ? { "Cf-Access-Jwt-Assertion": t } : {} });
  const now = Date.UTC(2026, 11, 12);
  const good = { aud: ["aud123"], iss: "https://team.cloudflareaccess.com", exp: now / 1000 + 600, email: "owner@example.com" };

  beforeEach(async () => {
    resetKeyCache();
    pair = (await crypto.subtle.generateKey(
      { name: "RSASSA-PKCS1-v1_5", modulusLength: 2048, publicExponent: new Uint8Array([1, 0, 1]), hash: "SHA-256" },
      true,
      ["sign", "verify"],
    )) as CryptoKeyPair;
    const jwk = { ...(await crypto.subtle.exportKey("jwk", pair.publicKey)), kid: "k1" };
    certs = (async () => Response.json({ keys: [jwk] })) as typeof fetch;
  });

  it("accepts a valid token from a listed owner", async () => {
    expect(await identify(req(await token(good)), env, certs, now)).toEqual({ email: "owner@example.com", role: "owner" });
  });

  it("refuses missing, expired, wrong-audience, wrong-issuer, unknown-key and unlisted tokens", async () => {
    expect(await identify(req(), env, certs, now)).toBeNull();
    expect(await identify(req(await token({ ...good, exp: now / 1000 - 1 })), env, certs, now)).toBeNull();
    expect(await identify(req(await token({ ...good, aud: ["other"] })), env, certs, now)).toBeNull();
    expect(await identify(req(await token({ ...good, iss: "https://evil.cloudflareaccess.com" })), env, certs, now)).toBeNull();
    expect(await identify(req(await token(good, "k2")), env, certs, now)).toBeNull();
    expect(await identify(req(await token({ ...good, email: "stranger@example.com" })), env, certs, now)).toBeNull();
  });

  it("refuses a token signed by another key", async () => {
    const other = (await crypto.subtle.generateKey(
      { name: "RSASSA-PKCS1-v1_5", modulusLength: 2048, publicExponent: new Uint8Array([1, 0, 1]), hash: "SHA-256" },
      true,
      ["sign", "verify"],
    )) as CryptoKeyPair;
    expect(await identify(req(await token(good, "k1", other.privateKey)), env, certs, now)).toBeNull();
  });

  it("maps emails to roles, ignoring case", () => {
    expect(roleOf("OWNER@example.com", env)).toBe("owner");
    expect(roleOf("mod@example.com", env)).toBe("moderator");
    expect(roleOf("x@example.com", env)).toBeNull();
  });
});
