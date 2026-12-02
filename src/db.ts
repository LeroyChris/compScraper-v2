// D1 access helpers.
import type { Competition } from "./types.ts";
import type { KnownEntry } from "./dedupe.ts";

export interface CompetitionRow {
  id: string;
  title: string;
  title_norm: string;
  organizer: string;
  location: string;
  fee: string;
  deadline: string | null;
  school: string;
  registration_url: string;
  source_url: string;
  ig_handle: string | null;
  scraped_at: string;
  status: string;
}

/** Every known source_url, regardless of status (anti-leak). */
export async function knownUrls(db: D1Database): Promise<Set<string>> {
  const { results } = await db.prepare("SELECT source_url FROM competitions WHERE source_url IS NOT NULL").all<{ source_url: string }>();
  return new Set(results.map((r) => r.source_url));
}

/** Titles + deadlines for the fuzzy secondary key, including rejected rows. */
export async function knownEntries(db: D1Database): Promise<KnownEntry[]> {
  const { results } = await db.prepare("SELECT title, deadline FROM competitions").all<{ title: string; deadline: string | null }>();
  return results.map((r) => ({ title: r.title, deadline: r.deadline }));
}

export function toRow(c: Competition): CompetitionRow {
  return { ...c };
}

export async function insertCompetitions(db: D1Database, rows: CompetitionRow[]): Promise<number> {
  if (!rows.length) return 0;
  const stmt = db.prepare(
    `INSERT OR IGNORE INTO competitions
     (id, title, title_norm, organizer, location, fee, deadline, school,
      registration_url, source_url, ig_handle, scraped_at, status, created_at, updated_at)
     VALUES (?1,?2,?3,?4,?5,?6,?7,?8,?9,?10,?11,?12,?13,?12,?12)`,
  );
  const now = new Date().toISOString();
  const results = await db.batch(
    rows.map((r) =>
      stmt.bind(
        r.id, r.title, r.title_norm, r.organizer, r.location, r.fee, r.deadline, r.school,
        r.registration_url, r.source_url, r.ig_handle, now, r.status,
      ),
    ),
  );
  return results.reduce((n, r) => n + (r.meta?.changes ?? 0), 0);
}
