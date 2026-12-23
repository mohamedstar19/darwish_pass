import { DatabaseSync } from 'node:sqlite';

const SCHEMA = `
CREATE TABLE IF NOT EXISTS users (
  id            TEXT PRIMARY KEY,
  email         TEXT NOT NULL UNIQUE,
  name          TEXT NOT NULL DEFAULT '',
  kdf           TEXT NOT NULL,          -- JSON: argon2id parameters + salt (public)
  auth_hash     TEXT NOT NULL,          -- scrypt(authKey); authKey is derived on the client
  protected_key TEXT NOT NULL,          -- vault key, encrypted on the client with the master key
  recovery_hash TEXT,                   -- scrypt(recoveryAuthKey)
  recovery_key  TEXT,                   -- vault key, encrypted on the client with the recovery code
  created_at    INTEGER NOT NULL,
  updated_at    INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS sessions (
  id          TEXT PRIMARY KEY,
  user_id     TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  token_hash  TEXT NOT NULL UNIQUE,
  device      TEXT NOT NULL DEFAULT '',
  ip          TEXT NOT NULL DEFAULT '',
  created_at  INTEGER NOT NULL,
  last_seen   INTEGER NOT NULL,
  expires_at  INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS sessions_user ON sessions(user_id);

-- Devices that passed the WhatsApp code; they skip it until expires_at.
CREATE TABLE IF NOT EXISTS trusted_devices (
  id          TEXT PRIMARY KEY,
  user_id     TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  token_hash  TEXT NOT NULL UNIQUE,
  device      TEXT NOT NULL DEFAULT '',
  created_at  INTEGER NOT NULL,
  expires_at  INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS trusted_user ON trusted_devices(user_id);

-- Every vault record (item, folder, settings) is an opaque encrypted blob.
-- The server never sees titles, usernames, URLs or passwords.
CREATE TABLE IF NOT EXISTS records (
  user_id    TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  kind       TEXT NOT NULL,
  id         TEXT NOT NULL,
  data       TEXT NOT NULL,
  revision   INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  PRIMARY KEY (user_id, kind, id)
);

-- Secure share links. data is encrypted with a key that only the link holds (after the #),
-- meta (which entry it was) with the owner's vault key: the server can read neither.
CREATE TABLE IF NOT EXISTS shares (
  id          TEXT PRIMARY KEY,
  user_id     TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  data        TEXT NOT NULL,
  meta        TEXT NOT NULL,
  created_at  INTEGER NOT NULL,
  expires_at  INTEGER NOT NULL,
  views_left  INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS shares_user ON shares(user_id);

-- WhatsApp alerts about the account. The token (only its hash is kept) is in the alert's
-- "not you?" link and can do one thing: sign out the session that triggered the alert.
CREATE TABLE IF NOT EXISTS login_alerts (
  token_hash  TEXT PRIMARY KEY,
  user_id     TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  session_id  TEXT NOT NULL,
  kind        TEXT NOT NULL,
  device      TEXT NOT NULL DEFAULT '',
  ip          TEXT NOT NULL DEFAULT '',
  country     TEXT NOT NULL DEFAULT '',
  created_at  INTEGER NOT NULL,
  expires_at  INTEGER NOT NULL,
  used_at     INTEGER
);
CREATE INDEX IF NOT EXISTS login_alerts_user ON login_alerts(user_id);

-- Trusted family: who may read the vault if its owner dies, after asking and waiting. protected_key is
-- the vault key encrypted with the code on that person's card, meta (their name) with the vault key.
CREATE TABLE IF NOT EXISTS family (
  id            TEXT PRIMARY KEY,
  user_id       TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  code_hash     TEXT NOT NULL UNIQUE,   -- sha256 of a key derived from the code (160 random bits)
  protected_key TEXT NOT NULL,
  meta          TEXT NOT NULL,
  wait_days     INTEGER NOT NULL,
  created_at    INTEGER NOT NULL,
  requested_at  INTEGER,                -- they asked; the wait counts from here
  opened_at     INTEGER,                -- the wait ended and they opened the vault
  refused_at    INTEGER,                -- the owner's last refusal
  told          TEXT                    -- last WhatsApp message about this request
);
CREATE INDEX IF NOT EXISTS family_user ON family(user_id);

-- How many times each app was downloaded, per day and version. No addresses, nobody's identity.
CREATE TABLE IF NOT EXISTS downloads (
  day      TEXT NOT NULL,       -- YYYY-MM-DD in the server's display time zone
  name     TEXT NOT NULL,       -- android | extension
  version  TEXT NOT NULL,
  n        INTEGER NOT NULL,
  PRIMARY KEY (day, name, version)
);
`;

// Columns added after the first release; added in place on older databases.
const USER_COLUMNS = {
  phone: 'TEXT',                       // verified WhatsApp number, E.164
  otp_enabled: 'INTEGER NOT NULL DEFAULT 0',
  license_key: 'TEXT',
  sub_state: 'TEXT',                   // trial | active | expired (cached from licensor)
  sub_until: 'INTEGER',                // trial end or licence expiry, ms
  sub_reason: 'TEXT',
  sub_checked_at: 'INTEGER',
  login_alerts: 'INTEGER NOT NULL DEFAULT 1', // WhatsApp message at every sign-in (needs a verified number)
  lang: 'TEXT',                        // ar | en, for messages; from the last sign-in
  license_req_id: 'INTEGER',           // this account's activation request in licensor
  license_req_state: 'TEXT',           // pending | approved | rejected | gone
};

export function openDb(file) {
  const db = new DatabaseSync(file);
  db.exec('PRAGMA journal_mode = WAL;');
  db.exec('PRAGMA foreign_keys = ON;');
  db.exec('PRAGMA busy_timeout = 5000;');
  db.exec(SCHEMA);
  const have = new Set(db.prepare('PRAGMA table_info(users)').all().map((c) => c.name));
  for (const [name, type] of Object.entries(USER_COLUMNS)) {
    if (!have.has(name)) db.exec(`ALTER TABLE users ADD COLUMN ${name} ${type}`);
  }
  return db;
}

/** Run fn inside a transaction. */
export function tx(db, fn) {
  db.exec('BEGIN IMMEDIATE');
  try {
    const out = fn();
    db.exec('COMMIT');
    return out;
  } catch (err) {
    db.exec('ROLLBACK');
    throw err;
  }
}
