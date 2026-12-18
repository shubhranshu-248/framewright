-- Platform modules (C2-C5): remote config, model registry, assets, in-app
-- messages, website content, moderation, contact inbox, opt-in diagnostics.
-- Nothing here identifies a user: no IP addresses, no install ids.

CREATE TABLE flags (
  key         TEXT PRIMARY KEY,                -- like "ai.captions"
  description TEXT NOT NULL DEFAULT '',
  enabled     INTEGER NOT NULL DEFAULT 1,      -- 0 = kill switch
  channels    TEXT NOT NULL DEFAULT '["nightly","beta","stable"]',
  percent     INTEGER NOT NULL DEFAULT 100 CHECK (percent BETWEEN 0 AND 100),
  updated_at  TEXT NOT NULL
);

CREATE TABLE models (
  id         TEXT PRIMARY KEY,                 -- like "whisper-base"
  task       TEXT NOT NULL,
  name       TEXT NOT NULL,
  version    TEXT NOT NULL DEFAULT '',
  bytes      INTEGER NOT NULL DEFAULT 0,
  sha256     TEXT NOT NULL DEFAULT '',
  licence    TEXT NOT NULL,
  url        TEXT NOT NULL,
  mirrors    TEXT NOT NULL DEFAULT '[]',
  min_tier   TEXT NOT NULL DEFAULT 'low' CHECK (min_tier IN ('low', 'mid', 'high')),
  enabled    INTEGER NOT NULL DEFAULT 1,
  updated_at TEXT NOT NULL
);

CREATE TABLE assets (
  id         TEXT PRIMARY KEY,
  kind       TEXT NOT NULL CHECK (kind IN ('sfx', 'music', 'lut', 'template', 'sticker', 'font')),
  title      TEXT NOT NULL,
  tags       TEXT NOT NULL DEFAULT '[]',
  licence    TEXT NOT NULL,
  author     TEXT NOT NULL DEFAULT '',
  url        TEXT NOT NULL,
  preview    TEXT NOT NULL DEFAULT '',
  bytes      INTEGER NOT NULL DEFAULT 0,
  sha256     TEXT NOT NULL DEFAULT '',
  enabled    INTEGER NOT NULL DEFAULT 1,
  updated_at TEXT NOT NULL
);

CREATE TABLE messages (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  text        TEXT NOT NULL,
  level       TEXT NOT NULL DEFAULT 'info' CHECK (level IN ('info', 'warning')),
  channels    TEXT NOT NULL DEFAULT '["nightly","beta","stable"]',
  min_version TEXT NOT NULL DEFAULT '',
  max_version TEXT NOT NULL DEFAULT '',
  link        TEXT NOT NULL DEFAULT '',
  starts_at   TEXT NOT NULL,
  ends_at     TEXT NOT NULL DEFAULT '',
  active      INTEGER NOT NULL DEFAULT 1
);

CREATE TABLE content (
  key        TEXT PRIMARY KEY,                 -- "announcement", "faq"
  value      TEXT NOT NULL,                    -- JSON
  updated_at TEXT NOT NULL
);

CREATE TABLE submissions (
  id         INTEGER PRIMARY KEY AUTOINCREMENT,
  kind       TEXT NOT NULL CHECK (kind IN ('review', 'showcase')),
  name       TEXT NOT NULL,
  role       TEXT NOT NULL DEFAULT '',
  url        TEXT NOT NULL DEFAULT '',
  text       TEXT NOT NULL,
  consent    INTEGER NOT NULL,
  state      TEXT NOT NULL DEFAULT 'pending' CHECK (state IN ('pending', 'approved', 'rejected')),
  created_at TEXT NOT NULL,
  decided_at TEXT NOT NULL DEFAULT ''
);
CREATE INDEX submissions_state ON submissions (state, id DESC);

CREATE TABLE inbox (
  id         INTEGER PRIMARY KEY AUTOINCREMENT,
  name       TEXT NOT NULL,
  email      TEXT NOT NULL,
  topic      TEXT NOT NULL DEFAULT 'General',
  message    TEXT NOT NULL,
  done       INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL
);

CREATE TABLE crash_groups (
  signature  TEXT PRIMARY KEY,                 -- hash of the error and its top frames
  message    TEXT NOT NULL,
  first_seen TEXT NOT NULL,
  last_seen  TEXT NOT NULL,
  count      INTEGER NOT NULL DEFAULT 0,
  versions   TEXT NOT NULL DEFAULT '{}',       -- {"0.1.0": 3}
  gpus       TEXT NOT NULL DEFAULT '{}',
  sample     TEXT NOT NULL,                    -- one scrubbed report
  state      TEXT NOT NULL DEFAULT 'open' CHECK (state IN ('open', 'fixed', 'ignored'))
);
CREATE INDEX crash_last ON crash_groups (last_seen DESC);

CREATE TABLE usage (
  day     TEXT NOT NULL,                       -- YYYY-MM-DD
  version TEXT NOT NULL,
  tier    TEXT NOT NULL,
  metric  TEXT NOT NULL,
  total   INTEGER NOT NULL DEFAULT 0,
  reports INTEGER NOT NULL DEFAULT 0,          -- how many daily reports added to it
  PRIMARY KEY (day, version, tier, metric)
);

-- Rate limits for the public endpoints, keyed by a salted hash that changes daily.
CREATE TABLE rate (
  bucket TEXT NOT NULL,
  key    TEXT NOT NULL,
  count  INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (bucket, key)
);
