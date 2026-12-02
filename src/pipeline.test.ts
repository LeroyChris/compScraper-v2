import { test } from "node:test";
import assert from "node:assert/strict";
import { runPipeline, toCompetition } from "./pipeline.ts";
import { makeClassifier, type KeywordsData } from "./classify.ts";
import type { RawCompetition } from "./types.ts";
import type { Source } from "./sources/index.ts";

const classifier = makeClassifier({
  noise_patterns: ["\\b(lowongan kerja|beasiswa)\\b"],
  schools: { SEN: { keywords: { hackathon: 30 } } },
} as KeywordsData);

function fakeDb(initial: Array<Record<string, unknown>> = []) {
  const rows = [...initial];
  return {
    rows,
    prepare(sql: string) {
      return {
        async all() {
          if (sql.includes("source_url")) {
            return { results: rows.filter((r) => r.source_url).map((r) => ({ source_url: r.source_url })) };
          }
          return { results: rows.map((r) => ({ title: r.title, deadline: r.deadline })) };
        },
        bind(...args: unknown[]) {
          return { args };
        },
      };
    },
    async batch(stmts: Array<{ args: unknown[] }>) {
      for (const s of stmts) rows.push({ source_url: s.args[9], title: s.args[1], deadline: s.args[6] });
      return stmts.map(() => ({ meta: { changes: 1 } }));
    },
  } as unknown as D1Database;
}

const raw = (over: Partial<RawCompetition>): RawCompetition => ({
  id: "x_1", sourceId: "x", title: "National Hackathon 2026", organizer: "HIMA",
  location: "-", fee: "-", deadline: "2999-01-01", registrationUrl: "https://x/reg",
  sourceUrl: "https://x/1", igHandle: null, description: "hackathon untuk mahasiswa",
  ...over,
});

const source = (records: RawCompetition[]): Source => ({
  id: "x", ownDomain: "x",
  async scrape() { return records; },
});

test("toCompetition normalizes fields", () => {
  const c = toCompetition(raw({ title: "  Lomba  A  ", deadline: "not-a-date", igHandle: null }));
  assert.equal(c.title, "Lomba A");
  assert.equal(c.deadline, null);
  assert.equal(c.school, "UMUM");
});

test("pipeline writes fresh rows and drops noise/expired", async () => {
  const db = fakeDb();
  const s = source([
    raw({}),
    raw({ id: "x_2", sourceUrl: "https://x/2", title: "Lowongan Kerja Backend" }),
    raw({ id: "x_3", sourceUrl: "https://x/3", deadline: "2000-01-01" }),
  ]);
  const summary = await runPipeline(db, { sources: [s], classifier, limit: 10 });
  assert.equal(summary.found, 3);
  assert.equal(summary.written, 1);
  assert.equal(summary.noise, 1);
  assert.equal(summary.expired, 1);
});

test("pipeline dedupes against stored rows on a second run", async () => {
  const db = fakeDb();
  const s = source([raw({})]);
  await runPipeline(db, { sources: [s], classifier, limit: 10 });
  const second = await runPipeline(db, { sources: [s], classifier, limit: 10 });
  assert.equal(second.written, 0);
  assert.equal(second.duplicates, 1);
});
