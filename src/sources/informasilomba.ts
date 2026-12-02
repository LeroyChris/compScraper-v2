// informasilomba.com adapter (port of src/sources/informasilomba.py): sitemap driven.
import * as cheerio from "cheerio";
import type { Http } from "../http.ts";
import { isExpired, normalizeUrl } from "../normalize.ts";
import type { RawCompetition } from "../types.ts";
import { buildRecord, fetchArticle, isStale, recordId } from "./article.ts";
import type { Source } from "./base.ts";

const BASE_URL = "https://www.informasilomba.com";
const SITEMAP_URL = `${BASE_URL}/sitemap.xml`;
const GRACE_DAYS = 0;

export function locs(xml: string): string[] {
  const $ = cheerio.load(xml, { xmlMode: true });
  const urls: string[] = [];
  $("loc").each((_, tag) => { urls.push($(tag).text().trim()); });
  return urls;
}

/** Keep only posts from the current or previous calendar year. */
export function isRecent(url: string, minYear: number): boolean {
  const m = /\/(20\d{2})\/\d{1,2}\//.exec(url);
  return !!m && +m[1] >= minYear;
}

export const informasilomba: Source = {
  id: "informasilomba",
  ownDomain: "informasilomba.com",
  async scrape(limit, knownUrls, http) {
    const records: RawCompetition[] = [];
    const seen = new Set<string>();
    const minYear = new Date().getUTCFullYear() - 1;

    const sitemapIndex = await http.getText(SITEMAP_URL);
    if (!sitemapIndex) return records;

    for (const sitemap of locs(sitemapIndex)) {
      if (records.length >= limit) break;
      const xml = await http.getText(sitemap);
      if (!xml) continue;
      for (const url of locs(xml)) {
        if (records.length >= limit) break;
        if (seen.has(url) || knownUrls.has(normalizeUrl(url)) || !isRecent(url, minYear)) continue;
        seen.add(url);

        await http.sleep();
        const article = await fetchArticle(url, http);
        if (!article) continue;
        const record = buildRecord(article, recordId("informasilomba", url), "informasilomba", this.ownDomain);
        if (isStale(article.text, article.title, url, record.deadline) || isExpired(record.deadline, GRACE_DAYS)) continue;
        records.push(record);
      }
    }
    return records;
  },
};
