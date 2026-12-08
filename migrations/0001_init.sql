-- גננת להיום – schema. All timestamps are epoch milliseconds; all calendar dates are Israel dates (YYYY-MM-DD).

CREATE TABLE users (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  phone TEXT NOT NULL UNIQUE,
  first_name TEXT NOT NULL,
  last_name TEXT NOT NULL,
  pass_hash TEXT NOT NULL,
  kind TEXT NOT NULL CHECK (kind IN ('seeker','teacher','admin')),
  seeker_type TEXT CHECK (seeker_type IN ('gan','parent')),
  status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active','blocked')),
  failed_logins INTEGER NOT NULL DEFAULT 0,
  locked_until INTEGER NOT NULL DEFAULT 0,
  consent_at INTEGER NOT NULL,
  created_at INTEGER NOT NULL
);

CREATE TABLE sessions (
  token_hash TEXT PRIMARY KEY,
  user_id INTEGER NOT NULL,
  created_at INTEGER NOT NULL,
  expires_at INTEGER NOT NULL
);
CREATE INDEX sessions_user ON sessions(user_id);

CREATE TABLE roles (id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT NOT NULL UNIQUE, active INTEGER NOT NULL DEFAULT 1, sort INTEGER NOT NULL DEFAULT 0);
CREATE TABLE towns (id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT NOT NULL UNIQUE, active INTEGER NOT NULL DEFAULT 1, sort INTEGER NOT NULL DEFAULT 0);
INSERT INTO roles (name, sort) VALUES ('גננת', 1), ('סייעת', 2), ('מטפלת', 3);
INSERT INTO towns (name, sort) VALUES ('רמלה', 1), ('לוד', 2), ('באר יעקב', 3);

CREATE TABLE profiles (
  user_id INTEGER PRIMARY KEY,
  role_id INTEGER NOT NULL,
  years INTEGER NOT NULL DEFAULT 0,
  quals_mask INTEGER NOT NULL DEFAULT 0,
  ages_mask INTEGER NOT NULL DEFAULT 0,
  langs_mask INTEGER NOT NULL DEFAULT 0,
  work_mask INTEGER NOT NULL DEFAULT 0,
  about TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','active','hidden','expired','rejected','blocked')),
  reject_reason TEXT NOT NULL DEFAULT '',
  report_hidden INTEGER NOT NULL DEFAULT 0,
  week TEXT NOT NULL DEFAULT '------',
  tomorrow_date TEXT,
  avail_updated_at INTEGER NOT NULL,
  created_at INTEGER NOT NULL,
  approved_at INTEGER
);
CREATE INDEX profiles_status ON profiles(status);

CREATE TABLE profile_towns (user_id INTEGER NOT NULL, town_id INTEGER NOT NULL, PRIMARY KEY (user_id, town_id));
CREATE INDEX profile_towns_town ON profile_towns(town_id);

CREATE TABLE special_dates (
  user_id INTEGER NOT NULL,
  date TEXT NOT NULL,
  state TEXT NOT NULL CHECK (state IN ('yes','no')),
  part TEXT NOT NULL DEFAULT 'f' CHECK (part IN ('m','a','f')),
  PRIMARY KEY (user_id, date)
);
CREATE INDEX special_dates_date ON special_dates(date);

CREATE TABLE favorites (user_id INTEGER NOT NULL, teacher_id INTEGER NOT NULL, created_at INTEGER NOT NULL, PRIMARY KEY (user_id, teacher_id));

CREATE TABLE reveals (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  seeker_id INTEGER NOT NULL,
  teacher_id INTEGER NOT NULL,
  day TEXT NOT NULL,
  channel TEXT NOT NULL DEFAULT 'wa',
  created_at INTEGER NOT NULL,
  UNIQUE (seeker_id, teacher_id, day)
);
CREATE INDEX reveals_teacher ON reveals(teacher_id, created_at);
CREATE INDEX reveals_seeker_day ON reveals(seeker_id, day);

CREATE TABLE blocks (blocker_id INTEGER NOT NULL, blocked_id INTEGER NOT NULL, created_at INTEGER NOT NULL, PRIMARY KEY (blocker_id, blocked_id));
CREATE INDEX blocks_blocked ON blocks(blocked_id);

CREATE TABLE reports (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  reporter_id INTEGER,
  target_id INTEGER NOT NULL,
  target_kind TEXT NOT NULL CHECK (target_kind IN ('profile','seeker')),
  reason TEXT NOT NULL,
  text TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open','closed')),
  created_at INTEGER NOT NULL,
  closed_at INTEGER
);
CREATE INDEX reports_target ON reports(target_id, status);
CREATE INDEX reports_status ON reports(status);

CREATE TABLE reset_tokens (token_hash TEXT PRIMARY KEY, user_id INTEGER NOT NULL, expires_at INTEGER NOT NULL, used_at INTEGER);

CREATE TABLE settings (key TEXT PRIMARY KEY, value TEXT NOT NULL);
INSERT INTO settings (key, value) VALUES ('system_message', ''), ('maintenance', '0'), ('min_version', ''), ('admin_phone', ''), ('shell_version', '');

-- admin journal: never holds a phone number or a name
CREATE TABLE audit_log (id INTEGER PRIMARY KEY AUTOINCREMENT, at INTEGER NOT NULL, action TEXT NOT NULL, target_id INTEGER, detail TEXT NOT NULL DEFAULT '');

-- counters only (no personal data). town_id 0 = all searches
CREATE TABLE stats_daily (day TEXT NOT NULL, town_id INTEGER NOT NULL DEFAULT 0, searches INTEGER NOT NULL DEFAULT 0, zero INTEGER NOT NULL DEFAULT 0, PRIMARY KEY (day, town_id));
CREATE TABLE profile_views (teacher_id INTEGER NOT NULL, day TEXT NOT NULL, views INTEGER NOT NULL DEFAULT 0, PRIMARY KEY (teacher_id, day));

-- fixed-window rate limiting. key = action + hashed address / account id
CREATE TABLE rate (key TEXT NOT NULL, bucket INTEGER NOT NULL, count INTEGER NOT NULL DEFAULT 0, PRIMARY KEY (key, bucket));
