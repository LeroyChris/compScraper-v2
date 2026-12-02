CREATE TABLE IF NOT EXISTS competitions (
  id               TEXT PRIMARY KEY,
  title            TEXT NOT NULL,
  title_norm       TEXT NOT NULL,
  organizer        TEXT,
  location         TEXT,
  fee              TEXT,
  deadline         TEXT,
  school           TEXT NOT NULL,
  registration_url TEXT,
  source_url       TEXT,
  ig_handle        TEXT,
  scraped_at       TEXT NOT NULL,
  status           TEXT NOT NULL DEFAULT 'baru',
  created_at       TEXT NOT NULL,
  updated_at       TEXT NOT NULL
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_competitions_source_url
  ON competitions(source_url) WHERE source_url IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_competitions_title_deadline
  ON competitions(title_norm, deadline);
CREATE INDEX IF NOT EXISTS idx_competitions_status ON competitions(status);
CREATE INDEX IF NOT EXISTS idx_competitions_deadline ON competitions(deadline);
