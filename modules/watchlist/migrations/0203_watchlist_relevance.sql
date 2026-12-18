CREATE TABLE IF NOT EXISTS watchlist_relevance (
  article_id text NOT NULL,
  code text NOT NULL,
  score real NOT NULL,
  model text NOT NULL,
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (article_id, code)
);
