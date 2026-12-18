import type { Db } from "./db";
import { ConsoleError, audit } from "./releases";
import { bool, httpsUrl, nowIso, oneOf, parseJson, str } from "./util";

/* Reviews and showcase (C3): public submissions, moderated before publishing. */

export interface Submission {
  id: number;
  kind: "review" | "showcase";
  name: string;
  role: string;
  url: string;
  text: string;
  consent: number;
  state: "pending" | "approved" | "rejected";
  created_at: string;
  decided_at: string;
}

const LINKS = /https?:\/\/|www\./gi;

export async function submit(db: Db, input: Record<string, unknown>, now = new Date()): Promise<{ id: number }> {
  const kind = oneOf(input.kind, "kind", ["review", "showcase"] as const);
  if (input.consent !== true) throw new ConsoleError("please tick the box that allows publication");
  const name = str(input.name, "name", { max: 80, min: 2 });
  const role = str(input.role, "role", { max: 80, optional: true });
  const url = httpsUrl(input.url, "link", kind === "review");
  if (kind === "showcase" && !url) throw new ConsoleError("a showcase needs a link to the video");
  const text = str(input.text, "text", { max: 1200, min: 10 });
  if ((text.match(LINKS) ?? []).length > 2) throw new ConsoleError("too many links in the text");
  await db.run("INSERT INTO submissions (kind, name, role, url, text, consent, created_at) VALUES (?, ?, ?, ?, ?, 1, ?)", kind, name, role, url, text, now.toISOString());
  const row = await db.first<{ id: number }>("SELECT id FROM submissions ORDER BY id DESC LIMIT 1");
  return { id: row!.id };
}

export async function listSubmissions(db: Db, state?: string): Promise<Submission[]> {
  if (state) return db.all<Submission>("SELECT * FROM submissions WHERE state = ? ORDER BY id DESC LIMIT 500", oneOf(state, "state", ["pending", "approved", "rejected"] as const));
  return db.all<Submission>("SELECT * FROM submissions ORDER BY id DESC LIMIT 500");
}

export async function decide(db: Db, actor: string, id: number, state: unknown): Promise<Submission> {
  const s = oneOf(state, "state", ["pending", "approved", "rejected"] as const);
  const old = await db.first<Submission>("SELECT * FROM submissions WHERE id = ?", id);
  if (!old) throw new ConsoleError(`no submission ${id}`, 404);
  await db.run("UPDATE submissions SET state = ?, decided_at = ? WHERE id = ?", s, nowIso(), id);
  await audit(db, actor, `submission.${s}`, { id, kind: old.kind, name: old.name });
  return (await db.first<Submission>("SELECT * FROM submissions WHERE id = ?", id))!;
}

/** Removal on request: the row is deleted, not just hidden. */
export async function deleteSubmission(db: Db, actor: string, id: number): Promise<void> {
  const old = await db.first<Submission>("SELECT * FROM submissions WHERE id = ?", id);
  if (!old) throw new ConsoleError(`no submission ${id}`, 404);
  await db.run("DELETE FROM submissions WHERE id = ?", id);
  await audit(db, actor, "submission.delete", { id, kind: old.kind });
}

/* Contact inbox. */

export interface InboxRow {
  id: number;
  name: string;
  email: string;
  topic: string;
  message: string;
  done: number;
  created_at: string;
}

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const TOPICS = ["General", "Press", "Privacy request", "Schools and teaching", "Partnership"] as const;

export async function contact(db: Db, input: Record<string, unknown>, now = new Date()): Promise<{ id: number }> {
  const name = str(input.name, "name", { max: 80, min: 2 });
  const email = str(input.email, "email", { max: 200 });
  if (!EMAIL.test(email)) throw new ConsoleError("that email address does not look right");
  const topic = input.topic === undefined ? "General" : oneOf(input.topic, "topic", TOPICS);
  const message = str(input.message, "message", { max: 4000, min: 10 });
  await db.run("INSERT INTO inbox (name, email, topic, message, created_at) VALUES (?, ?, ?, ?, ?)", name, email, topic, message, now.toISOString());
  const row = await db.first<{ id: number }>("SELECT id FROM inbox ORDER BY id DESC LIMIT 1");
  return { id: row!.id };
}

export async function listInbox(db: Db): Promise<InboxRow[]> {
  return db.all<InboxRow>("SELECT * FROM inbox ORDER BY done, id DESC LIMIT 500");
}

export async function setInboxDone(db: Db, actor: string, id: number, done: unknown): Promise<InboxRow> {
  const d = bool(done, "done");
  if (!(await db.first("SELECT id FROM inbox WHERE id = ?", id))) throw new ConsoleError(`no message ${id}`, 404);
  await db.run("UPDATE inbox SET done = ? WHERE id = ?", d ? 1 : 0, id);
  await audit(db, actor, d ? "inbox.done" : "inbox.reopen", { id });
  return (await db.first<InboxRow>("SELECT * FROM inbox WHERE id = ?", id))!;
}

export async function deleteInbox(db: Db, actor: string, id: number): Promise<void> {
  if (!(await db.first("SELECT id FROM inbox WHERE id = ?", id))) throw new ConsoleError(`no message ${id}`, 404);
  await db.run("DELETE FROM inbox WHERE id = ?", id);
  await audit(db, actor, "inbox.delete", { id });
}

/* Website content (C3): an announcement bar and extra questions for Learn. */

export const CONTENT_KEYS = ["announcement", "faq"] as const;
type ContentKey = (typeof CONTENT_KEYS)[number];

function checkContent(key: ContentKey, value: unknown): unknown {
  if (key === "announcement") {
    if (value === null) return null;
    const v = value as Record<string, unknown>;
    if (typeof v !== "object") throw new ConsoleError("announcement must have text and an optional link");
    return { text: str(v.text, "announcement text", { max: 200 }), link: httpsUrl(v.link, "announcement link", true) || undefined };
  }
  if (!Array.isArray(value) || value.length > 50) throw new ConsoleError("questions must be a list of up to 50");
  return value.map((x, i) => {
    const q = x as Record<string, unknown>;
    return { q: str(q?.q, `question ${i + 1}`, { max: 200 }), a: str(q?.a, `answer ${i + 1}`, { max: 2000 }) };
  });
}

export async function getContent(db: Db): Promise<Record<string, unknown>> {
  const rows = await db.all<{ key: string; value: string }>("SELECT key, value FROM content");
  return Object.fromEntries(rows.map((r) => [r.key, parseJson(r.value, null)]));
}

export async function setContent(db: Db, actor: string, key: unknown, value: unknown): Promise<Record<string, unknown>> {
  const k = oneOf(key, "key", CONTENT_KEYS);
  const v = checkContent(k, value);
  await db.run("INSERT INTO content (key, value, updated_at) VALUES (?, ?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at", k, JSON.stringify(v), nowIso());
  await audit(db, actor, "content.set", { key: k });
  return getContent(db);
}

/** What the website build reads: approved submissions and the content blocks. */
export async function siteFeed(db: Db) {
  const approved = await listSubmissions(db, "approved");
  return {
    schema: 1,
    reviews: approved.filter((s) => s.kind === "review").map((s) => ({ name: s.name, role: s.role, quote: s.text, date: s.decided_at.slice(0, 10) })),
    showcase: approved.filter((s) => s.kind === "showcase").map((s) => ({ title: s.text.split("\n")[0]!.slice(0, 120), by: s.name, url: s.url, date: s.decided_at.slice(0, 10) })),
    ...(await getContent(db)),
  };
}
