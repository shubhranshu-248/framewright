import { identify, type AccessEnv, type Identity } from "./access";
import { contact, decide, deleteInbox, deleteSubmission, getContent, listInbox, listSubmissions, setContent, setInboxDone, siteFeed, submit } from "./community";
import { addMessage, configFeed, deleteFlag, listFlags, listMessages, saveFlag, setMessageActive } from "./config";
import { d1, type Db } from "./db";
import { listCrashes, purgeOld, reportCrash, reportUsage, setCrashState, usageSummary } from "./diagnostics";
import { downloadStats, importFromGithub } from "./github";
import { limit, purgeRate } from "./ratelimit";
import { assetFeed, deleteAsset, deleteModel, listAssets, listModels, modelFeed, saveAsset, saveModel } from "./registry";
import { ConsoleError, addRelease, auditLog, feed, isChannel, listReleases, promote, setPaused, setRollout } from "./releases";
import { signBody } from "./sign";

export interface Env extends AccessEnv {
  DB: D1Database;
  ASSETS: Fetcher;
  GITHUB_REPO: string;
  /** Comma-separated origins allowed to call the public endpoints (website, web editor). */
  ALLOWED_ORIGINS?: string;
  /** Secret: Ed25519 private key (PKCS#8, base64) that signs the config and model feeds. */
  CONFIG_SIGNING_KEY?: string;
  /** Secret: salt for the daily rate-limit keys. */
  RATE_SALT?: string;
}

export interface Deps {
  db: Db;
  fetch: typeof fetch;
  identify: (req: Request) => Promise<Identity | null>;
  repo: string;
  assets?: (req: Request) => Promise<Response>;
  allowedOrigins?: string[];
  signingKey?: string;
  rateSalt?: string;
  now?: () => Date;
}

const json = (body: unknown, status = 200, headers: Record<string, string> = {}) =>
  new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json; charset=utf-8", ...headers } });

/** A public JSON feed, signed when a key is set, cacheable for an hour. */
async function signedFeed(body: unknown, deps: Deps): Promise<Response> {
  const text = JSON.stringify(body);
  const sig = await signBody(text, deps.signingKey);
  const headers: Record<string, string> = {
    "Content-Type": "application/json; charset=utf-8",
    "Cache-Control": "public, max-age=3600",
    "Access-Control-Allow-Origin": "*",
    "Access-Control-Expose-Headers": "X-Framewright-Signature",
  };
  if (sig) headers["X-Framewright-Signature"] = sig;
  return new Response(text, { status: 200, headers });
}

function cors(req: Request, deps: Deps): Record<string, string> {
  const origin = req.headers.get("Origin") ?? "";
  const allowed = deps.allowedOrigins ?? [];
  if (!origin || !allowed.includes(origin)) return {};
  return { "Access-Control-Allow-Origin": origin, "Access-Control-Allow-Methods": "POST, OPTIONS", "Access-Control-Allow-Headers": "Content-Type", Vary: "Origin" };
}

const sender = (req: Request) => req.headers.get("CF-Connecting-IP") ?? "unknown";

/**
 * Public endpoints: no sign-in. Feeds are read by the Editor and the website
 * build; the POST endpoints take website forms and opt-in diagnostics, with
 * per-sender daily limits.
 */
async function handlePublic(req: Request, path: string, deps: Deps): Promise<Response | null> {
  const now = deps.now?.() ?? new Date();
  const feedMatch = /^\/feed\/(nightly|beta|stable)\.json$/.exec(path);
  if (feedMatch && req.method === "GET") {
    const body = await feed(deps.db, feedMatch[1] as "nightly" | "beta" | "stable");
    // 204 tells the Tauri updater there is nothing to install.
    if (!body) return new Response(null, { status: 204, headers: { "Access-Control-Allow-Origin": "*" } });
    return json(body, 200, { "Cache-Control": "public, max-age=300", "Access-Control-Allow-Origin": "*" });
  }
  const configMatch = /^\/config\/(nightly|beta|stable)\.json$/.exec(path);
  if (configMatch && req.method === "GET") return signedFeed(await configFeed(deps.db, configMatch[1] as "nightly", now), deps);
  if (path === "/registry/models.json" && req.method === "GET") return signedFeed(await modelFeed(deps.db), deps);
  if (path === "/registry/assets.json" && req.method === "GET") return signedFeed(await assetFeed(deps.db), deps);
  if (path === "/site/content.json" && req.method === "GET") return json(await siteFeed(deps.db), 200, { "Cache-Control": "public, max-age=300", "Access-Control-Allow-Origin": "*" });

  if (!path.startsWith("/api/public/")) return null;
  const headers = cors(req, deps);
  if (req.method === "OPTIONS") return new Response(null, { status: 204, headers });
  if (req.method !== "POST") return json({ error: "not found" }, 404, headers);
  let body: Record<string, unknown>;
  try {
    body = (await req.json()) as Record<string, unknown>;
  } catch {
    return json({ error: "send a JSON body" }, 400, headers);
  }
  if (body.website) return json({ ok: true }, 201, headers); // honeypot
  const salt = deps.rateSalt ?? "framewright";
  try {
    switch (path) {
      case "/api/public/submissions":
        await limit(deps.db, "submit", sender(req), 5, salt, now);
        return json(await submit(deps.db, body, now), 201, headers);
      case "/api/public/contact":
        await limit(deps.db, "contact", sender(req), 5, salt, now);
        return json(await contact(deps.db, body, now), 201, headers);
      case "/api/public/crash":
        await limit(deps.db, "crash", sender(req), 50, salt, now);
        return json(await reportCrash(deps.db, body, now), 201, headers);
      case "/api/public/usage":
        await limit(deps.db, "usage", sender(req), 10, salt, now);
        await reportUsage(deps.db, body, now);
        return new Response(null, { status: 204, headers });
      default:
        return json({ error: "not found" }, 404, headers);
    }
  } catch (e) {
    if (e instanceof ConsoleError) return json({ error: e.message }, e.status, headers);
    throw e;
  }
}

/**
 * Routes. Public feeds and forms first; everything else under `/api/` needs
 * an Access identity. Owners change everything; moderators look at all of it
 * and change only reviews, the inbox and website text. Every change is
 * written to the audit log.
 */
export async function handle(req: Request, deps: Deps): Promise<Response> {
  const url = new URL(req.url);
  const path = url.pathname;
  try {
    const pub = await handlePublic(req, path, deps);
    if (pub) return pub;

    if (!path.startsWith("/api/")) {
      // The admin page itself; Access already guards the whole hostname.
      return deps.assets ? deps.assets(req) : json({ error: "not found" }, 404);
    }

    const who = await deps.identify(req);
    if (!who) return json({ error: "sign in through Cloudflare Access" }, 401);
    const owner = () => {
      if (who.role !== "owner") throw new ConsoleError("only the owner can change this", 403);
    };
    const body = async () => {
      try {
        return (await req.json()) as Record<string, unknown>;
      } catch {
        throw new ConsoleError("send a JSON body");
      }
    };
    const GET = req.method === "GET";
    const POST = req.method === "POST";
    const DELETE = req.method === "DELETE";

    if (path === "/api/me" && GET) return json(who);

    // Dashboard
    if (path === "/api/dashboard" && GET) {
      const [releases, downloads, audit, pending, inbox, crashes] = await Promise.all([
        listReleases(deps.db),
        downloadStats(deps.repo, deps.fetch).catch(() => null),
        auditLog(deps.db, 10),
        listSubmissions(deps.db, "pending"),
        listInbox(deps.db),
        listCrashes(deps.db, "open"),
      ]);
      return json({
        releases: releases.length,
        live: releases.filter((r) => !r.paused).length,
        downloads,
        recent: audit,
        pendingReviews: pending.length,
        unreadMessages: inbox.filter((m) => !m.done).length,
        openCrashes: crashes.length,
        crashEvents: crashes.reduce((n, c) => n + c.count, 0),
      });
    }

    // Releases (C1)
    if (path === "/api/releases" && GET) return json(await listReleases(deps.db));
    if (path === "/api/audit" && GET) return json(await auditLog(deps.db, Number(url.searchParams.get("limit") ?? 200)));
    if (path === "/api/releases/import" && POST) {
      owner();
      const { tag } = await body();
      if (typeof tag !== "string" || !tag) throw new ConsoleError("give the GitHub tag, like v0.1.0");
      return json(await addRelease(deps.db, who.email, await importFromGithub(deps.repo, tag, deps.fetch)), 201);
    }
    const rel = /^\/api\/releases\/([^/]+)\/(channel|rollout|pause|resume)$/.exec(path);
    if (rel && POST) {
      owner();
      const version = decodeURIComponent(rel[1]!);
      switch (rel[2]) {
        case "channel":
          return json(await promote(deps.db, who.email, version, (await body()).channel));
        case "rollout":
          return json(await setRollout(deps.db, who.email, version, (await body()).rollout));
        case "pause":
          return json(await setPaused(deps.db, who.email, version, true));
        default:
          return json(await setPaused(deps.db, who.email, version, false));
      }
    }

    // Flags (C2)
    if (path === "/api/flags" && GET) return json(await listFlags(deps.db));
    if (path === "/api/flags" && POST) {
      owner();
      return json(await saveFlag(deps.db, who.email, await body()));
    }
    const flag = /^\/api\/flags\/([^/]+)$/.exec(path);
    if (flag && DELETE) {
      owner();
      await deleteFlag(deps.db, who.email, decodeURIComponent(flag[1]!));
      return new Response(null, { status: 204 });
    }
    if (path === "/api/config-preview" && GET) {
      const ch = url.searchParams.get("channel") ?? "stable";
      if (!isChannel(ch)) throw new ConsoleError("unknown channel");
      return json(await configFeed(deps.db, ch, deps.now?.() ?? new Date()));
    }

    // Model registry (C2) and asset catalogue (C3)
    if (path === "/api/models" && GET) return json(await listModels(deps.db));
    if (path === "/api/models" && POST) {
      owner();
      return json(await saveModel(deps.db, who.email, await body()));
    }
    const model = /^\/api\/models\/([^/]+)$/.exec(path);
    if (model && DELETE) {
      owner();
      await deleteModel(deps.db, who.email, decodeURIComponent(model[1]!));
      return new Response(null, { status: 204 });
    }
    if (path === "/api/assets" && GET) return json(await listAssets(deps.db));
    if (path === "/api/assets" && POST) {
      owner();
      return json(await saveAsset(deps.db, who.email, await body()));
    }
    const asset = /^\/api\/assets\/([^/]+)$/.exec(path);
    if (asset && DELETE) {
      owner();
      await deleteAsset(deps.db, who.email, decodeURIComponent(asset[1]!));
      return new Response(null, { status: 204 });
    }

    // In-app messages (C4)
    if (path === "/api/messages" && GET) return json(await listMessages(deps.db));
    if (path === "/api/messages" && POST) {
      owner();
      return json(await addMessage(deps.db, who.email, await body(), deps.now?.() ?? new Date()), 201);
    }
    const msg = /^\/api\/messages\/(\d+)\/(show|hide)$/.exec(path);
    if (msg && POST) {
      owner();
      return json(await setMessageActive(deps.db, who.email, Number(msg[1]), msg[2] === "show"));
    }

    // Reviews, showcase, inbox, website content (C3): moderators too
    if (path === "/api/submissions" && GET) return json(await listSubmissions(deps.db, url.searchParams.get("state") ?? undefined));
    const sub = /^\/api\/submissions\/(\d+)$/.exec(path);
    if (sub && POST) return json(await decide(deps.db, who.email, Number(sub[1]), (await body()).state));
    if (sub && DELETE) {
      await deleteSubmission(deps.db, who.email, Number(sub[1]));
      return new Response(null, { status: 204 });
    }
    if (path === "/api/inbox" && GET) return json(await listInbox(deps.db));
    const inbox = /^\/api\/inbox\/(\d+)$/.exec(path);
    if (inbox && POST) return json(await setInboxDone(deps.db, who.email, Number(inbox[1]), (await body()).done));
    if (inbox && DELETE) {
      await deleteInbox(deps.db, who.email, Number(inbox[1]));
      return new Response(null, { status: 204 });
    }
    if (path === "/api/content" && GET) return json(await getContent(deps.db));
    if (path === "/api/content" && POST) {
      const b = await body();
      return json(await setContent(deps.db, who.email, b.key, b.value));
    }

    // Diagnostics (C4)
    if (path === "/api/crashes" && GET) return json(await listCrashes(deps.db, url.searchParams.get("state") ?? undefined));
    const crash = /^\/api\/crashes\/([0-9a-f]+)$/.exec(path);
    if (crash && POST) {
      owner();
      return json(await setCrashState(deps.db, who.email, crash[1]!, (await body()).state));
    }
    if (path === "/api/usage" && GET) return json(await usageSummary(deps.db, Number(url.searchParams.get("days") ?? 30), deps.now?.() ?? new Date()));

    return json({ error: "not found" }, 404);
  } catch (e) {
    if (e instanceof ConsoleError) return json({ error: e.message }, e.status);
    console.error(e);
    return json({ error: "something went wrong" }, 500);
  }
}

/** Daily clean-up (cron in wrangler.toml): retention windows and old rate-limit keys. */
export async function daily(db: Db, now = new Date()): Promise<void> {
  await purgeOld(db, now);
  await purgeRate(db, now);
}

export default {
  fetch(req: Request, env: Env): Promise<Response> {
    return handle(req, {
      db: d1(env.DB),
      fetch,
      identify: (r) => identify(r, env),
      repo: env.GITHUB_REPO,
      assets: (r) => env.ASSETS.fetch(r),
      allowedOrigins: (env.ALLOWED_ORIGINS ?? "").split(",").map((s) => s.trim()).filter(Boolean),
      signingKey: env.CONFIG_SIGNING_KEY,
      rateSalt: env.RATE_SALT,
    });
  },
  async scheduled(_event: ScheduledController, env: Env): Promise<void> {
    await daily(d1(env.DB));
  },
} satisfies ExportedHandler<Env>;
