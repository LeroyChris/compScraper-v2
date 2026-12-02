import { test } from "node:test";
import assert from "node:assert/strict";
import { parseEventCards, buildDetailRecord } from "./infolomba.ts";
import { parseCards } from "./luarkampus.ts";
import { fetchPagePayload, eventsFromPayload } from "./puspresnas.ts";
import { parseListPage } from "./infolombait.ts";
import { locs, isRecent } from "./informasilomba.ts";
import { listingUrls } from "./logikaui.ts";
import { fetchArticle, buildRecord, isStale } from "./article.ts";

const stubHttp = (html: string) => ({ getText: async () => html }) as any;

test("infolomba parses listing cards", () => {
  const html = `
    <div class="event-container">
      <a onclick="loadDetailsEvent(2121,'national-north-sumatera-investment-festival-5-0')">x</a>
      <span class="tanggal">26 Oktober 2026</span>
    </div>`;
  const cards = parseEventCards(html);
  assert.equal(cards.length, 1);
  assert.equal(cards[0].eventId, "2121");
  assert.equal(cards[0].deadline, "2026-10-26");
  assert.equal(cards[0].canonical, "https://infolomba.id/national-north-sumatera-investment-festival-5-0-2121");
});

test("infolomba builds a record from the detail modal", () => {
  const html = `
    <div class="event-title">PROBE 2026</div>
    <div class="penyelenggara"><span>x</span><span>BEM FKG Universitas Mulawarman</span></div>
    <div class="biaya">Rp 85.000</div>
    <div class="description-body">Batas Pendaftaran: 20 Okt 2026. Daftar di
      <a href="https://forms.gle/probe">Daftar Sekarang</a>.</div>`;
  const rec = buildDetailRecord(html, "2149", "probe-2026", null, "infolomba.id");
  assert.equal(rec.title, "PROBE 2026");
  assert.equal(rec.organizer, "BEM FKG Universitas Mulawarman");
  assert.equal(rec.deadline, "2026-10-20");
  assert.equal(rec.registrationUrl, "https://forms.gle/probe");
});

test("luarkampus parses event cards", () => {
  const html = `
    <a href="https://luarkampus.id/events/123">
      <p class="font-bold">Lomba Karya Tulis</p>
      <span class="font-semibold line-clamp-1">HIMA Fisip</span>
      <span>Deadline: <b>26 Okt 2026</b></span>
      <span>Mulai: <b>1 Sep 2026</b></span>
      <span>Tingkat</span><span>SMA</span>
    </a>`;
  const recs = parseCards(html);
  assert.equal(recs.length, 1);
  assert.equal(recs[0].id, "luarkampus_123");
  assert.equal(recs[0].deadline, "2026-10-26");
  assert.equal(recs[0].organizer, "HIMA Fisip");
});

test("puspresnas decodes the data-page payload", async () => {
  const payload = { props: { data: { month: [{ bulan: "Jan", event: [{ id: 7, nama_event: "Olimpiade Sains", end: "2999-01-01", link: "https://x.id/daftar" }] }] } } };
  const html = `<div data-page="${JSON.stringify(payload).replace(/"/g, "&quot;")}"></div>`;
  const parsed = await fetchPagePayload(stubHttp(html), "https://x");
  assert.ok(parsed);
  const events = eventsFromPayload(parsed!);
  assert.equal(events.length, 1);
  assert.equal(events[0].nama_event, "Olimpiade Sains");
});

test("infolombait parses article list entries", () => {
  const html = `<article><h2 class="entry-title"><a href="https://x/1">Lomba A</a></h2>
    <abbr class="published timeago" title="2026-05-01T00:00:00Z"></abbr></article>`;
  const entries = parseListPage(html);
  assert.equal(entries.length, 1);
  assert.equal(entries[0].updated, "2026-05-01T00:00:00Z");
});

test("informasilomba sitemap helpers", () => {
  assert.deepEqual(locs(`<urlset><url><loc>https://x/2026/05/a</loc></url></urlset>`), ["https://x/2026/05/a"]);
  assert.equal(isRecent("https://x/2026/05/a", 2025), true);
  assert.equal(isRecent("https://x/2017/05/a", 2025), false);
});

test("logikaui extracts listing links", () => {
  const urls = listingUrls(`<a href="/competitions/nsc-2026">a</a><a href="/other">b</a>`);
  assert.deepEqual(urls, ["https://www.logikaui.id/competitions/nsc-2026"]);
});

test("article fetch + buildRecord fills fields from prose", async () => {
  const html = `
    <h1 class="entry-title">National Essay 2026</h1>
    <div class="entry-content">Universitas Cakrawala menyelenggarakan lomba esai.
      Batas Pendaftaran: 30 November 2026. Biaya: GRATIS.
      <a href="https://forms.gle/abc">Daftar</a></div>`;
  const article = await fetchArticle("https://www.informasilomba.com/2026/05/national-essay", stubHttp(html));
  assert.ok(article);
  const rec = buildRecord(article!, "informasilomba_202605_national-essay", "informasilomba", "informasilomba.com");
  assert.equal(rec.title, "National Essay 2026");
  assert.equal(rec.deadline, "2026-11-30");
  assert.equal(rec.fee, "GRATIS");
  assert.equal(rec.registrationUrl, "https://forms.gle/abc");
});

test("isStale drops old-year titles", () => {
  assert.equal(isStale("lomba 2020", "Lomba 2020", "https://x/2026/05/a", null), true);
  assert.equal(isStale("teks", "Lomba Baru", "https://x/2026/05/a", "2026-12-01"), false);
});

test("article buildRecord picks up the organizer Instagram from links", async () => {
  const html = `
    <h1 class="entry-title">Lomba Film 2026</h1>
    <div class="entry-content">Ikuti lomba film.
      <a href="https://instagram.com/himafilm.ui">Instagram kami</a></div>`;
  const article = await fetchArticle("https://www.informasilomba.com/2026/05/lomba-film", stubHttp(html));
  const rec = buildRecord(article!, "informasilomba_202605_lomba-film", "informasilomba", "informasilomba.com");
  assert.equal(rec.igHandle, "@himafilm.ui");
});
