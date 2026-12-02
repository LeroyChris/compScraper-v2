// luarkampus.id adapter (port of src/sources/luarkampus.py). Cards only; detail needs login.
import * as cheerio from "cheerio";
import type { Http } from "../http.ts";
import { extractIgHandle, isExpired, normalizeUrl, parseIndonesianDate, sanitizeText, splitLinks, type LinkRef } from "../normalize.ts";
import type { RawCompetition } from "../types.ts";
import type { Source } from "./base.ts";

const BASE_URL = "https://luarkampus.id";
const LIST_URL = `${BASE_URL}/events`;
const GRACE_DAYS = 0;
const FUNDED_RE = /fully\s*funded|gratis|free/i;
const flat = (s: string) => s.replace(/\s+/g, " ").trim();

export function parseCards(html: string): RawCompetition[] {
  const $ = cheerio.load(html);
  const records: RawCompetition[] = [];

  $('a[href*="luarkampus.id/events/"]').each((_, anchor) => {
    const $a = $(anchor);
    const url = $a.attr("href") ?? "";
    const eventId = url.replace(/\/+$/, "").split("/").pop() ?? "";
    if (!/^\d+$/.test(eventId)) return;

    const title = sanitizeText(($a.find("p.font-bold").first().length ? $a.find("p.font-bold").first() : $a.find("p").first()).text(), "");
    if (!title) return;

    const cardText = flat($a.text());

    let organizer = "-";
    const orgEl = $a.find("span.font-semibold.line-clamp-1").first();
    if (orgEl.length) organizer = sanitizeText(orgEl.text());

    let level = "-";
    const lm = /Tingkat\s+(.+?)(?:\s{2,}|\s+-\s+Fully|$)/.exec(cardText);
    if (lm) level = sanitizeText(lm[1]);

    const fee = FUNDED_RE.test(cardText) ? "GRATIS" : "-";

    let location = "-";
    const locIcon = $a.find('img[src*="location"]').first();
    if (locIcon.length) {
      const sibling = locIcon.next("span").first();
      if (sibling.length) location = sanitizeText(sibling.text());
    }

    const serialized = $.html($a);
    const dlMatch = /Deadline:[^<]*<b[^>]*>([^<]*)<\/b>/.exec(serialized);
    const deadline = parseIndonesianDate(dlMatch?.[1] ?? "-").iso;

    const links: LinkRef[] = [];
    $a.find("a[href]").each((_, a) => {
      const href = $(a).attr("href") ?? "";
      if (href.startsWith("http")) links.push({ text: $(a).text().trim().toLowerCase(), url: href });
    });
    const { registration } = splitLinks(links, "luarkampus.id");

    records.push({
      id: `luarkampus_${eventId}`,
      sourceId: "luarkampus",
      title,
      organizer,
      location,
      fee,
      deadline,
      registrationUrl: normalizeUrl(registration !== "-" ? registration : url),
      sourceUrl: normalizeUrl(url),
      igHandle: extractIgHandle(`${links.map((l) => l.url).join(" ")} ${cardText}`),
      description: level !== "-" ? `${level} | ${cardText.slice(0, 300)}` : cardText.slice(0, 300),
    });
  });
  return records;
}

export const luarkampus: Source = {
  id: "luarkampus",
  ownDomain: "luarkampus.id",
  async scrape(limit, knownUrls, http) {
    const records: RawCompetition[] = [];
    for (let page = 1; page <= 5; page++) {
      if (records.length >= limit) break;
      const html = await http.getText(`${LIST_URL}?page=${page}`);
      if (!html) break;
      const cards = parseCards(html);
      if (!cards.length) break;
      for (const record of cards) {
        if (records.length >= limit) break;
        if (knownUrls.has(record.sourceUrl) || isExpired(record.deadline, GRACE_DAYS)) continue;
        records.push(record);
      }
      await http.sleep();
    }
    return records;
  },
};
