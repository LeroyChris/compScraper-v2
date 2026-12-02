// infolombait.com adapter (port of src/sources/infolombait.py).
import * as cheerio from "cheerio";
import type { Http } from "../http.ts";
import { isExpired, normalizeUrl } from "../normalize.ts";
import type { RawCompetition } from "../types.ts";
import { buildRecord, fetchArticle, isStale, recordId } from "./article.ts";
import type { Source } from "./base.ts";

const BASE_URL = "https://www.infolombait.com";
const GRACE_DAYS = 0;

interface Entry { title: string; url: string; updated: string | null }

export function parseListPage(html: string): Entry[] {
  const $ = cheerio.load(html);
  const entries: Entry[] = [];
  $("article").each((_, article) => {
    const $a = $(article);
    const anchor = $a.find("h2.entry-title a").first().length ? $a.find("h2.entry-title a").first() : $a.find("a[href]").first();
    if (!anchor.length) return;
    const timeTag = $a.find("abbr.published.timeago").first();
    entries.push({
      title: anchor.text().trim(),
      url: anchor.attr("href") ?? "",
      updated: timeTag.attr("title") ?? null,
    });
  });
  return entries;
}

export const infolombait: Source = {
  id: "infolombait",
  ownDomain: "infolombait.com",
  async scrape(limit, knownUrls, http) {
    const records: RawCompetition[] = [];
    const seen = new Set<string>();
    let nextUrl = BASE_URL;

    for (let page = 1; page <= 5; page++) {
      if (records.length >= limit) break;
      const html = await http.getText(nextUrl);
      if (!html) break;
      const entries = parseListPage(html);
      if (!entries.length) break;

      for (const entry of entries) {
        if (records.length >= limit) break;
        const url = entry.url;
        if (seen.has(url) || knownUrls.has(normalizeUrl(url))) continue;
        seen.add(url);

        await http.sleep();
        const article = await fetchArticle(url, http);
        if (!article) continue;
        const record = buildRecord(article, recordId("infolombait", url), "infolombait", this.ownDomain);
        if (isStale(article.text, article.title, url, record.deadline) || isExpired(record.deadline, GRACE_DAYS)) continue;
        records.push(record);
      }

      const last = entries[entries.length - 1].updated;
      if (!last) break;
      nextUrl = `${BASE_URL}/search?updated-max=${encodeURIComponent(last)}&max-results=6#PageNo=${page + 1}`;
    }
    return records;
  },
};
