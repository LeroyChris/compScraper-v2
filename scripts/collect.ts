// CLI scrape runner for schedulers outside Cloudflare (GitHub Actions / local cron).
// Scrapes the six sources, then POSTs the raw rows to the Worker's /api/ingest.
//
// Env: INGEST_URL, ADMIN_PASSWORD. Run: node scripts/collect.ts
import { buildSources } from "../src/sources/index.ts";
import { Http } from "../src/http.ts";
import type { RawCompetition } from "../src/types.ts";

const INGEST_URL = process.env.INGEST_URL;
const ADMIN_PASSWORD = process.env.ADMIN_PASSWORD;
const LIMIT = Number(process.env.MAX_ITEMS_PER_RUN ?? 40);

if (!INGEST_URL || !ADMIN_PASSWORD) {
  console.error("Missing INGEST_URL or ADMIN_PASSWORD");
  process.exit(1);
}

const http = new Http();
const raws: RawCompetition[] = [];

for (const source of buildSources()) {
  try {
    const records = await source.scrape(LIMIT, new Set<string>(), http);
    console.log(`[${source.id}] ${records.length} records`);
    raws.push(...records);
  } catch (err) {
    console.error(`[${source.id}] threw`, err instanceof Error ? err.message : String(err));
  }
}

console.log(`collected ${raws.length} raw rows -> ${INGEST_URL}`);
const res = await fetch(INGEST_URL, {
  method: "POST",
  headers: { "Content-Type": "application/json", Authorization: `Bearer ${ADMIN_PASSWORD}` },
  body: JSON.stringify({ items: raws }),
});
console.log(`ingest ${res.status}: ${await res.text()}`);
process.exit(res.ok ? 0 : 1);
