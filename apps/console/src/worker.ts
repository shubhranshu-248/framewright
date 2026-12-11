import { identify, type AccessEnv, type Identity } from "./access";
import { d1, type Db } from "./db";
import { downloadStats, importFromGithub } from "./github";
import { ConsoleError, addRelease, auditLog, feed, isChannel, listReleases, promote, setPaused, setRollout } from "./releases";

export interface Env extends AccessEnv {
  DB: D1Database;
  ASSETS: Fetcher;
  GITHUB_REPO: string;
}

export interface Deps {
  db: Db;
  fetch: typeof fetch;
  identify: (req: Request) => Promise<Identity | null>;
  repo: string;
  assets?: (req: Request) => Promise<Response>;
}

const json = (body: unknown, status = 200, headers: Record<string, string> = {}) =>
  new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json; charset=utf-8", ...headers } });

/**
 * Routes. `/feed/<channel>.json` is public (the Editor's updater reads it);
 * everything under `/api/` needs an Access identity, and changes need the
 * Owner role. Every change is written to the audit log.
 */
export async function handle(req: Request, deps: Deps): Promise<Response> {
  const url = new URL(req.url);
  const path = url.pathname;
  try {
    const feedMatch = /^\/feed\/(nightly|beta|stable)\.json$/.exec(path);
    if (feedMatch && req.method === "GET") {
      const channel = feedMatch[1]!;
      if (!isChannel(channel)) return json({ error: "unknown channel" }, 404);
      const body = await feed(deps.db, channel);
      // 204 tells the Tauri updater there is nothing to install.
      if (!body) return new Response(null, { status: 204 });
      return json(body, 200, { "Cache-Control": "public, max-age=300", "Access-Control-Allow-Origin": "*" });
    }

    if (!path.startsWith("/api/")) {
      // The admin page itself; Access already guards the whole hostname.
      return deps.assets ? deps.assets(req) : json({ error: "not found" }, 404);
    }

    const who = await deps.identify(req);
    if (!who) return json({ error: "sign in through Cloudflare Access" }, 401);
    const owner = () => {
      if (who.role !== "owner") throw new ConsoleError("only the owner can change releases", 403);
    };
    const body = async () => {
      try {
        return (await req.json()) as Record<string, unknown>;
      } catch {
        throw new ConsoleError("send a JSON body");
      }
    };

    if (path === "/api/me" && req.method === "GET") return json(who);
    if (path === "/api/releases" && req.method === "GET") return json(await listReleases(deps.db));
    if (path === "/api/audit" && req.method === "GET") return json(await auditLog(deps.db, Number(url.searchParams.get("limit") ?? 200)));
    if (path === "/api/dashboard" && req.method === "GET") {
      const [releases, downloads, audit] = await Promise.all([
        listReleases(deps.db),
        downloadStats(deps.repo, deps.fetch).catch(() => null),
        auditLog(deps.db, 10),
      ]);
      return json({ releases: releases.length, live: releases.filter((r) => !r.paused).length, downloads, recent: audit });
    }
    if (path === "/api/releases/import" && req.method === "POST") {
      owner();
      const { tag } = await body();
      if (typeof tag !== "string" || !tag) throw new ConsoleError("give the GitHub tag, like v0.1.0");
      const r = await addRelease(deps.db, who.email, await importFromGithub(deps.repo, tag, deps.fetch));
      return json(r, 201);
    }
    const m = /^\/api\/releases\/([^/]+)\/(channel|rollout|pause|resume)$/.exec(path);
    if (m && req.method === "POST") {
      owner();
      const version = decodeURIComponent(m[1]!);
      switch (m[2]) {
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
    return json({ error: "not found" }, 404);
  } catch (e) {
    if (e instanceof ConsoleError) return json({ error: e.message }, e.status);
    console.error(e);
    return json({ error: "something went wrong" }, 500);
  }
}

export default {
  fetch(req: Request, env: Env): Promise<Response> {
    return handle(req, {
      db: d1(env.DB),
      fetch,
      identify: (r) => identify(r, env),
      repo: env.GITHUB_REPO,
      assets: (r) => env.ASSETS.fetch(r),
    });
  },
} satisfies ExportedHandler<Env>;
