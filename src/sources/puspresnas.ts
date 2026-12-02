// Puspresnas adapter (port of src/sources/puspresnas.py): Svelte data-page JSON.
//
// ponytail: Python disabled TLS verification for this gov host; Workers fetch has
// no such flag. If the CA chain is still broken the fetch fails and the source is
// skipped -- install the government intermediate CA upstream to fix.
import type { Http } from "../http.ts";
import { extractIgHandle, htmlToText, isExpired, normalizeUrl, sanitizeText } from "../normalize.ts";
import type { RawCompetition } from "../types.ts";
import type { Source } from "./base.ts";

const BASE_URL = "https://pusatprestasinasional.kemendikdasmen.go.id";
const LEVELS = ["sma", "smp", "sd"];
const ORGANIZER = "Pusat Prestasi Nasional (Kemendikdasmen)";
const GRACE_DAYS = 0;
const DATA_PAGE_RE = /data-page="([^"]+)"/;
const FREE_RE = /\b(gratis|tanpa biaya|free)\b/i;

const unescape = (s: string) =>
  s.replace(/&quot;/g, '"').replace(/&#34;/g, '"').replace(/&#39;/g, "'")
    .replace(/&apos;/g, "'").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&amp;/g, "&");

interface PusEvent { id: unknown; slug?: string; route?: string; nama_event?: string; nama_singkat?: string; detail_singly?: string; detail_singkat?: string; detail?: string; end?: string; link?: string }

export async function fetchPagePayload(http: Http, url: string): Promise<Record<string, unknown> | null> {
  const raw = await http.getText(url);
  if (!raw) return null;
  const match = DATA_PAGE_RE.exec(raw);
  if (!match) return null;
  try {
    return JSON.parse(unescape(match[1]));
  } catch {
    return null;
  }
}

export function eventsFromPayload(payload: Record<string, unknown>): PusEvent[] {
  const data = ((payload.props as any)?.data ?? {}) as { month?: Array<{ bulan?: string; event?: PusEvent[] }> };
  const events: PusEvent[] = [];
  for (const month of data.month ?? []) {
    for (const event of month.event ?? []) events.push({ ...event, bulan: month.bulan } as PusEvent);
  }
  return events;
}

export const puspresnas: Source = {
  id: "puspresnas",
  ownDomain: "pusatprestasinasional.kemendikdasmen.go.id",
  async scrape(limit, knownUrls, http) {
    const records: RawCompetition[] = [];
    const seen = new Set<string>();

    for (const level of LEVELS) {
      if (records.length >= limit) break;
      for (let page = 1; page <= 3; page++) {
        if (records.length >= limit) break;
        const url = `${BASE_URL}/jenjang/${level}${page > 1 ? `?page=${page}` : ""}`;
        const payload = await fetchPagePayload(http, url);
        if (!payload) break;
        const events = eventsFromPayload(payload);
        if (!events.length) break;

        for (const event of events) {
          if (records.length >= limit) break;
          const eventId = String(event.id);
          if (seen.has(eventId)) continue;
          const slug = event.slug || `event-${eventId}`;
          const sourceUrl = event.route || `${BASE_URL}/event/${slug}`;
          if (knownUrls.has(normalizeUrl(sourceUrl))) continue;

          const description = htmlToText(event.detail_singly || event.detail_singkat || event.detail || "");
          const deadline = event.end || null;
          if (isExpired(deadline, GRACE_DAYS)) continue;

          const fee = FREE_RE.test(description) ? "GRATIS" : "-";
          records.push({
            id: `puspresnas_${eventId}`,
            sourceId: "puspresnas",
            title: sanitizeText(event.nama_event || event.nama_singkat || ""),
            organizer: ORGANIZER,
            location: "-",
            fee,
            deadline,
            registrationUrl: normalizeUrl(event.link || "-"),
            sourceUrl: normalizeUrl(sourceUrl),
            igHandle: extractIgHandle(`${description} ${event.link ?? ""}`),
            description: description.slice(0, 400),
          });
          seen.add(eventId);
        }
      }
    }
    return records;
  },
};
