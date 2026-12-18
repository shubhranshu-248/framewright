import type { Db } from "./db";
import { ConsoleError, audit, parseVersion } from "./releases";
import { oneOf, parseJson, sha256Hex, str } from "./util";

/* Opt-in crash reports and daily usage counts (C4). */

export const TIERS = ["low", "mid", "high", "phone"] as const;
/** Counters the Editor may send. Anything else is refused. */
export const METRICS = ["sessions", "projects_opened", "exports", "export_failures", "imports", "ai_runs", "crashes_recovered"] as const;
export const RETENTION_DAYS = 90;

/**
 * Removes anything that could point at a person or a file: paths, URLs with
 * queries, emails and long numbers. Runs on every text field of a report, even
 * though the Editor already scrubs before sending (defence in depth).
 */
export function scrub(s: string): string {
  return s
    .replace(/[a-z]:\\[^\s"'`)]*/gi, "<path>")
    .replace(/\\\\[^\s"'`)]+/g, "<path>")
    .replace(/(?:file|blob|filesystem):[^\s"'`)]*/gi, "<url>")
    .replace(/https?:\/\/[^\s"'`)]*/gi, (u) => {
      try {
        const x = new URL(u);
        return `${x.protocol}//${x.host}${x.pathname.replace(/\/[^/]*\.(mp4|mov|mkv|webm|wav|mp3|png|jpe?g|fwproj)$/i, "/<file>")}`;
      } catch {
        return "<url>";
      }
    })
    .replace(/(?:\/(?:home|Users|mnt|tmp|var)\/)[^\s"'`)]*/g, "<path>")
    .replace(/[^\s@"'`]+@[^\s@"'`]+\.[a-z]{2,}/gi, "<email>")
    .replace(/\b\d{6,}\b/g, "<n>");
}

/** Error name and message plus the top frames, with line numbers and addresses removed, hashed. */
export async function signatureOf(message: string, stack: string): Promise<string> {
  const frames = stack
    .split("\n")
    .slice(0, 6)
    .map((l) => l.replace(/:\d+(:\d+)?/g, "").replace(/\?[^)\s]*/g, "").trim())
    .join("|");
  return (await sha256Hex(`${message.replace(/\d+/g, "#")}|${frames}`)).slice(0, 24);
}

export interface CrashGroup {
  signature: string;
  message: string;
  first_seen: string;
  last_seen: string;
  count: number;
  versions: string;
  gpus: string;
  sample: string;
  state: "open" | "fixed" | "ignored";
}

const bump = (json: string, key: string) => {
  const o = parseJson<Record<string, number>>(json, {});
  o[key] = (o[key] ?? 0) + 1;
  // keep the 20 most common keys
  return JSON.stringify(Object.fromEntries(Object.entries(o).sort((a, b) => b[1] - a[1]).slice(0, 20)));
};

export async function reportCrash(db: Db, input: Record<string, unknown>, now = new Date()): Promise<{ signature: string }> {
  const report = {
    version: parseVersion(String(input.version ?? "")),
    os: scrub(str(input.os, "os", { max: 80 })),
    gpu: scrub(str(input.gpu, "gpu", { max: 120, optional: true })) || "unknown",
    driver: scrub(str(input.driver, "driver", { max: 60, optional: true })),
    tier: oneOf(input.tier, "tier", TIERS),
    message: scrub(str(input.message, "message", { max: 500 })),
    stack: scrub(str(input.stack, "stack", { max: 8000, optional: true })),
  };
  const signature = await signatureOf(report.message, report.stack);
  const at = now.toISOString();
  const old = await db.first<CrashGroup>("SELECT * FROM crash_groups WHERE signature = ?", signature);
  if (old) {
    // A crash marked fixed that comes back in a newer version reopens.
    const state = old.state === "fixed" && !(report.version in parseJson<Record<string, number>>(old.versions, {})) ? "open" : old.state;
    await db.run(
      "UPDATE crash_groups SET last_seen = ?, count = count + 1, versions = ?, gpus = ?, state = ? WHERE signature = ?",
      at, bump(old.versions, report.version), bump(old.gpus, report.gpu), state, signature,
    );
  } else {
    await db.run(
      "INSERT INTO crash_groups (signature, message, first_seen, last_seen, count, versions, gpus, sample) VALUES (?, ?, ?, ?, 1, ?, ?, ?)",
      signature, report.message, at, at, bump("{}", report.version), bump("{}", report.gpu), JSON.stringify(report),
    );
  }
  return { signature };
}

export async function listCrashes(db: Db, state?: string): Promise<CrashGroup[]> {
  if (state) return db.all<CrashGroup>("SELECT * FROM crash_groups WHERE state = ? ORDER BY last_seen DESC LIMIT 300", oneOf(state, "state", ["open", "fixed", "ignored"] as const));
  return db.all<CrashGroup>("SELECT * FROM crash_groups ORDER BY last_seen DESC LIMIT 300");
}

export async function setCrashState(db: Db, actor: string, signature: string, state: unknown): Promise<CrashGroup> {
  const s = oneOf(state, "state", ["open", "fixed", "ignored"] as const);
  if (!(await db.first("SELECT signature FROM crash_groups WHERE signature = ?", signature))) throw new ConsoleError(`no crash group ${signature}`, 404);
  await db.run("UPDATE crash_groups SET state = ? WHERE signature = ?", s, signature);
  await audit(db, actor, `crash.${s}`, { signature });
  return (await db.first<CrashGroup>("SELECT * FROM crash_groups WHERE signature = ?", signature))!;
}

/** One install's counters for one day, added to the totals. No install id is sent or kept. */
export async function reportUsage(db: Db, input: Record<string, unknown>, now = new Date()): Promise<void> {
  const version = parseVersion(String(input.version ?? ""));
  const tier = oneOf(input.tier, "tier", TIERS);
  const day = str(input.day, "day", { max: 10 });
  if (!/^\d{4}-\d{2}-\d{2}$/.test(day)) throw new ConsoleError("day must look like 2026-12-19");
  const age = (now.getTime() - Date.parse(`${day}T00:00:00Z`)) / 86_400_000;
  if (!(age >= -1 && age <= 7)) throw new ConsoleError("day must be within the last week");
  const counts = input.counts as Record<string, unknown>;
  if (!counts || typeof counts !== "object") throw new ConsoleError("counts are missing");
  for (const [metric, n] of Object.entries(counts)) {
    oneOf(metric, "metric", METRICS);
    if (typeof n !== "number" || !Number.isInteger(n) || n < 0 || n > 10_000) throw new ConsoleError(`${metric} must be a whole number from 0 to 10000`);
  }
  for (const [metric, n] of Object.entries(counts) as [string, number][]) {
    await db.run(
      "INSERT INTO usage (day, version, tier, metric, total, reports) VALUES (?, ?, ?, ?, ?, 1) ON CONFLICT(day, version, tier, metric) DO UPDATE SET total = total + excluded.total, reports = reports + 1",
      day, version, tier, metric, n,
    );
  }
}

/** Totals per metric per day for the last `days` days, plus the tier and version mix. */
export async function usageSummary(db: Db, days = 30, now = new Date()) {
  const since = new Date(now.getTime() - days * 86_400_000).toISOString().slice(0, 10);
  const byDay = await db.all<{ day: string; metric: string; total: number; reports: number }>(
    "SELECT day, metric, SUM(total) AS total, SUM(reports) AS reports FROM usage WHERE day >= ? GROUP BY day, metric ORDER BY day", since,
  );
  const tiers = await db.all<{ tier: string; reports: number }>("SELECT tier, SUM(reports) AS reports FROM usage WHERE day >= ? AND metric = 'sessions' GROUP BY tier", since);
  const versions = await db.all<{ version: string; reports: number }>("SELECT version, SUM(reports) AS reports FROM usage WHERE day >= ? AND metric = 'sessions' GROUP BY version ORDER BY reports DESC", since);
  return { since, byDay, tiers, versions };
}

/** Daily clean-up: crash groups and counters older than the retention window, contact messages after a year. */
export async function purgeOld(db: Db, now = new Date()): Promise<void> {
  const cutoff = new Date(now.getTime() - RETENTION_DAYS * 86_400_000);
  await db.run("DELETE FROM crash_groups WHERE last_seen < ?", cutoff.toISOString());
  await db.run("DELETE FROM usage WHERE day < ?", cutoff.toISOString().slice(0, 10));
  await db.run("DELETE FROM inbox WHERE created_at < ?", new Date(now.getTime() - 365 * 86_400_000).toISOString());
}
