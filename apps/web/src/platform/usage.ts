import { APP_VERSION, CONSOLE_URL } from "./env";
import { effective } from "./prefs";

/**
 * Opt-in usage counts: a few daily totals ("3 exports"), counted on this
 * computer and sent once a day after the day ends. No install id, no times,
 * no content. Nothing is counted while the switch is off.
 */
export const METRICS = ["sessions", "projects_opened", "exports", "export_failures", "imports", "ai_runs", "crashes_recovered"] as const;
export type Metric = (typeof METRICS)[number];

const KEY = "fw.usage";
type Store = Record<string, Partial<Record<Metric, number>>>; // day -> counts

function read(): Store {
  try {
    return JSON.parse(globalThis.localStorage?.getItem(KEY) ?? "{}");
  } catch {
    return {};
  }
}
const write = (s: Store) => {
  try {
    globalThis.localStorage?.setItem(KEY, JSON.stringify(s));
  } catch {
    /* ignore */
  }
};
const today = (now = new Date()) => now.toISOString().slice(0, 10);

export function count(metric: Metric, n = 1, now = new Date()): void {
  if (!effective().usageCounts) return;
  const s = read();
  const d = today(now);
  s[d] = { ...s[d], [metric]: Math.min(10_000, (s[d]?.[metric] ?? 0) + n) };
  write(s);
}

/** What is waiting to be sent: every finished day, as the requests would carry it. */
export function pendingReports(tier: string, now = new Date()): { version: string; tier: string; day: string; counts: Partial<Record<Metric, number>> }[] {
  const s = read();
  return Object.keys(s)
    .filter((d) => d < today(now))
    .sort()
    .map((day) => ({ version: APP_VERSION, tier, day, counts: s[day]! }));
}

/** Sends finished days, then forgets them. Days older than a week are dropped unsent. */
export async function flushUsage(tier: string, fetchImpl: typeof fetch = fetch, url = CONSOLE_URL, now = new Date()): Promise<number> {
  const s = read();
  const weekAgo = new Date(now.getTime() - 7 * 86_400_000).toISOString().slice(0, 10);
  for (const d of Object.keys(s)) if (d < weekAgo) delete s[d];
  write(s);
  if (!url || !effective().usageCounts) return 0;
  let sent = 0;
  for (const r of pendingReports(tier, now)) {
    try {
      const res = await fetchImpl(`${url}/api/public/usage`, { method: "POST", mode: "cors", credentials: "omit", headers: { "Content-Type": "application/json" }, body: JSON.stringify(r) });
      if (!res.ok && res.status !== 400) break;
      const next = read();
      delete next[r.day];
      write(next);
      sent++;
    } catch {
      break;
    }
  }
  return sent;
}

/** Turning the switch off forgets anything counted but not yet sent. */
export function forgetUsage(): void {
  try {
    globalThis.localStorage?.removeItem(KEY);
  } catch {
    /* ignore */
  }
}
