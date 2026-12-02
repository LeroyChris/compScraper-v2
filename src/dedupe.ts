// Port of src/dedupe.py: URL key + fuzzy title+deadline match.
import type { Competition } from "./types.ts";

export const STOPWORDS = new Set([
  "lomba", "kompetisi", "competition", "fest", "festival", "nasional", "national",
  "international", "internasional", "tahun", "tingkat", "mahasiswa", "event", "fair",
  "2024", "2025", "2026", "2027", "ke", "dan", "di", "the", "of", "and", "se", "indonesia",
  "open", "call", "paper", "program", "2028", "2029", "seminar", "workshop",
  "hadiah", "gratis", "juta", "jutaan", "jt", "ribu", "rp", "idr", "bonus",
]);

export const JACCARD_THRESHOLD = 0.7;
export const DEADLINE_PROXIMITY_HOURS = 4;

export function normalizeTitleTokens(title: string): Set<string> {
  const clean = (title ?? "").toLowerCase().replace(/[^a-z0-9\s]/g, " ");
  return new Set(clean.split(/\s+/).filter((t) => t.length > 2 && !STOPWORDS.has(t)));
}

/** Stored in the DB row as title_norm for the secondary dedup key. */
export function normalizeTitle(title: string): string {
  return [...normalizeTitleTokens(title)].sort().join(" ");
}

export function jaccard(a: Set<string>, b: Set<string>): number {
  if (!a.size || !b.size) return 0;
  let inter = 0;
  for (const t of a) if (b.has(t)) inter++;
  return inter / (a.size + b.size - inter);
}

export function deadlinesProximate(d1: string | null, d2: string | null, maxHours = DEADLINE_PROXIMITY_HOURS): boolean {
  if (!d1 || !d2) return true;
  const parse = (s: string) => Date.parse(s.length > 10 ? s : `${s.slice(0, 10)}T00:00:00Z`);
  const t1 = parse(d1);
  const t2 = parse(d2);
  if (Number.isNaN(t1) || Number.isNaN(t2)) return true;
  return Math.abs(t1 - t2) <= maxHours * 3600000;
}

export interface KnownEntry { title: string; deadline: string | null }

/** True when `candidate` duplicates a known row or an earlier item this run. */
export function isDuplicate(
  candidate: Pick<Competition, "source_url" | "title" | "deadline">,
  knownUrls: Set<string>,
  knownEntries: KnownEntry[],
  seen: Array<{ source_url: string; title: string; deadline: string | null }> = [],
): boolean {
  if (candidate.source_url && candidate.source_url !== "-" && knownUrls.has(candidate.source_url)) return true;

  const tokens = normalizeTitleTokens(candidate.title);
  for (const e of knownEntries) {
    if (jaccard(tokens, normalizeTitleTokens(e.title)) >= JACCARD_THRESHOLD && deadlinesProximate(candidate.deadline, e.deadline)) {
      return true;
    }
  }
  for (const s of seen) {
    if (candidate.source_url && candidate.source_url !== "-" && s.source_url === candidate.source_url) return true;
    if (jaccard(tokens, normalizeTitleTokens(s.title)) >= JACCARD_THRESHOLD && deadlinesProximate(candidate.deadline, s.deadline)) {
      return true;
    }
  }
  return false;
}
