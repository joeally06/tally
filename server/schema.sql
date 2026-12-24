-- Reconstructed from the queries in backend/worker.mjs. The original D1 schema
-- was not part of the source handoff. It only creates what is missing.
CREATE TABLE IF NOT EXISTS spaces (
  id TEXT PRIMARY KEY,
  owner_hash TEXT NOT NULL,
  kind TEXT NOT NULL CHECK (kind IN ('household','personal')),
  created_at BIGINT NOT NULL,
  revision BIGINT NOT NULL DEFAULT 0,
  member_hash TEXT,
  member_role TEXT NOT NULL DEFAULT 'editor',
  owner_device_id TEXT,
  owner_device_label TEXT,
  owner_device_created_at BIGINT,
  owner_device_last_seen BIGINT,
  retired_owner_hash TEXT
);
CREATE TABLE IF NOT EXISTS space_revisions (
  space_id TEXT NOT NULL REFERENCES spaces(id) ON DELETE CASCADE,
  revision BIGINT NOT NULL,
  nonce TEXT NOT NULL,
  sealed TEXT NOT NULL,
  created_at BIGINT NOT NULL,
  PRIMARY KEY (space_id, revision)
);
-- The worker only inserts revisions; the database advances the current one and
-- keeps the newest 30 (LIMITS.revisions in the worker).
CREATE OR REPLACE FUNCTION advance_revision() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  UPDATE spaces SET revision = NEW.revision WHERE id = NEW.space_id;
  DELETE FROM space_revisions WHERE space_id = NEW.space_id AND revision <= NEW.revision - 30;
  RETURN NULL;
END $$;
CREATE OR REPLACE TRIGGER advance_revision AFTER INSERT ON space_revisions
  FOR EACH ROW EXECUTE FUNCTION advance_revision();
CREATE TABLE IF NOT EXISTS space_devices (
  space_id TEXT NOT NULL REFERENCES spaces(id) ON DELETE CASCADE,
  id TEXT NOT NULL,
  token_hash TEXT NOT NULL,
  label TEXT NOT NULL,
  created_at BIGINT NOT NULL,
  last_seen BIGINT,
  revoked_at BIGINT,
  PRIMARY KEY (space_id, id),
  UNIQUE (space_id, token_hash)
);
CREATE TABLE IF NOT EXISTS household_members (
  space_id TEXT NOT NULL REFERENCES spaces(id) ON DELETE CASCADE,
  id TEXT NOT NULL,
  label TEXT NOT NULL,
  role TEXT NOT NULL CHECK (role IN ('viewer','editor')),
  invite_hash TEXT NOT NULL,
  expires_at BIGINT NOT NULL,
  token_hash TEXT,
  joined_revision BIGINT,
  revoked_at BIGINT,
  PRIMARY KEY (space_id, id),
  UNIQUE (space_id, invite_hash),
  UNIQUE (space_id, token_hash)
);
CREATE TABLE IF NOT EXISTS devices (
  id TEXT PRIMARY KEY,
  endpoint TEXT NOT NULL UNIQUE,
  keys_json TEXT NOT NULL,
  updated BIGINT NOT NULL
);
CREATE TABLE IF NOT EXISTS reminders (
  device TEXT NOT NULL REFERENCES devices(id) ON DELETE CASCADE,
  at BIGINT NOT NULL,
  sent BIGINT,
  lease BIGINT NOT NULL DEFAULT 0,
  PRIMARY KEY (device, at)
);
CREATE TABLE IF NOT EXISTS push_limits (id TEXT PRIMARY KEY, bucket BIGINT NOT NULL, hits BIGINT NOT NULL);
CREATE TABLE IF NOT EXISTS push_signing (id BIGINT PRIMARY KEY, public_key TEXT NOT NULL, private_key TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS tally_ask_daily (utc_day TEXT PRIMARY KEY, total BIGINT NOT NULL, devices JSONB NOT NULL);

-- Sign-in. A person may sign in if their address is in ADMIN_EMAILS or `invited` is set.
CREATE TABLE IF NOT EXISTS users (
  id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  email TEXT NOT NULL UNIQUE,
  invited BOOLEAN NOT NULL DEFAULT FALSE,
  google_sub TEXT,
  name TEXT,
  last_sign_in BIGINT
);
CREATE TABLE IF NOT EXISTS sessions (
  token_hash TEXT PRIMARY KEY,
  user_id BIGINT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  last_used BIGINT NOT NULL
);

-- What follows a person to their devices, locked with TALLY_DATA_KEY (server/account-data.mjs).
CREATE TABLE IF NOT EXISTS account_data (
  user_id BIGINT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  version BIGINT NOT NULL,
  sealed TEXT NOT NULL,
  PRIMARY KEY (user_id, name)
);
