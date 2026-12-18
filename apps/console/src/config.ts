import type { Db } from "./db";
import { CHANNELS, ConsoleError, audit, compareVersions, isChannel, parseVersion, type Channel } from "./releases";
import { bool, int, nowIso, oneOf, parseJson, str, httpsUrl } from "./util";

/* Feature flags and kill switches (C2). */

export interface Flag {
  key: string;
  description: string;
  enabled: number;
  channels: string;
  percent: number;
  updated_at: string;
}

const FLAG_KEY = /^[a-z][a-z0-9]*(\.[a-z0-9-]+)*$/;

function channelList(v: unknown): Channel[] {
  if (!Array.isArray(v) || !v.every(isChannel) || v.length === 0) throw new ConsoleError(`channels must be a list from ${CHANNELS.join(", ")}`);
  return [...new Set(v)];
}

export async function listFlags(db: Db): Promise<Flag[]> {
  return db.all<Flag>("SELECT * FROM flags ORDER BY key");
}

/** Create or change a flag. Only the fields given change. */
export async function saveFlag(db: Db, actor: string, input: Record<string, unknown>): Promise<Flag> {
  const key = str(input.key, "key", { max: 64 });
  if (!FLAG_KEY.test(key)) throw new ConsoleError("key must look like ai.captions: lowercase words joined by dots");
  const old = await db.first<Flag>("SELECT * FROM flags WHERE key = ?", key);
  const next = {
    description: input.description === undefined ? (old?.description ?? "") : str(input.description, "description", { max: 300, optional: true }),
    enabled: input.enabled === undefined ? (old?.enabled ?? 1) : bool(input.enabled, "enabled") ? 1 : 0,
    channels: input.channels === undefined ? (old?.channels ?? JSON.stringify(CHANNELS)) : JSON.stringify(channelList(input.channels)),
    percent: input.percent === undefined ? (old?.percent ?? 100) : int(input.percent, "percent", 0, 100),
  };
  const at = nowIso();
  if (old) {
    await db.run("UPDATE flags SET description = ?, enabled = ?, channels = ?, percent = ?, updated_at = ? WHERE key = ?", next.description, next.enabled, next.channels, next.percent, at, key);
  } else {
    await db.run("INSERT INTO flags (key, description, enabled, channels, percent, updated_at) VALUES (?, ?, ?, ?, ?, ?)", key, next.description, next.enabled, next.channels, next.percent, at);
  }
  await audit(db, actor, old ? "flag.change" : "flag.add", { key, ...next, channels: JSON.parse(next.channels) });
  return (await db.first<Flag>("SELECT * FROM flags WHERE key = ?", key))!;
}

export async function deleteFlag(db: Db, actor: string, key: string): Promise<void> {
  const old = await db.first<Flag>("SELECT * FROM flags WHERE key = ?", key);
  if (!old) throw new ConsoleError(`no flag ${key}`, 404);
  await db.run("DELETE FROM flags WHERE key = ?", key);
  await audit(db, actor, "flag.delete", { key });
}

/* In-app messages (C4). */

export interface Message {
  id: number;
  text: string;
  level: "info" | "warning";
  channels: string;
  min_version: string;
  max_version: string;
  link: string;
  starts_at: string;
  ends_at: string;
  active: number;
}

export async function listMessages(db: Db): Promise<Message[]> {
  return db.all<Message>("SELECT * FROM messages ORDER BY id DESC");
}

export async function addMessage(db: Db, actor: string, input: Record<string, unknown>, now = new Date()): Promise<Message> {
  const text = str(input.text, "text", { max: 280, min: 3 });
  const level = input.level === undefined ? "info" : oneOf(input.level, "level", ["info", "warning"] as const);
  const channels = JSON.stringify(input.channels === undefined ? CHANNELS : channelList(input.channels));
  const minV = input.min_version ? parseVersion(String(input.min_version)) : "";
  const maxV = input.max_version ? parseVersion(String(input.max_version)) : "";
  if (minV && maxV && compareVersions(minV, maxV) > 0) throw new ConsoleError("the lowest version is above the highest");
  const link = httpsUrl(input.link, "link", true);
  const starts = input.starts_at ? new Date(String(input.starts_at)) : now;
  const ends = input.ends_at ? new Date(String(input.ends_at)) : null;
  if (Number.isNaN(starts.getTime()) || (ends && Number.isNaN(ends.getTime()))) throw new ConsoleError("dates must look like 2026-12-31T10:00:00Z");
  if (ends && ends <= starts) throw new ConsoleError("the message ends before it starts");
  await db.run(
    "INSERT INTO messages (text, level, channels, min_version, max_version, link, starts_at, ends_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)",
    text, level, channels, minV, maxV, link, starts.toISOString(), ends ? ends.toISOString() : "",
  );
  const row = (await db.first<Message>("SELECT * FROM messages ORDER BY id DESC LIMIT 1"))!;
  await audit(db, actor, "message.add", { id: row.id, text });
  return row;
}

export async function setMessageActive(db: Db, actor: string, id: number, active: boolean): Promise<Message> {
  const old = await db.first<Message>("SELECT * FROM messages WHERE id = ?", id);
  if (!old) throw new ConsoleError(`no message ${id}`, 404);
  await db.run("UPDATE messages SET active = ? WHERE id = ?", active ? 1 : 0, id);
  await audit(db, actor, active ? "message.show" : "message.hide", { id });
  return (await db.first<Message>("SELECT * FROM messages WHERE id = ?", id))!;
}

/**
 * The remote config one channel reads at most once a day: flags (on/off and
 * rollout share) and the in-app messages live now. Version filters on
 * messages are applied by the Editor, which knows its own version.
 */
export async function configFeed(db: Db, channel: Channel, now = new Date()) {
  const flags: Record<string, { on: boolean; percent: number }> = {};
  for (const f of await listFlags(db)) {
    const inChannel = parseJson<string[]>(f.channels, []).includes(channel);
    flags[f.key] = { on: f.enabled === 1 && inChannel, percent: f.percent };
  }
  const t = now.toISOString();
  const messages = (await listMessages(db))
    .filter((m) => m.active === 1 && m.starts_at <= t && (!m.ends_at || m.ends_at > t) && parseJson<string[]>(m.channels, []).includes(channel))
    .map((m) => ({ id: m.id, text: m.text, level: m.level, link: m.link || undefined, minVersion: m.min_version || undefined, maxVersion: m.max_version || undefined, until: m.ends_at || undefined }));
  return { schema: 1, channel, generatedAt: t, flags, messages };
}
