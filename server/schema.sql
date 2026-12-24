-- Reconstructed from the queries in backend/worker.mjs. The original D1 schema
-- was not part of the source handoff.
CREATE TABLE IF NOT EXISTS spaces (
  id TEXT PRIMARY KEY,
  owner_hash TEXT NOT NULL,
  kind TEXT NOT NULL CHECK (kind IN ('household','personal')),
  created_at INTEGER NOT NULL,
  revision INTEGER NOT NULL DEFAULT 0,
  member_hash TEXT,
  member_role TEXT NOT NULL DEFAULT 'editor',
  owner_device_id TEXT,
  owner_device_label TEXT,
  owner_device_created_at INTEGER,
  owner_device_last_seen INTEGER,
  retired_owner_hash TEXT
);
CREATE TABLE IF NOT EXISTS space_revisions (
  space_id TEXT NOT NULL REFERENCES spaces(id) ON DELETE CASCADE,
  revision INTEGER NOT NULL,
  nonce TEXT NOT NULL,
  sealed TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  PRIMARY KEY (space_id, revision)
);
-- The worker only inserts revisions; the database advances the current one and
-- keeps the newest 30 (LIMITS.revisions in the worker).
CREATE TRIGGER IF NOT EXISTS advance_revision AFTER INSERT ON space_revisions BEGIN
  UPDATE spaces SET revision = NEW.revision WHERE id = NEW.space_id;
  DELETE FROM space_revisions WHERE space_id = NEW.space_id AND revision <= NEW.revision - 30;
END;
CREATE TABLE IF NOT EXISTS space_devices (
  space_id TEXT NOT NULL REFERENCES spaces(id) ON DELETE CASCADE,
  id TEXT NOT NULL,
  token_hash TEXT NOT NULL,
  label TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  last_seen INTEGER,
  revoked_at INTEGER,
  PRIMARY KEY (space_id, id),
  UNIQUE (space_id, token_hash)
);
CREATE TABLE IF NOT EXISTS household_members (
  space_id TEXT NOT NULL REFERENCES spaces(id) ON DELETE CASCADE,
  id TEXT NOT NULL,
  label TEXT NOT NULL,
  role TEXT NOT NULL CHECK (role IN ('viewer','editor')),
  invite_hash TEXT NOT NULL,
  expires_at INTEGER NOT NULL,
  token_hash TEXT,
  joined_revision INTEGER,
  revoked_at INTEGER,
  PRIMARY KEY (space_id, id),
  UNIQUE (space_id, invite_hash),
  UNIQUE (space_id, token_hash)
);
CREATE TABLE IF NOT EXISTS devices (
  id TEXT PRIMARY KEY,
  endpoint TEXT NOT NULL UNIQUE,
  keys_json TEXT NOT NULL,
  updated INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS reminders (
  device TEXT NOT NULL REFERENCES devices(id) ON DELETE CASCADE,
  at INTEGER NOT NULL,
  sent INTEGER,
  lease INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (device, at)
);
CREATE TABLE IF NOT EXISTS push_limits (id TEXT PRIMARY KEY, bucket INTEGER NOT NULL, hits INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS push_signing (id INTEGER PRIMARY KEY, public_key TEXT NOT NULL, private_key TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS tally_ask_daily (utc_day TEXT PRIMARY KEY, total INTEGER NOT NULL, devices TEXT NOT NULL);
