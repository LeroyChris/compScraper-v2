// logikaui.id adapter (port of src/sources/generic.py, single configured site).
import * as cheerio from "cheerio";
import type { Http } from "../http.ts";
import { isExpired, normalizeUrl } from "../normalize.ts";
import type { RawCompetition } from "../types.ts";
import { buildRecord, fetchArticle, isStale, recordId } from "./article.ts";
import type { Source } from "./base.ts";

const BASE_URL = "https://www.logikaui.id";
const LIST_URL = `${BASE_URL}/`;
const LINK_PATTERN = /^\/competitions\//;
const GRACE_DAYS = 0;

export function listingUrls(html: string): string[] {
  const $ = cheerio.load(html);
  const urls: string[] = [];
  $("a[href]").each((_, a) => {
    const href = $(a).attr("href") ?? "";
    if (!LINK_PATTERN.test(href)) return;
    const absolute = new URL(href, BASE_URL).toString();
    if (!urls.includes(absolute)) urls.push(absolute);
  });
  return urls;
}

export const logikaui: Source = {
  id: "logikaui",
  ownDomain: "logikaui.id",
  async scrape(limit, knownUrls, http) {
    const records: RawCompetition[] = [];
    const html = await http.getText(LIST_URL);
    if (!html) return records;

    const seen = new Set<string>();
    for (const url of listingUrls(html)) {
      if (records.length >= limit) break;
      if (seen.has(url) || knownUrls.has(normalizeUrl(url))) continue;
      seen.add(url);

      await http.sleep();
      const article = await fetchArticle(url, http);
      if (!article) continue;
      const slug = url.replace(/\/+$/, "").split("/").pop() ?? "";
      const record = buildRecord(article, `${this.id}_${slug}`, this.id, this.ownDomain);
      if (isStale(article.text, article.title, url, record.deadline) || isExpired(record.deadline, GRACE_DAYS)) continue;
      records.push(record);
    }
    return records;
  },
};
