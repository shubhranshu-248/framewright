import { APP_VERSION, CONSOLE_URL, isDesktop } from "./env";
import { effective } from "./prefs";
import { scrub } from "./scrub";

/**
 * Opt-in crash reports. Nothing is collected or sent unless "Send crash
 * reports" is on in Settings > Privacy (and not locked off by policy). A
 * report holds the app version, system, graphics card, tier and the error
 * with its stack, scrubbed of paths, file names, emails and long numbers.
 */
export interface CrashReport {
  version: string;
  os: string;
  gpu: string;
  driver: string;
  tier: string;
  message: string;
  stack: string;
}

let gpu = { name: "unknown", driver: "" };
let tier = "mid";

export function setCrashContext(c: { gpu?: string; driver?: string; tier?: string }): void {
  if (c.gpu) gpu = { name: c.gpu, driver: c.driver ?? "" };
  if (c.tier) tier = c.tier;
}

export function osName(ua: string): string {
  if (/Windows NT 10/.test(ua)) return isDesktop() ? "Windows (desktop app)" : "Windows 10 or 11";
  if (/Windows/.test(ua)) return "Windows";
  if (/Mac OS X/.test(ua)) return "macOS";
  if (/CrOS/.test(ua)) return "ChromeOS";
  if (/Android/.test(ua)) return "Android";
  if (/Linux/.test(ua)) return "Linux";
  return "other";
}

/** Exactly what would be sent for an error; Settings shows this as the sample. */
export function buildReport(error: unknown, ua = globalThis.navigator?.userAgent ?? ""): CrashReport {
  const e = error instanceof Error ? error : new Error(String(error));
  return {
    version: APP_VERSION,
    os: osName(ua),
    gpu: scrub(gpu.name).slice(0, 120),
    driver: scrub(gpu.driver).slice(0, 60),
    tier,
    message: scrub(`${e.name}: ${e.message}`).slice(0, 500),
    stack: scrub((e.stack ?? "").split("\n").slice(0, 15).join("\n")).slice(0, 8000),
  };
}

const sentToday = new Map<string, number>();
const MAX_PER_DAY = 20;

/** Sends a report if the person opted in. Same error at most once a session; at most 20 a day. */
export async function reportCrash(error: unknown, fetchImpl: typeof fetch = fetch, url = CONSOLE_URL): Promise<boolean> {
  if (!url || !effective().crashReports) return false;
  const report = buildReport(error);
  const key = `${report.message}|${report.stack.split("\n")[1] ?? ""}`;
  const day = new Date().toISOString().slice(0, 10);
  if (sentToday.has(key) || [...sentToday.values()].filter((d) => d === Date.parse(day)).length >= MAX_PER_DAY) return false;
  sentToday.set(key, Date.parse(day));
  try {
    const res = await fetchImpl(`${url}/api/public/crash`, { method: "POST", mode: "cors", credentials: "omit", headers: { "Content-Type": "application/json" }, body: JSON.stringify(report), keepalive: true });
    return res.ok;
  } catch {
    return false;
  }
}

/** Catches errors that escape everything else. */
export function installCrashReporter(target: Window = window): () => void {
  const onError = (e: ErrorEvent) => void reportCrash(e.error ?? e.message);
  const onRejection = (e: PromiseRejectionEvent) => void reportCrash(e.reason);
  target.addEventListener("error", onError);
  target.addEventListener("unhandledrejection", onRejection);
  return () => {
    target.removeEventListener("error", onError);
    target.removeEventListener("unhandledrejection", onRejection);
  };
}
