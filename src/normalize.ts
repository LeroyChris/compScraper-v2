// Port of src/normalizer.py: Indonesian dates, URL canonicalization, link splitting.

const ID_MONTHS: Record<string, number> = {
  jan: 1, januari: 1, feb: 2, februari: 2, mar: 3, maret: 3, apr: 4, april: 4,
  mei: 5, may: 5, jun: 6, juni: 6, jul: 7, juli: 7, agu: 8, agustus: 8, agt: 8,
  sep: 9, september: 9, okt: 10, oktober: 10, nov: 11, november: 11, des: 12, desember: 12,
};

const TRACKING_PARAMS = new Set(["fbclid", "gclid", "mc_cid", "mc_eid", "_ga", "ref_src"]);

const DATE_PATTERNS: Array<[RegExp, string]> = [
  [/\b(\d{4})-(\d{1,2})-(\d{1,2})\b/g, "ymd"],
  [/\b(\d{1,2})\s+([a-z]+)\s+(?:tahun\s+)?(\d{4})\b/g, "dmy"],
  [/\b(\d{1,2})\/(\d{1,2})\/(\d{4})\b/g, "dmy_num"],
  [/\b(\d{1,2})-(\d{1,2})-(\d{4})\b/g, "dmy_num"],
  [/\b(\d{1,2})\s+([a-z]+)\b/g, "dm"],
];

const RANGE_RE = /(\d{1,2}\s+[a-zA-Z]+)\s*[-–—]+\s*(\d{1,2}\s+[a-zA-Z]+(?:\s+\d{4})?)/;

export const REG_LINK_KEYWORDS = [
  "daftar", "registrasi", "register", "registration", "formulir", "pendaftaran",
  "gform", "linktr.ee", "typeform", "forms.gle", "tally.so", "报名",
];
export const GUIDE_LINK_KEYWORDS = [
  "panduan", "guide", "juklak", "juknis", "rulebook", "booklet", "pedoman",
  "syarat", "ketentuan", "silabus", "drive.google.com", "dropbox", ".pdf",
];

const DEADLINE_CONTEXT_RE =
  /(?:deadline|batas\s+pendaftaran|periode\s+pendaftaran|pendaftaran\s+ditutup|terakhir|sampai|ditutup|penutupan|last\s+day)\s*[:\-]?\s*(\d{1,2}\s+[a-zA-Z]+\s+\d{4}|\d{1,2}[/-]\d{1,2}[/-]\d{4}|\d{4}-\d{1,2}-\d{1,2})/i;

function monthNumber(token: string): number | undefined {
  return ID_MONTHS[token.toLowerCase().slice(0, 3)] ?? ID_MONTHS[token.toLowerCase()];
}

interface Cand { y: number; m: number; d: number; hasYear: boolean }

function validYmd(y: number, m: number, d: number): boolean {
  if (m < 1 || m > 12 || d < 1 || d > 31) return false;
  const dt = new Date(Date.UTC(y, m - 1, d));
  return dt.getUTCFullYear() === y && dt.getUTCMonth() === m - 1 && dt.getUTCDate() === d;
}

function candidates(text: string): Cand[] {
  const found: Cand[] = [];
  for (const [pattern, kind] of DATE_PATTERNS) {
    for (const m of text.matchAll(pattern)) {
      if (kind === "ymd") {
        const [y, mo, d] = [+m[1], +m[2], +m[3]];
        if (validYmd(y, mo, d)) found.push({ y, m: mo, d, hasYear: true });
      } else if (kind === "dmy") {
        const mo = monthNumber(m[2]);
        const [d, y] = [+m[1], +m[3]];
        if (mo && validYmd(y, mo, d)) found.push({ y, m: mo, d, hasYear: true });
      } else if (kind === "dmy_num") {
        const [d, mo, y] = [+m[1], +m[2], +m[3]];
        if (validYmd(y, mo, d)) found.push({ y, m: mo, d, hasYear: true });
      } else {
        const mo = monthNumber(m[2]);
        const d = +m[1];
        if (mo && validYmd(2000, mo, d)) found.push({ y: 2000, m: mo, d, hasYear: false });
      }
    }
  }
  return found;
}

const utc = (c: Cand, year = c.y) => Date.UTC(year, c.m - 1, c.d);
const iso = (c: Cand, year = c.y) =>
  `${String(year).padStart(4, "0")}-${String(c.m).padStart(2, "0")}-${String(c.d).padStart(2, "0")}`;

/** Parse an Indonesian/ISO date. Returns the ISO day and its UTC millis. */
export function parseIndonesianDate(
  dateStr: string | null | undefined,
  yearHint?: number,
): { iso: string | null; ms: number | null } {
  if (!dateStr) return { iso: null, ms: null };
  let clean = String(dateStr).toLowerCase().trim();
  if (!clean) return { iso: null, ms: null };

  const rng = RANGE_RE.exec(clean);
  if (rng) {
    let right = rng[2].trim();
    const year = /\b(20\d{2})\b/.exec(clean);
    if (year && !/\b20\d{2}\b/.test(right)) right = `${right} ${year[1]}`;
    clean = right;
  }

  const found = candidates(clean);
  if (!found.length) return { iso: null, ms: null };

  const withYear = found.filter((c) => c.hasYear);
  if (withYear.length) {
    const best = withYear.reduce((a, b) => (utc(b) > utc(a) ? b : a));
    return { iso: iso(best), ms: utc(best) };
  }

  if (yearHint) {
    let best: number | null = null;
    let bestC: Cand | null = null;
    for (const c of found) {
      if (!validYmd(yearHint, c.m, c.d)) continue;
      const t = utc(c, yearHint);
      if (best === null || t > best) { best = t; bestC = c; }
    }
    if (bestC) return { iso: iso(bestC, yearHint), ms: best! };
  }

  const now = Date.now();
  let bestMs: number | null = null;
  let bestC: Cand | null = null;
  for (const c of found) {
    for (const year of [new Date(now).getUTCFullYear(), new Date(now).getUTCFullYear() + 1]) {
      if (!validYmd(year, c.m, c.d)) continue;
      const t = utc(c, year);
      const gap = (t - now) / 86400000;
      if (gap < -1) continue;
      if (bestMs === null || gap < (bestMs - now) / 86400000) { bestMs = t; bestC = c; }
    }
  }
  if (bestC === null) {
    bestC = found.reduce((a, b) => (utc(b) > utc(a) ? b : a));
    bestMs = utc(bestC);
  }
  const year = new Date(bestMs!).getUTCFullYear();
  return { iso: iso(bestC, year), ms: bestMs };
}

/** True when the deadline day is already past. Unknown deadline = not expired. */
export function isExpired(deadline: string | null | undefined, graceDays = 0): boolean {
  if (!deadline) return false;
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(deadline);
  if (!m) return false;
  const day = Date.UTC(+m[1], +m[2] - 1, +m[3]);
  const today = new Date();
  const now = Date.UTC(today.getUTCFullYear(), today.getUTCMonth(), today.getUTCDate());
  return day < now - graceDays * 86400000;
}

export function normalizeUrl(url: string | null | undefined): string {
  if (!url) return "-";
  const raw = String(url).trim();
  if (!raw.startsWith("http")) return "-";
  try {
    const p = new URL(raw);
    const params = [...p.searchParams].filter(
      ([k]) => !k.toLowerCase().startsWith("utm_") && !TRACKING_PARAMS.has(k.toLowerCase()),
    );
    const query = new URLSearchParams(params).toString();
    const path = p.pathname.replace(/\/+$/, "") || "/";
    return `${p.protocol.toLowerCase()}//${p.host.toLowerCase()}${path}${query ? `?${query}` : ""}`;
  } catch {
    return raw;
  }
}

/** Flatten an HTML fragment to plain text (NFKC so stylized digits stay parseable). */
export function htmlToText(html: string | null | undefined): string {
  if (!html) return "";
  const text = String(html)
    .replace(/<(script|style|noscript)[\s\S]*?<\/\1>/gi, " ")
    .replace(/<[^>]+>/g, " ")
    .replace(/&nbsp;/gi, " ")
    .replace(/&amp;/gi, "&")
    .replace(/&lt;/gi, "<")
    .replace(/&gt;/gi, ">")
    .replace(/&quot;/gi, '"')
    .replace(/&#39;/g, "'");
  return text.replace(/\s+/g, " ").normalize("NFKC").trim();
}

const IMAGE_EXT_RE = /\.(png|jpe?g|gif|webp|svg|bmp)(\?|$)/i;
const SOCIAL_HOSTS = [
  "facebook.com", "fb.com", "instagram.com", "twitter.com", "x.com", "youtube.com",
  "youtu.be", "linkedin.com", "tiktok.com", "pinterest.", "threads.net", "reddit.com",
];

function isUsableLink(url: string): boolean {
  if (!url || !url.toLowerCase().startsWith("http")) return false;
  if (IMAGE_EXT_RE.test(url)) return false;
  if (SOCIAL_HOSTS.some((h) => url.toLowerCase().includes(h))) return false;
  return true;
}

export interface LinkRef { text: string; url: string }

/** Split external links into (registrationUrl, guidebookUrl). Unused links become "-". */
export function splitLinks(links: LinkRef[], ownDomain: string): { registration: string; guide: string } {
  const external = links.filter(
    (l) => l.url.startsWith("http") && !l.url.includes(ownDomain) && isUsableLink(l.url),
  );
  let reg = "-";
  let guide = "-";

  for (const l of external) {
    const hay = `${l.text} ${l.url}`.toLowerCase();
    if (guide === "-" && GUIDE_LINK_KEYWORDS.some((k) => hay.includes(k))) guide = l.url;
  }
  for (const l of external) {
    if (l.url === guide) continue;
    const hay = `${l.text} ${l.url}`.toLowerCase();
    if (reg === "-" && REG_LINK_KEYWORDS.some((k) => hay.includes(k))) reg = l.url;
  }
  const leftovers = external.map((l) => l.url).filter((u) => u !== reg && u !== guide);
  if (reg === "-" && leftovers.length) reg = leftovers[0];
  return { registration: reg, guide };
}

export function extractDeadlineFromText(text: string | null | undefined, yearHint?: number): string | null {
  if (!text) return null;
  const m = DEADLINE_CONTEXT_RE.exec(text);
  if (!m) return null;
  return parseIndonesianDate(m[1], yearHint).iso;
}

const REG_PHASE_RE = /(?:early\s+bird\s+)?(?:registration|pendaftaran|registrasi)\b/gi;

/** Closing date of the latest registration phase mentioned in the prose. */
export function guessRegistrationDeadline(text: string | null | undefined, yearHint?: number): string | null {
  if (!text) return null;
  let best: number | null = null;
  let bestIso: string | null = null;
  for (const m of text.matchAll(REG_PHASE_RE)) {
    const window = text.slice((m.index ?? 0) + m[0].length, (m.index ?? 0) + m[0].length + 70);
    if (/^\s*\w{0,12}\s*(?:ulang|semifinalis|babak|final)/i.test(window)) continue;
    const { iso, ms } = parseIndonesianDate(window, yearHint);
    if (ms !== null && (best === null || ms > best)) { best = ms; bestIso = iso; }
  }
  return bestIso;
}

const RP_RE = /Rp\.?\s?[\d.,]{3,}/;
const FREE_RE = /\b(gratis|free|tanpa\s+biaya|0\s*idr)\b/i;

export function guessFee(text: string | null | undefined): string {
  if (!text) return "-";
  if (FREE_RE.test(text)) return "GRATIS";
  const m = RP_RE.exec(text);
  return m ? m[0].trim() : "-";
}

export function guessLocation(text: string | null | undefined): string {
  if (!text) return "-";
  const t = text.toLowerCase();
  const online = t.includes("online") || t.includes("daring") || t.includes("zoom") || t.includes("google meet");
  const offline = /offline|tatap\s*muka|on[- ]site|di lokasi| onsite/.test(t);
  if (online && offline) return "Hybrid";
  if (online) return "Online";
  if (offline) return "Offline";
  return "-";
}

const ORG_RE =
  /\b(?:universitas|univ\w*|institute|institut|akademi|politeknik|sekolah|hospital|hima|him\w*|bem|dema|ukm|fkm|feb|fisip|fikom|ftik|fsa|pmi|lpm|komite|panitia|foundation|yayasan|company|pt|corporation|inc|group|organisasi|komunitas)\b/i;

const ORG_STOPWORDS = new Set([
  "harus", "dari", "dengan", "untuk", "yang", "serta", "agar", "sehingga", "dan", "atau",
  "ini", "tersebut", "adalah", "bisa", "dapat", "akan", "sudah", "telah", "pada", "dalam",
  "juga", "lebih", "paling", "banyak", "the", "and", "with", "from", "this", "that",
]);

/** Institution name: the first line that looks like an organisation. */
export function guessOrganizer(text: string | null | undefined, title?: string): string {
  if (!text) return "-";
  for (let line of text.split(/[.\n\r|]/)) {
    line = line.replace(/^[\s\-•\t]+|[\s\-•\t]+$/g, "");
    if (!(line.length > 3 && line.length < 80)) continue;
    if (line.includes("/") || line.toLowerCase().includes("http")) continue;
    const words = line.split(/\s+/);
    if (words.length < 2 || words.length > 8) continue;
    if (words.some((w) => ORG_STOPWORDS.has(w.replace(/[.,:()]/g, "").toLowerCase()))) continue;
    if (title && line.toLowerCase().startsWith(title.toLowerCase().slice(0, 25))) continue;
    if (ORG_RE.test(line)) return line;
  }
  return "-";
}

const IG_RE = /instagram\.com\/([A-Za-z0-9_.]+)/gi;
const IG_RESERVED = new Set(["p", "reel", "reels", "explore", "stories", "tv"]);

/** Best-effort Instagram handle from any text/URL; normalized to "@handle". */
export function extractIgHandle(text: string | null | undefined): string | null {
  if (!text) return null;
  for (const m of String(text).matchAll(IG_RE)) {
    const handle = m[1].replace(/[.]+$/, "");
    if (!IG_RESERVED.has(handle.toLowerCase())) return `@${handle}`;
  }
  return null;
}

const EMOJI_RE =
  /[\u{1F000}-\u{1FAFF}\u{2600}-\u{27BF}\u{2B00}-\u{2BFF}\u{FE0F}\u{200D}\u{20E3}]/gu;
const INVISIBLE_RE = /[\u200b-\u200f\ufeff\u2060]/g;

/** Normalize text: NFKC, strip emoji/invisibles, collapse whitespace. */
export function sanitizeText(text: string | null | undefined, fallback = "-"): string {
  if (text == null) return fallback;
  const clean = String(text)
    .normalize("NFKC")
    .replace(EMOJI_RE, "")
    .replace(INVISIBLE_RE, "")
    .replace(/\s+/g, " ")
    .trim();
  return clean || fallback;
}

export function isValidDeadline(v: string | null | undefined): string | null {
  if (v == null || v === "" || v === "-" || v === "TBD") return null;
  const s = String(v).trim().slice(0, 10);
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(s);
  if (!m) return null;
  const y = +m[1], mo = +m[2], d = +m[3];
  if (!validYmd(y, mo, d)) return null;
  return s;
}

/** Latest explicitly dated moment mentioned in the text (year required). */
export function latestDatedEvent(text: string | null | undefined): number | null {
  if (!text) return null;
  const withYear = candidates(text).filter((c) => c.hasYear);
  if (!withYear.length) return null;
  return withYear.reduce((a, b) => Math.max(a, utc(b)), -Infinity);
}
