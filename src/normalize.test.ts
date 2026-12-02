import { test } from "node:test";
import assert from "node:assert/strict";
import {
  parseIndonesianDate, isExpired, normalizeUrl, guessFee, guessLocation,
  guessOrganizer, extractIgHandle, extractDeadlineFromText, splitLinks, htmlToText,
} from "./normalize.ts";

test("parseIndonesianDate handles Indonesian, ranges and numeric formats", () => {
  assert.equal(parseIndonesianDate("deadline 26 Oktober 2026").iso, "2026-10-26");
  assert.equal(parseIndonesianDate("12 Sep - 26 Okt 2026").iso, "2026-10-26");
  assert.equal(parseIndonesianDate("10-10-2026").iso, "2026-10-10");
  assert.equal(parseIndonesianDate("2026-03-05").iso, "2026-03-05");
  assert.equal(parseIndonesianDate("tanpa tanggal").iso, null);
  assert.equal(parseIndonesianDate("31 Februari 2026").iso, null);
  assert.equal(parseIndonesianDate("").iso, null);
});

test("parseIndonesianDate resolves bare dates with a year hint", () => {
  assert.equal(parseIndonesianDate("26 Okt", 2026).iso, "2026-10-26");
});

test("isExpired compares on whole days", () => {
  assert.equal(isExpired("2000-01-01"), true);
  assert.equal(isExpired("2999-01-01"), false);
  assert.equal(isExpired(null), false);
});

test("normalizeUrl strips tracking params and trailing slash", () => {
  assert.equal(normalizeUrl("https://Example.com/Event/?utm_source=x&a=1"), "https://example.com/Event?a=1");
  assert.equal(normalizeUrl("notaurl"), "-");
  assert.equal(normalizeUrl(""), "-");
});

test("guessFee / guessLocation", () => {
  assert.equal(guessFee("Biaya: GRATIS untuk umum"), "GRATIS");
  assert.equal(guessFee("Biaya Rp 150.000 per tim"), "Rp 150.000");
  assert.equal(guessFee("tidak disebut"), "-");
  assert.equal(guessLocation("dilaksanakan secara online via zoom"), "Online");
  assert.equal(guessLocation("offline tatap muka"), "Offline");
  assert.equal(guessLocation("online dan offline"), "Hybrid");
});

test("guessOrganizer picks an institution-like line", () => {
  assert.equal(guessOrganizer("HIMAGI Universitas Nusantara menyelenggarakan lomba"), "HIMAGI Universitas Nusantara menyelenggarakan lomba");
  assert.equal(guessOrganizer("lomba ini terbuka untuk siapa saja"), "-");
});

test("extractIgHandle resolves instagram profiles, not posts", () => {
  assert.equal(extractIgHandle("follow https://instagram.com/himagi.unesa"), "@himagi.unesa");
  assert.equal(extractIgHandle("https://instagram.com/p/ABC123"), null);
  assert.equal(extractIgHandle("no socials here"), null);
});

test("extractDeadlineFromText finds labelled deadlines", () => {
  assert.equal(extractDeadlineFromText("Batas Pendaftaran: 30 November 2026"), "2026-11-30");
  assert.equal(extractDeadlineFromText("tidak ada info"), null);
});

test("splitLinks separates registration from guidebook", () => {
  const { registration, guide } = splitLinks(
    [
      { text: "Guidebook", url: "https://drive.google.com/file/xyz" },
      { text: "Daftar Sekarang", url: "https://forms.gle/abc" },
    ],
    "infolomba.id",
  );
  assert.equal(registration, "https://forms.gle/abc");
  assert.equal(guide, "https://drive.google.com/file/xyz");
});

test("htmlToText flattens tags and normalizes NFKC", () => {
  assert.equal(htmlToText("<p>Halo&nbsp;<b>Dunia</b></p>"), "Halo Dunia");
});
