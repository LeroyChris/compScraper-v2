// Orchestration. The CPU-heavy scrape runs outside Workers (see scripts/collect.ts);
// the Worker only ingests already-scraped rows (cheap: normalize + classify + dedup).
import { isDuplicate, normalizeTitle, type KnownEntry } from "./dedupe.ts";
import { insertCompetitions, knownEntries, knownUrls } from "./db.ts";
import { Http } from "./http.ts";
import { KEYWORDS } from "./keywords.ts";
import { makeClassifier, type Classifier } from "./classify.ts";
import { extractIgHandle, isExpired, isValidDeadline, normalizeUrl, sanitizeText } from "./normalize.ts";
import { buildSources, type Source } from "./sources/index.ts";
import type { Competition, RawCompetition, School } from "./types.ts";

export interface Summary {
  found: number;
  written: number;
  duplicates: number;
  noise: number;
  expired: number;
  errors: number;
}

/** Normalize a raw scrape result into the stored shape. */
export function toCompetition(raw: RawCompetition): Competition {
  return {
    id: sanitizeText(raw.id, "-"),
    title: sanitizeText(raw.title),
    title_norm: normalizeTitle(raw.title),
    organizer: sanitizeText(raw.organizer),
    location: sanitizeText(raw.location),
    fee: sanitizeText(raw.fee),
    deadline: isValidDeadline(raw.deadline),
    school: "UMUM" as School,
    registration_url: normalizeUrl(raw.registrationUrl),
    source_url: normalizeUrl(raw.sourceUrl),
    ig_handle: raw.igHandle || extractIgHandle(`${raw.description} ${raw.registrationUrl} ${raw.organizer}`),
    scraped_at: new Date().toISOString(),
    status: "baru",
  };
}

/** Insert raw rows: deadline filter -> classify -> dedup -> D1. */
export async function ingestRaw(
  db: D1Database,
  raws: RawCompetition[],
  classifier: Classifier = makeClassifier(KEYWORDS),
): Promise<Summary> {
  const urls = await knownUrls(db);
  const entries: KnownEntry[] = await knownEntries(db);
  const seen: Array<{ source_url: string; title: string; deadline: string | null }> = [];
  const summary: Summary = { found: raws.length, written: 0, duplicates: 0, noise: 0, expired: 0, errors: 0 };
  const fresh: Competition[] = [];

  for (const raw of raws) {
    const rec = toCompetition(raw);
    if (isExpired(rec.deadline)) {
      summary.expired++;
      continue;
    }
    const result = classifier.classify(rec.title, raw.description ?? "");
    if (!result.isCompetition) {
      summary.noise++;
      continue;
    }
    rec.school = result.school;
    if (isDuplicate(rec, urls, entries, seen)) {
      summary.duplicates++;
      continue;
    }
    seen.push({ source_url: rec.source_url, title: rec.title, deadline: rec.deadline });
    if (rec.source_url !== "-") urls.add(rec.source_url);
    fresh.push(rec);
  }

  summary.written = await insertCompetitions(db, fresh);
  return summary;
}

export interface RunOptions {
  sources?: Source[];
  http?: Http;
  limit?: number;
  classifier?: Classifier;
}

/** Local/CLI runner: scrape here, then ingest. Not used by the Worker. */
export async function runPipeline(db: D1Database, opts: RunOptions = {}): Promise<Summary> {
  const http = opts.http ?? new Http();
  const sources = opts.sources ?? buildSources();
  const limit = opts.limit ?? 40;
  const raws: RawCompetition[] = [];
  let errors = 0;

  for (const source of sources) {
    try {
      raws.push(...(await source.scrape(limit, new Set<string>(), http)));
    } catch (err) {
      errors++;
      console.error(`[source] ${source.id} threw`, err instanceof Error ? err.message : String(err));
    }
  }

  const summary = await ingestRaw(db, raws, opts.classifier);
  summary.errors += errors;
  return summary;
}
