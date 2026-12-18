import type { Db } from "./db";
import { ConsoleError, audit } from "./releases";
import { bool, httpsUrl, id, int, nowIso, oneOf, parseJson, str, strList } from "./util";

/* AI model registry (C2) and asset catalogue (C3). */

export interface ModelRow {
  id: string;
  task: string;
  name: string;
  version: string;
  bytes: number;
  sha256: string;
  licence: string;
  url: string;
  mirrors: string;
  min_tier: "low" | "mid" | "high";
  enabled: number;
  updated_at: string;
}

/** Licences the Editor may offer: they allow an AGPL app and commercial use (ADR-008). */
export const ALLOWED_LICENCES = ["MIT", "Apache-2.0", "BSD-2-Clause", "BSD-3-Clause", "ISC", "MPL-2.0", "CC0-1.0", "CC-BY-4.0", "OFL-1.1", "Unlicense"] as const;

const SHA = /^[0-9a-f]{64}$/;

export async function listModels(db: Db): Promise<ModelRow[]> {
  return db.all<ModelRow>("SELECT * FROM models ORDER BY task, id");
}

export async function saveModel(db: Db, actor: string, input: Record<string, unknown>): Promise<ModelRow> {
  const row = {
    id: id(input.id, "id"),
    task: str(input.task, "task", { max: 40 }),
    name: str(input.name, "name", { max: 120 }),
    version: str(input.version, "version", { max: 40, optional: true }),
    bytes: input.bytes === undefined ? 0 : int(input.bytes, "bytes", 0, 20_000_000_000),
    sha256: str(input.sha256, "sha256", { max: 64, optional: true }).toLowerCase(),
    licence: oneOf(input.licence, "licence", ALLOWED_LICENCES),
    url: httpsUrl(input.url, "url"),
    mirrors: JSON.stringify(input.mirrors === undefined ? [] : (Array.isArray(input.mirrors) ? input.mirrors : []).map((m, i) => httpsUrl(m, `mirror ${i + 1}`))),
    min_tier: input.min_tier === undefined ? "low" : oneOf(input.min_tier, "min_tier", ["low", "mid", "high"] as const),
    enabled: input.enabled === undefined ? 1 : bool(input.enabled, "enabled") ? 1 : 0,
  };
  if (row.sha256 && !SHA.test(row.sha256)) throw new ConsoleError("sha256 must be 64 hex characters");
  const old = await db.first<ModelRow>("SELECT id FROM models WHERE id = ?", row.id);
  await db.run(
    `INSERT INTO models (id, task, name, version, bytes, sha256, licence, url, mirrors, min_tier, enabled, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
     ON CONFLICT(id) DO UPDATE SET task = excluded.task, name = excluded.name, version = excluded.version, bytes = excluded.bytes,
       sha256 = excluded.sha256, licence = excluded.licence, url = excluded.url, mirrors = excluded.mirrors,
       min_tier = excluded.min_tier, enabled = excluded.enabled, updated_at = excluded.updated_at`,
    row.id, row.task, row.name, row.version, row.bytes, row.sha256, row.licence, row.url, row.mirrors, row.min_tier, row.enabled, nowIso(),
  );
  await audit(db, actor, old ? "model.change" : "model.add", { id: row.id, licence: row.licence, enabled: row.enabled === 1 });
  return (await db.first<ModelRow>("SELECT * FROM models WHERE id = ?", row.id))!;
}

export async function deleteModel(db: Db, actor: string, modelId: string): Promise<void> {
  if (!(await db.first("SELECT id FROM models WHERE id = ?", modelId))) throw new ConsoleError(`no model ${modelId}`, 404);
  await db.run("DELETE FROM models WHERE id = ?", modelId);
  await audit(db, actor, "model.delete", { id: modelId });
}

export async function modelFeed(db: Db) {
  const models = (await listModels(db))
    .filter((m) => m.enabled === 1)
    .map((m) => ({ id: m.id, task: m.task, name: m.name, version: m.version, bytes: m.bytes, sha256: m.sha256, licence: m.licence, urls: [m.url, ...parseJson<string[]>(m.mirrors, [])], minTier: m.min_tier }));
  return { schema: 1, models };
}

export interface AssetRow {
  id: string;
  kind: string;
  title: string;
  tags: string;
  licence: string;
  author: string;
  url: string;
  preview: string;
  bytes: number;
  sha256: string;
  enabled: number;
  updated_at: string;
}

export const ASSET_KINDS = ["sfx", "music", "lut", "template", "sticker", "font"] as const;

export async function listAssets(db: Db): Promise<AssetRow[]> {
  return db.all<AssetRow>("SELECT * FROM assets ORDER BY kind, title");
}

export async function saveAsset(db: Db, actor: string, input: Record<string, unknown>): Promise<AssetRow> {
  const row = {
    id: id(input.id, "id"),
    kind: oneOf(input.kind, "kind", ASSET_KINDS),
    title: str(input.title, "title", { max: 120 }),
    tags: JSON.stringify(input.tags === undefined ? [] : strList(input.tags, "tags")),
    licence: oneOf(input.licence, "licence", ALLOWED_LICENCES),
    author: str(input.author, "author", { max: 120, optional: true }),
    url: httpsUrl(input.url, "url"),
    preview: httpsUrl(input.preview, "preview", true),
    bytes: input.bytes === undefined ? 0 : int(input.bytes, "bytes", 0, 5_000_000_000),
    sha256: str(input.sha256, "sha256", { max: 64, optional: true }).toLowerCase(),
    enabled: input.enabled === undefined ? 1 : bool(input.enabled, "enabled") ? 1 : 0,
  };
  if (row.sha256 && !SHA.test(row.sha256)) throw new ConsoleError("sha256 must be 64 hex characters");
  const old = await db.first("SELECT id FROM assets WHERE id = ?", row.id);
  await db.run(
    `INSERT INTO assets (id, kind, title, tags, licence, author, url, preview, bytes, sha256, enabled, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
     ON CONFLICT(id) DO UPDATE SET kind = excluded.kind, title = excluded.title, tags = excluded.tags, licence = excluded.licence,
       author = excluded.author, url = excluded.url, preview = excluded.preview, bytes = excluded.bytes, sha256 = excluded.sha256,
       enabled = excluded.enabled, updated_at = excluded.updated_at`,
    row.id, row.kind, row.title, row.tags, row.licence, row.author, row.url, row.preview, row.bytes, row.sha256, row.enabled, nowIso(),
  );
  await audit(db, actor, old ? "asset.change" : "asset.add", { id: row.id, kind: row.kind, licence: row.licence });
  return (await db.first<AssetRow>("SELECT * FROM assets WHERE id = ?", row.id))!;
}

export async function deleteAsset(db: Db, actor: string, assetId: string): Promise<void> {
  if (!(await db.first("SELECT id FROM assets WHERE id = ?", assetId))) throw new ConsoleError(`no asset ${assetId}`, 404);
  await db.run("DELETE FROM assets WHERE id = ?", assetId);
  await audit(db, actor, "asset.delete", { id: assetId });
}

export async function assetFeed(db: Db) {
  const assets = (await listAssets(db))
    .filter((a) => a.enabled === 1)
    .map((a) => ({ id: a.id, kind: a.kind, title: a.title, tags: parseJson<string[]>(a.tags, []), licence: a.licence, author: a.author || undefined, url: a.url, preview: a.preview || undefined, bytes: a.bytes, sha256: a.sha256 || undefined }));
  return { schema: 1, assets };
}
