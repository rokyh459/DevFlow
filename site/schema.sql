-- People who left their email to download DevFlow. One row per email; `downloads` counts every download.
CREATE TABLE IF NOT EXISTS signups (
  email       TEXT PRIMARY KEY,
  first_seen  TEXT NOT NULL,
  last_seen   TEXT NOT NULL,
  first_pick  TEXT NOT NULL,   -- what they downloaded first: extension, windows, linux-appimage…
  last_pick   TEXT NOT NULL,
  downloads   INTEGER NOT NULL DEFAULT 1,
  updates     INTEGER NOT NULL DEFAULT 0,  -- 1 if they asked to hear about new versions
  country     TEXT
);
