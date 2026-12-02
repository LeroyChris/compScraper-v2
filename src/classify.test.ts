import { test } from "node:test";
import assert from "node:assert/strict";
import { makeClassifier, type KeywordsData } from "./classify.ts";

const data: KeywordsData = {
  noise_patterns: ["\\b(loker|lowongan kerja|beasiswa|webinar)\\b"],
  schools: {
    SEN: { keywords: { hackathon: 30, "machine learning": 25, robotik: 25 } },
    SBE: { keywords: { "business plan": 30, bisnis: 25 } },
  },
};

const c = makeClassifier(data);

test("drops noise content", () => {
  assert.equal(c.classify("Lowongan Kerja Backend Developer", "").isCompetition, false);
  assert.equal(c.classify("Info Beasiswa S1 2026", "").isCompetition, false);
});

test("classifies a competition to the strongest school", () => {
  assert.equal(c.classify("National Hackathon 2026", "").school, "SEN");
  assert.equal(c.classify("Business Plan Competition", "").school, "SBE");
});

test("title keywords outweigh description keywords", () => {
  const r = c.classify("Hackathon 2026", "lomba business plan untuk mahasiswa");
  assert.equal(r.school, "SEN");
});

test("no keyword match falls back to UMUM", () => {
  assert.equal(c.classify("Lomba Mewarnai Anak", "").school, "UMUM");
});
