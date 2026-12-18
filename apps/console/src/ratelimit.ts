import type { Db } from "./db";
import { ConsoleError } from "./releases";
import { sha256Hex } from "./util";

/**
 * Per-sender limits for the public endpoints. The sender's address is never
 * stored: only a hash of it with a secret salt and today's date, so keys
 * cannot be linked across days and are deleted after two days.
 */
export async function limit(db: Db, bucket: string, sender: string, max: number, salt: string, now = new Date()): Promise<void> {
  const day = now.toISOString().slice(0, 10);
  const key = (await sha256Hex(`${salt}|${day}|${sender}`)).slice(0, 32);
  const b = `${day}:${bucket}`;
  await db.run("INSERT INTO rate (bucket, key, count) VALUES (?, ?, 1) ON CONFLICT(bucket, key) DO UPDATE SET count = count + 1", b, key);
  const row = await db.first<{ count: number }>("SELECT count FROM rate WHERE bucket = ? AND key = ?", b, key);
  if ((row?.count ?? 0) > max) throw new ConsoleError("too many requests today; try again tomorrow", 429);
}

export async function purgeRate(db: Db, now = new Date()): Promise<void> {
  const yesterday = new Date(now.getTime() - 86_400_000).toISOString().slice(0, 10);
  await db.run("DELETE FROM rate WHERE substr(bucket, 1, 10) < ?", yesterday);
}
