-- Releases the Editor can update to, and every change made in the Console.
CREATE TABLE releases (
  version      TEXT PRIMARY KEY,           -- semver without "v"
  channel      TEXT NOT NULL DEFAULT 'nightly' CHECK (channel IN ('nightly', 'beta', 'stable')),
  rollout      INTEGER NOT NULL DEFAULT 100 CHECK (rollout BETWEEN 0 AND 100),
  paused       INTEGER NOT NULL DEFAULT 0,
  notes        TEXT NOT NULL DEFAULT '',
  url          TEXT NOT NULL,              -- installer on GitHub Releases
  signature    TEXT NOT NULL,              -- Tauri updater signature (minisign, made in CI)
  sha256       TEXT NOT NULL DEFAULT '',
  size_bytes   INTEGER NOT NULL DEFAULT 0,
  published_at TEXT NOT NULL              -- RFC 3339
);

CREATE TABLE audit (
  id     INTEGER PRIMARY KEY AUTOINCREMENT,
  at     TEXT NOT NULL,
  actor  TEXT NOT NULL,
  action TEXT NOT NULL,
  detail TEXT NOT NULL DEFAULT '{}'
);
CREATE INDEX audit_at ON audit (at DESC);
