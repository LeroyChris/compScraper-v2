// Shared behaviour for article-per-competition sources (port of src/sources/article.py).
import * as cheerio from "cheerio";
import type { CheerioAPI } from "cheerio";
import { Http } from "../http.ts";
import {
  extractDeadlineFromText, extractIgHandle, guessFee, guessLocation, guessOrganizer, guessRegistrationDeadline,
  htmlToText, latestDatedEvent, normalizeUrl, sanitizeText, splitLinks, type LinkRef,
} from "../normalize.ts";
import type { RawCompetition } from "../types.ts";

export const STALE_ARTICLE_DAYS = 30;

const BARE_LINK_RE =
  /\b(?:daftar|pendaftaran|registrasi|formulir|form)\s*[:\-]?\s*((?:[a-z0-9-]+\.)+[a-z]{2,}(?:\/[^\s<>"']*)?)/gi;
const PUB_YEAR_RE = /\/(20\d{2})\/\d{1,2}\//;

export interface Article {
  url: string;
  title: string;
  text: string;
  links: LinkRef[];
}

export function pick($: CheerioAPI, selectors: string[]) {
  for (const sel of selectors) {
    const el = $(sel).first();
    if (el.length) return el;
  }
  return null;
}

/** Event year: from the title, else from the publication path (/2026/05/). */
export function yearHint(title: string, url: string): number | null {
  for (const text of [title, url]) {
    const m = /\b(20\d{2})\b/.exec(text ?? "");
    if (m) return +m[1];
  }
  return null;
}

export function recordId(sourceId: string, url: string): string {
  const m = /\/(20\d{2})\/(\d{1,2})\//.exec(url);
  const slug = url.replace(/\/+$/, "").split("/").pop()!.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "");
  const stamp = m ? `${m[1]}${m[2].padStart(2, "0")}` : "000000";
  return `${sourceId}_${stamp}_${slug.slice(0, 28)}`;
}

export async function fetchArticle(url: string, http: Http): Promise<Article | null> {
  const html = await http.getText(url);
  if (!html) return null;
  const $ = cheerio.load(html);

  let title = sanitizeText(pick($, ["h1.entry-title", "article h1", "h1", "title"])?.text() ?? "", "");
  const half = Math.floor(title.length / 2);
  if (half && title.slice(0, half).trim() === title.slice(half).trim()) title = title.slice(0, half).trim();

  const contentEl = pick($, ["div.entry-content", "article", "main", "body"]);
  const text = contentEl ? htmlToText($.html(contentEl)) : "";

  const links: LinkRef[] = [];
  if (contentEl) {
    contentEl.find("a[href]").each((_, a) => {
      links.push({ text: $(a).text().trim().toLowerCase(), url: ($(a).attr("href") ?? "").trim() });
    });
  }
  const index = new Map(links.map((l) => [l.url, l]));

  // Plain-text URLs keep the preceding words as anchor text for keyword matching.
  for (const m of text.matchAll(/https?:\/\/[^\s<>"']+/g)) {
    const plain = m[0].replace(/[.,;:)\]}'"]+$/, "");
    const ctx = text.slice(Math.max(0, (m.index ?? 0) - 80), m.index ?? 0).toLowerCase();
    const existing = index.get(plain);
    if (existing) {
      if (!existing.text || existing.text.startsWith("http")) existing.text = ctx;
      continue;
    }
    const lk = { text: ctx, url: plain };
    links.push(lk);
    index.set(plain, lk);
  }

  // "Daftar: form.lomba.id" -- registration hosts printed without a scheme.
  for (const m of text.matchAll(BARE_LINK_RE)) {
    const link = "https://" + m[1].replace(/[.,;:)\]}]+$/, "");
    if (index.has(link)) continue;
    const lk = { text: m[0].toLowerCase(), url: link };
    links.push(lk);
    index.set(link, lk);
  }

  return { url, title, text, links };
}

export function isStale(text: string, title: string, url: string, deadline: string | null): boolean {
  const nowYear = new Date().getUTCFullYear();
  const years = [...(title ?? "").matchAll(/\b(20\d{2})\b/g)].map((m) => +m[1]);
  if (years.length && Math.max(...years) < nowYear) return true;
  if (deadline) return false;
  const m = PUB_YEAR_RE.exec(url);
  if (!m) return false;
  const latest = latestDatedEvent(text);
  if (latest === null) return false;
  const latestDate = new Date(latest);
  if (latestDate.getUTCFullYear() !== +m[1]) return false;
  const today = Date.now();
  return (today - latest) / 86400000 > STALE_ARTICLE_DAYS;
}

export function buildRecord(article: Article, id: string, sourceId: string, ownDomain: string): RawCompetition {
  const { url, text } = article;
  const hint = yearHint(article.title, url) ?? undefined;
  const { registration: regUrl } = splitLinks(article.links, ownDomain);

  const deadline =
    extractDeadlineFromText(text, hint) ?? guessRegistrationDeadline(text, hint) ?? null;
  const registration = regUrl && regUrl !== "-" ? regUrl : url;

  return {
    id,
    sourceId,
    title: article.title || "-",
    organizer: guessOrganizer(text, article.title) || "-",
    location: guessLocation(text) || "-",
    fee: guessFee(text) || "-",
    deadline,
    registrationUrl: normalizeUrl(registration),
    sourceUrl: normalizeUrl(url),
    igHandle: extractIgHandle(`${article.links.map((l) => l.url).join(" ")} ${text}`),
    description: text.slice(0, 400),
  };
}
