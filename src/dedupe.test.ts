import { test } from "node:test";
import assert from "node:assert/strict";
import { isDuplicate, jaccard, normalizeTitleTokens, deadlinesProximate } from "./dedupe.ts";

const rec = (source_url: string, title: string, deadline: string | null = null) => ({ source_url, title, deadline });

test("same source URL is a duplicate", () => {
  assert.equal(isDuplicate(rec("https://a.com/1", "Lomba X"), new Set(["https://a.com/1"]), []), true);
});

test("fuzzy title with proximate deadline is a duplicate", () => {
  const known = [{ title: "National Data Hackathon 2026", deadline: "2026-11-15" }];
  assert.equal(isDuplicate(rec("https://b.com/2", "National Data Hackathon", "2026-11-15"), new Set(), known), true);
});

test("similar title but far deadline is not a duplicate", () => {
  const known = [{ title: "National Data Hackathon 2026", deadline: "2026-11-15" }];
  assert.equal(isDuplicate(rec("https://b.com/3", "National Data Hackathon", "2027-06-01"), new Set(), known), false);
});

test("distinct titles are not duplicates", () => {
  assert.equal(isDuplicate(rec("https://c.com/4", "Lomba Fotografi Kota"), new Set(), [{ title: "Robotik Nusantara", deadline: null }]), false);
});

test("in-run seen entries also dedupe", () => {
  const seen = [rec("https://d.com/5", "Lomba Esai Nasional", "2026-12-01")];
  assert.equal(isDuplicate(rec("https://d.com/5", "Lomba Esai Nasional", "2026-12-01"), new Set(), [], seen), true);
});

test("helpers behave", () => {
  assert.equal(jaccard(new Set(["a", "b"]), new Set(["a", "b"])), 1);
  assert.equal(deadlinesProximate("2026-01-01", "2026-01-01"), true);
  assert.equal(deadlinesProximate("2026-01-01", "2026-01-02"), false);
  assert.ok(normalizeTitleTokens("Lomba Kompetisi Nasional 2026").size === 0);
});
