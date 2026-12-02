// infolomba.id adapter (port of src/sources/infolomba.py).
import * as cheerio from "cheerio";
import type { Http } from "../http.ts";
import { extractDeadlineFromText, extractIgHandle, isExpired, normalizeUrl, parseIndonesianDate, sanitizeText, splitLinks, type LinkRef } from "../normalize.ts";
import type { RawCompetition } from "../types.ts";
import type { Source } from "./base.ts";

const BASE_URL = "https://infolomba.id";
const LIST_URL = `${BASE_URL}/events?sort=Default&title=&peserta=5&lokasi=Semua+Lokasi&kategori=Semua+Kategori`;
const PAGINATION_URL = `${BASE_URL}/load-event-2`;
const DETAIL_URL = `${BASE_URL}/load-details`;
const PAGE_SIZE = 5;
const GRACE_DAYS = 0;
const ONCLICK_RE = /loadDetailsEvent\((\d+),\s*['"]([^'"]+)['"]/;

const flat = (s: string) => s.replace(/\s+/g, " ").trim();

interface Card { eventId: string; seoSlug: string; deadline: string | null; canonical: string }

export function parseEventCards(html: string): Card[] {
  const $ = cheerio.load(html);
  const events: Card[] = [];
  const seen = new Set<string>();
  $(".event-container").each((_, card) => {
    const $card = $(card);
    const anchor = $card.find("a[onclick]").first();
    if (!anchor.length) return;
    const match = ONCLICK_RE.exec(anchor.attr("onclick") ?? "");
    if (!match) return;
    const [, eventId, slug] = match;
    if (seen.has(eventId)) return;
    seen.add(eventId);
    const rawDate = $card.find(".tanggal").first().text().trim();
    events.push({
      eventId,
      seoSlug: slug,
      deadline: parseIndonesianDate(rawDate).iso,
      canonical: `${BASE_URL}/${slug}-${eventId}`,
    });
  });
  return events;
}

export function buildDetailRecord(
  html: string,
  eventId: string,
  seoSlug: string,
  fallbackDeadline: string | null,
  ownDomain: string,
): RawCompetition {
  const $ = cheerio.load(html);
  const pick = (sels: string[]) => {
    for (const sel of sels) {
      const el = $(sel).first();
      if (el.length) return el;
    }
    return null;
  };

  const title = sanitizeText(pick([".event-title", "h1", "h2", "h3"])?.text() ?? "", `Event ${eventId}`);
  const organizer = sanitizeText(pick([".penyelenggara span:last-child", ".penyelenggara"])?.text() ?? "", "Hubungi Penyelenggara");
  const location = sanitizeText(pick([".lokasi"])?.text() ?? "", "-");
  const fee = sanitizeText(pick([".biaya"])?.text() ?? "", "-");
  const descEl = pick([".description-body", "div.entry-content"]);
  const description = descEl ? flat(descEl.text()) : "";

  const canonical = seoSlug ? `${BASE_URL}/${seoSlug}-${eventId}` : `${BASE_URL}/${eventId}`;

  const links: LinkRef[] = [];
  if (descEl) {
    descEl.find("a[href]").each((_, a) => {
      links.push({ text: $(a).text().trim().toLowerCase(), url: ($(a).attr("href") ?? "").trim() });
    });
  }
  const { registration } = splitLinks(links, ownDomain);

  let deadline = fallbackDeadline;
  const fromBody = extractDeadlineFromText(description);
  if (fromBody) deadline = fromBody;
  if (!deadline) deadline = parseIndonesianDate(fee).iso;

  return {
    id: `infolomba_${eventId}`,
    sourceId: "infolomba",
    title,
    organizer,
    location,
    fee,
    deadline,
    registrationUrl: normalizeUrl(registration !== "-" ? registration : canonical),
    sourceUrl: normalizeUrl(canonical),
    igHandle: extractIgHandle(`${links.map((l) => l.url).join(" ")} ${description}`),
    description,
  };
}

async function fetchListPage(http: Http, pageIndex: number): Promise<Card[]> {
  if (pageIndex === 0) {
    const html = await http.getText(LIST_URL);
    return html ? parseEventCards(html) : [];
  }
  const resp = await http.postForm(
    PAGINATION_URL,
    { start: String(pageIndex * PAGE_SIZE), sort: "Default", title: "", peserta: "5", lokasi: "Semua Lokasi", kategori: "Semua Kategori" },
    { "X-Requested-With": "XMLHttpRequest", Referer: LIST_URL },
  );
  if (!resp) return [];
  try {
    const payload = (await resp.json()) as { html?: string };
    return parseEventCards(payload.html ?? "");
  } catch {
    return [];
  }
}

export const infolomba: Source = {
  id: "infolomba",
  ownDomain: "infolomba.id",
  async scrape(limit, knownUrls, http) {
    const records: RawCompetition[] = [];
    const seen = new Set<string>();

    for (let page = 0; page < 7; page++) {
      if (records.length >= limit) break;
      const events = await fetchListPage(http, page);
      if (!events.length) break;

      for (const ev of events) {
        if (records.length >= limit) break;
        if (knownUrls.has(normalizeUrl(ev.canonical)) || seen.has(ev.eventId)) continue;
        if (isExpired(ev.deadline, GRACE_DAYS)) continue;

        await http.sleep();
        const resp = await http.postForm(DETAIL_URL, { event_id: ev.eventId }, { "X-Requested-With": "XMLHttpRequest", Origin: BASE_URL, Referer: LIST_URL });
        if (!resp) continue;
        let html = "";
        try {
          html = ((await resp.json()) as { html?: string }).html ?? "";
        } catch {
          continue;
        }
        if (!html) continue;

        seen.add(ev.eventId);
        records.push(buildDetailRecord(html, ev.eventId, ev.seoSlug, ev.deadline, this.ownDomain));
      }
    }
    return records;
  },
};
