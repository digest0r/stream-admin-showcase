-- One recurring stream is a profile; everything it plans, streams and stores belongs to it (ADR-0007).
CREATE TABLE profiles (
  id TEXT PRIMARY KEY NOT NULL,
  name TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);

INSERT INTO profiles (id, name) VALUES ('default', 'Default');

-- Configuration: instance settings, a profile's settings, and secrets encrypted by the Worker (ADR-0005).
CREATE TABLE settings (
  key TEXT PRIMARY KEY NOT NULL,
  value TEXT NOT NULL,
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);

CREATE TABLE profile_settings (
  profile_id TEXT NOT NULL REFERENCES profiles(id),
  key TEXT NOT NULL,
  value TEXT NOT NULL,
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  PRIMARY KEY (profile_id, key)
);

CREATE TABLE secrets (
  name TEXT PRIMARY KEY NOT NULL,
  ciphertext TEXT NOT NULL,
  iv TEXT NOT NULL,
  last4 TEXT NOT NULL,
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  updated_by TEXT
);

-- Accounts and revocable browser sessions, layered behind Cloudflare Access (ADR-0006).
CREATE TABLE users (
  id TEXT PRIMARY KEY NOT NULL,
  email TEXT NOT NULL COLLATE NOCASE UNIQUE,
  role TEXT NOT NULL CHECK (role IN ('admin', 'scheduler')),
  -- Empty for an invited scheduler who has not set a password yet.
  password_hash TEXT NOT NULL,
  active INTEGER NOT NULL DEFAULT 1 CHECK (active IN (0, 1)),
  failed_attempts INTEGER NOT NULL DEFAULT 0,
  locked_until TEXT,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  created_by TEXT NOT NULL
);

CREATE TABLE sessions (
  token_hash TEXT PRIMARY KEY NOT NULL,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  last_used_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  expires_at TEXT NOT NULL
);

CREATE INDEX sessions_user_id ON sessions(user_id);
CREATE INDEX sessions_expires_at ON sessions(expires_at);

CREATE TRIGGER users_keep_one_active_admin
BEFORE UPDATE OF role, active ON users
WHEN OLD.role = 'admin' AND OLD.active = 1
  AND (NEW.role <> 'admin' OR NEW.active <> 1)
  AND (SELECT COUNT(*) FROM users WHERE role = 'admin' AND active = 1) <= 1
BEGIN
  SELECT RAISE(ABORT, 'last active admin');
END;

-- Where keys stream to. Example hosts: replace them with the servers of your networks.
CREATE TABLE networks (
  id TEXT PRIMARY KEY NOT NULL CHECK (id IN ('alpha', 'beta', 'custom')),
  name TEXT NOT NULL,
  -- Empty for a network whose keys are full RTMP URLs.
  rtmp_base_url TEXT NOT NULL
);

INSERT INTO networks (id, name, rtmp_base_url) VALUES
  ('alpha', 'Alpha', 'rtmps://ingest.alpha.example:443/live/'),
  ('beta', 'Beta', 'rtmp://ingest.beta.example/live/'),
  ('custom', 'Custom RTMP', '');

-- One row per destination per day.
CREATE TABLE stream_keys (
  id TEXT PRIMARY KEY NOT NULL,
  profile_id TEXT NOT NULL DEFAULT 'default' REFERENCES profiles(id),
  date TEXT NOT NULL,
  network TEXT NOT NULL REFERENCES networks(id),
  -- Erased (NULL) when the key is purged after the stream; hint and hmac stay as history.
  key_ciphertext TEXT,
  key_iv TEXT,
  key_hmac TEXT NOT NULL,
  key_hint TEXT NOT NULL,
  event_url TEXT NOT NULL DEFAULT '',
  account TEXT NOT NULL,
  source TEXT NOT NULL CHECK (source IN ('form', 'admin')),
  status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'disabled', 'used', 'purged')),
  submission_id TEXT UNIQUE,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  updated_by TEXT,
  UNIQUE (date, key_hmac)
);

CREATE INDEX stream_keys_date_status ON stream_keys(date, status);

-- Replay protection of the signed intake.
CREATE TABLE intake_nonces (
  nonce TEXT PRIMARY KEY NOT NULL,
  seen_at INTEGER NOT NULL
);

CREATE INDEX intake_nonces_seen_at ON intake_nonces(seen_at);

-- The video library and the in-app schedule.
CREATE TABLE videos (
  id TEXT PRIMARY KEY NOT NULL,
  name TEXT NOT NULL CHECK (length(trim(name)) BETWEEN 1 AND 250),
  duration_seconds INTEGER CHECK (duration_seconds > 0),
  video_link TEXT,
  failover_link TEXT,
  note TEXT CHECK (length(note) <= 500),
  hidden INTEGER NOT NULL DEFAULT 0 CHECK (hidden IN (0, 1))
);

CREATE INDEX videos_by_name ON videos(name COLLATE NOCASE, id);

CREATE TABLE schedule_entries (
  profile_id TEXT NOT NULL DEFAULT 'default' REFERENCES profiles(id),
  date TEXT NOT NULL,
  video_id TEXT NOT NULL REFERENCES videos(id),
  PRIMARY KEY (profile_id, date)
);

CREATE INDEX schedule_entries_date ON schedule_entries(date);

-- The automation's state for one date (ADR-0002).
CREATE TABLE stream_events (
  profile_id TEXT NOT NULL DEFAULT 'default' REFERENCES profiles(id),
  date TEXT NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('NO_STREAM', 'PLANNED', 'RUNNING', 'DONE', 'FAILED', 'SKIPPED')),
  reason TEXT,
  reason_notice TEXT,
  start_time TEXT,
  video_name TEXT,
  playlist_file_id TEXT,
  failover_file_id TEXT,
  playlist_source TEXT NOT NULL DEFAULT 'database' CHECK (playlist_source IN ('sheet', 'database')),
  -- The event's own copy of the profile's rundown, taken when it is decided.
  rundown TEXT,
  run_id TEXT,
  done_steps TEXT NOT NULL DEFAULT '[]',
  play_attempts INTEGER NOT NULL DEFAULT 0,
  play_verified INTEGER NOT NULL DEFAULT 0,
  was_playing INTEGER NOT NULL DEFAULT 0,
  -- Checks of the live video missed in a row, and when the current streak began (epoch ms).
  watch_misses INTEGER NOT NULL DEFAULT 0,
  watch_missing_since INTEGER,
  finished_at TEXT,
  lock_until INTEGER,
  decided_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  PRIMARY KEY (profile_id, date)
);

CREATE INDEX stream_events_date ON stream_events(date);

-- One rented server from order to deletion, and its log.
CREATE TABLE runs (
  id TEXT PRIMARY KEY NOT NULL,
  profile_id TEXT NOT NULL DEFAULT 'default' REFERENCES profiles(id),
  date TEXT NOT NULL,
  state TEXT NOT NULL CHECK (state IN ('PROVISIONING', 'READY', 'TEARDOWN', 'DONE', 'FAILED')),
  server_id TEXT,
  server_type TEXT,
  location TEXT,
  server_ip TEXT,
  hourly_price REAL,
  restream_id TEXT,
  verified_output_count INTEGER CHECK (verified_output_count >= 0),
  created_by TEXT,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  ready_at TEXT,
  ended_at TEXT,
  deleted_at TEXT,
  expires_at TEXT,
  outcome TEXT,
  outcome_notice TEXT
);

-- At most one unfinished run at a time: a second claim fails before any money is spent (ADR-0004).
CREATE UNIQUE INDEX runs_one_active ON runs((1)) WHERE state NOT IN ('DONE', 'FAILED');
-- D1 bills rows scanned, so every lookup of a cron tick or a dashboard poll has an index.
CREATE INDEX runs_created_at ON runs(created_at);
CREATE INDEX runs_ended_at ON runs(ended_at);
CREATE INDEX runs_date_created_by ON runs(date, created_by);

CREATE TABLE run_events (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  run_id TEXT NOT NULL REFERENCES runs(id),
  ts TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  level TEXT NOT NULL,
  message TEXT NOT NULL,
  -- The code and params behind the English message, so the dashboard can show it in its own language.
  notice TEXT
);

-- Carries the rowid (= id): `run_id = ? AND id > ?` seeks straight to the new events.
CREATE INDEX run_events_run_id ON run_events(run_id);

-- One alert per incident and channel, with its delivery and retraction retries.
CREATE TABLE alert_deliveries (
  incident TEXT NOT NULL,
  provider TEXT NOT NULL CHECK (provider IN ('telegram', 'slack')),
  message TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  next_at INTEGER,
  attempts INTEGER NOT NULL DEFAULT 0,
  message_id TEXT,
  retract_next_at INTEGER,
  retract_attempts INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (incident, provider)
);

CREATE INDEX alert_deliveries_due ON alert_deliveries(next_at) WHERE next_at IS NOT NULL;
CREATE INDEX alert_deliveries_created ON alert_deliveries(created_at);
CREATE INDEX alert_deliveries_retract_due ON alert_deliveries(retract_next_at) WHERE retract_next_at IS NOT NULL;
