-- Splitr Stats. Apply with: npx wrangler d1 execute splitr-stats --remote --file schema.sql

-- Raw events, kept for 7 days (rolled up into `daily` every night)
CREATE TABLE IF NOT EXISTS events (
  ts INTEGER NOT NULL,        -- ms since epoch
  day TEXT NOT NULL,          -- UTC date, YYYY-MM-DD
  site TEXT NOT NULL,         -- web | app | android
  event TEXT NOT NULL,        -- view | open | download
  path TEXT NOT NULL,
  ref TEXT NOT NULL,          -- referring site's host, '' if none
  country TEXT NOT NULL,
  device TEXT NOT NULL,
  os TEXT NOT NULL,
  browser TEXT NOT NULL,
  visitor TEXT NOT NULL       -- hash that changes every day; no cookies, no IPs
);
CREATE INDEX IF NOT EXISTS events_day ON events (day, site);
CREATE INDEX IF NOT EXISTS events_ts ON events (ts);

-- One row per day, site, event and breakdown. visitors = distinct visitors that day.
CREATE TABLE IF NOT EXISTS daily (
  day TEXT NOT NULL,
  site TEXT NOT NULL,
  event TEXT NOT NULL,        -- view | open | download | * (all)
  dim TEXT NOT NULL,          -- total | path | ref | country | device | os | browser
  key TEXT NOT NULL,
  n INTEGER NOT NULL,
  visitors INTEGER NOT NULL,
  PRIMARY KEY (day, site, event, dim, key)
);

-- Today's random salt for the visitor hash; deleted after a day
CREATE TABLE IF NOT EXISTS salts (day TEXT PRIMARY KEY, salt TEXT NOT NULL);

-- Days already rolled up
CREATE TABLE IF NOT EXISTS rolled (day TEXT PRIMARY KEY);
