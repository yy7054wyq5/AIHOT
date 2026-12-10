CREATE TABLE IF NOT EXISTS watchlist_announcements (
  code text NOT NULL,
  announcement_id text NOT NULL,
  published_at timestamptz NOT NULL,
  seen_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (code, announcement_id)
);
