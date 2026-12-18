import type { Db } from "./db";

export const CHANNELS = ["nightly", "beta", "stable"] as const;
export type Channel = (typeof CHANNELS)[number];

export interface Release {
  version: string;
  channel: Channel;
  rollout: number;
  paused: number;
  notes: string;
  url: string;
  signature: string;
  sha256: string;
  size_bytes: number;
  published_at: string;
}

export class ConsoleError extends Error {
  readonly status: number;
  constructor(message: string, status = 400) {
    super(message);
    this.status = status;
  }
}

const SEMVER = /^(\d+)\.(\d+)\.(\d+)(?:-([0-9A-Za-z.-]+))?$/;

export function parseVersion(v: string): string {
  const s = v.trim().replace(/^v/, "");
  if (!SEMVER.test(s)) throw new ConsoleError(`"${v}" is not a version like 0.1.0`);
  return s;
}

/** Semver order; a pre-release sorts before its release. */
export function compareVersions(a: string, b: string): number {
  const pa = SEMVER.exec(a)!;
  const pb = SEMVER.exec(b)!;
  for (let i = 1; i <= 3; i++) {
    const d = Number(pa[i]) - Number(pb[i]);
    if (d) return d;
  }
  if (pa[4] === pb[4]) return 0;
  if (!pa[4]) return 1;
  if (!pb[4]) return -1;
  return pa[4] < pb[4] ? -1 : 1;
}

export const channelRank = (c: Channel) => CHANNELS.indexOf(c);

export function isChannel(c: unknown): c is Channel {
  return typeof c === "string" && (CHANNELS as readonly string[]).includes(c);
}

export async function audit(db: Db, actor: string, action: string, detail: Record<string, unknown>, now = new Date()): Promise<void> {
  await db.run("INSERT INTO audit (at, actor, action, detail) VALUES (?, ?, ?, ?)", now.toISOString(), actor, action, JSON.stringify(detail));
}

export interface NewRelease {
  version: string;
  notes?: string;
  url: string;
  signature: string;
  sha256?: string;
  sizeBytes?: number;
  publishedAt?: string;
}

/** Add a build as Nightly at 100%. Fails if the version exists. */
export async function addRelease(db: Db, actor: string, r: NewRelease): Promise<Release> {
  const version = parseVersion(r.version);
  if (!/^https:\/\//.test(r.url)) throw new ConsoleError("the installer URL must be https");
  if (!r.signature.trim()) throw new ConsoleError("the updater signature is missing; the release workflow makes it");
  if (await getRelease(db, version)) throw new ConsoleError(`version ${version} already exists`, 409);
  await db.run(
    "INSERT INTO releases (version, notes, url, signature, sha256, size_bytes, published_at) VALUES (?, ?, ?, ?, ?, ?, ?)",
    version,
    r.notes ?? "",
    r.url,
    r.signature.trim(),
    r.sha256 ?? "",
    r.sizeBytes ?? 0,
    r.publishedAt ?? new Date().toISOString(),
  );
  await audit(db, actor, "release.add", { version, url: r.url });
  return (await getRelease(db, version))!;
}

export async function getRelease(db: Db, version: string): Promise<Release | null> {
  return db.first<Release>("SELECT * FROM releases WHERE version = ?", version);
}

export async function listReleases(db: Db): Promise<Release[]> {
  const rows = await db.all<Release>("SELECT * FROM releases");
  return rows.sort((a, b) => compareVersions(b.version, a.version));
}

async function mustGet(db: Db, version: string): Promise<Release> {
  const r = await getRelease(db, parseVersion(version));
  if (!r) throw new ConsoleError(`no release ${version}`, 404);
  return r;
}

/** Move a release to a channel (Nightly to Beta to Stable, or back). */
export async function promote(db: Db, actor: string, version: string, channel: unknown): Promise<Release> {
  if (!isChannel(channel)) throw new ConsoleError(`channel must be one of ${CHANNELS.join(", ")}`);
  const r = await mustGet(db, version);
  await db.run("UPDATE releases SET channel = ? WHERE version = ?", channel, r.version);
  await audit(db, actor, "release.channel", { version: r.version, from: r.channel, to: channel });
  return (await getRelease(db, r.version))!;
}

/** Staged rollout: the share of installs (0 to 100) offered this update. */
export async function setRollout(db: Db, actor: string, version: string, pct: unknown): Promise<Release> {
  if (typeof pct !== "number" || !Number.isInteger(pct) || pct < 0 || pct > 100) throw new ConsoleError("rollout must be a whole number from 0 to 100");
  const r = await mustGet(db, version);
  await db.run("UPDATE releases SET rollout = ? WHERE version = ?", pct, r.version);
  await audit(db, actor, "release.rollout", { version: r.version, from: r.rollout, to: pct });
  return (await getRelease(db, r.version))!;
}

/** Pause stops offering a release; the feed falls back to the newest one still live. */
export async function setPaused(db: Db, actor: string, version: string, paused: boolean): Promise<Release> {
  const r = await mustGet(db, version);
  await db.run("UPDATE releases SET paused = ? WHERE version = ?", paused ? 1 : 0, r.version);
  await audit(db, actor, paused ? "release.pause" : "release.resume", { version: r.version });
  return (await getRelease(db, r.version))!;
}

/**
 * The Tauri updater's static JSON for a channel: the newest release that is
 * live on this channel or a more stable one. `framewright.rollout` tells the
 * Editor what share of installs should take it; each install compares it
 * with its own random bucket, so the server never learns who updated.
 */
export async function feed(db: Db, channel: Channel): Promise<Record<string, unknown> | null> {
  const live = (await listReleases(db)).filter((r) => !r.paused && r.rollout > 0 && channelRank(r.channel) >= channelRank(channel));
  const r = live[0];
  if (!r) return null;
  return {
    version: r.version,
    notes: r.notes,
    pub_date: r.published_at,
    platforms: { "windows-x86_64": { signature: r.signature, url: r.url } },
    framewright: { channel: r.channel, rollout: r.rollout, sha256: r.sha256, size: r.size_bytes },
  };
}

export interface AuditRow {
  id: number;
  at: string;
  actor: string;
  action: string;
  detail: string;
}

export async function auditLog(db: Db, limit = 200): Promise<AuditRow[]> {
  return db.all<AuditRow>("SELECT * FROM audit ORDER BY id DESC LIMIT ?", Math.min(Math.max(1, limit), 1000));
}
