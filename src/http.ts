// Polite HTTP client: shared UA, retry/backoff on 429/5xx and transport errors.
import type { LinkRef } from "./normalize.ts";

const USER_AGENTS = [
  "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36",
  "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/125.0.0.0 Safari/537.36",
  "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36",
];

const RETRY_STATUS = new Set([429, 500, 502, 503, 504]);

/** Parse the `User-agent: *` group of a robots.txt into Disallow/Allow paths. */
export function parseRobots(text: string): { disallow: string[]; allow: string[] } {
  const disallow: string[] = [];
  const allow: string[] = [];
  let applies = false;
  for (const raw of text.split("\n")) {
    const line = raw.replace(/#.*$/, "").trim();
    const idx = line.indexOf(":");
    if (idx < 0) continue;
    const key = line.slice(0, idx).trim().toLowerCase();
    const val = line.slice(idx + 1).trim();
    if (key === "user-agent") applies = val === "*";
    else if (applies && key === "disallow") disallow.push(val);
    else if (applies && key === "allow") allow.push(val);
  }
  return { disallow, allow };
}

/** Longest-match wins; Allow breaks Disallow ties. */
export function robotsAllows(robots: { disallow: string[]; allow: string[] } | null, path: string): boolean {
  if (!robots) return true;
  let best = -1;
  let ok = true;
  for (const d of robots.disallow) if (d && path.startsWith(d) && d.length > best) { best = d.length; ok = false; }
  for (const a of robots.allow) if (a && path.startsWith(a) && a.length >= best) { best = a.length; ok = true; }
  return ok;
}

export interface HttpOptions {
  minDelay: number;
  maxDelay: number;
  timeoutMs: number;
  retries: number;
}

export const DEFAULT_HTTP_OPTIONS: HttpOptions = {
  minDelay: 2,
  maxDelay: 4,
  timeoutMs: 20000,
  retries: 3,
};

export class Http {
  private ua = USER_AGENTS[Math.floor(Math.random() * USER_AGENTS.length)];
  private opts: HttpOptions;
  private robotsCache = new Map<string, { disallow: string[]; allow: string[] } | null>();

  constructor(opts: HttpOptions = DEFAULT_HTTP_OPTIONS) {
    this.opts = opts;
  }

  async sleep(): Promise<void> {
    const ms = (this.opts.minDelay + Math.random() * (this.opts.maxDelay - this.opts.minDelay)) * 1000;
    await new Promise((r) => setTimeout(r, ms));
  }

  private async backoff(attempt: number): Promise<void> {
    await new Promise((r) => setTimeout(r, (2 ** attempt + Math.random() * 0.9) * 1000));
  }

  /** Fetch and cache the origin's robots.txt (null = none / unreachable). */
  private async robotsFor(origin: string): Promise<{ disallow: string[]; allow: string[] } | null> {
    if (this.robotsCache.has(origin)) return this.robotsCache.get(origin)!;
    let parsed: { disallow: string[]; allow: string[] } | null = null;
    try {
      const resp = await fetch(`${origin}/robots.txt`, {
        headers: { "User-Agent": this.ua },
        signal: AbortSignal.timeout(this.opts.timeoutMs),
      });
      if (resp.ok) parsed = parseRobots(await resp.text());
    } catch {
      /* treat unreachable robots.txt as permissive */
    }
    this.robotsCache.set(origin, parsed);
    return parsed;
  }

  private async allowedByRobots(url: string): Promise<boolean> {
    let u: URL;
    try {
      u = new URL(url);
    } catch {
      return true;
    }
    const robots = await this.robotsFor(u.origin);
    return robotsAllows(robots, u.pathname + u.search);
  }

  /** Fetch with retry; returns null when every attempt failed. */
  async request(method: string, url: string, init: RequestInit = {}): Promise<Response | null> {
    if (method === "GET" && !(await this.allowedByRobots(url))) {
      console.warn(`[http] robots.txt disallows ${url}`);
      return null;
    }
    for (let attempt = 0; attempt < this.opts.retries; attempt++) {
      try {
        const resp = await fetch(url, {
          ...init,
          method,
          headers: {
            "User-Agent": this.ua,
            Accept: "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8",
            "Accept-Language": "id-ID,id;q=0.9,en-US;q=0.8,en;q=0.7",
            ...(init.headers as Record<string, string> | undefined),
          },
          signal: AbortSignal.timeout(this.opts.timeoutMs),
        });
        if (RETRY_STATUS.has(resp.status)) {
          await this.backoff(attempt);
          continue;
        }
        // Non-retryable non-OK (e.g. 403/404): give up without burning retries.
        if (!resp.ok) return null;
        return resp;
      } catch (err) {
        console.warn(`[http] ${method} ${url} attempt ${attempt + 1} failed: ${err instanceof Error ? err.message : String(err)}`);
        await this.backoff(attempt);
      }
    }
    console.error(`[http] giving up on ${url}`);
    return null;
  }

  async getText(url: string, init: RequestInit = {}): Promise<string> {
    const resp = await this.request("GET", url, init);
    if (!resp) return "";
    try {
      return await resp.text();
    } catch {
      return "";
    }
  }

  async postForm(url: string, body: Record<string, string>, headers: Record<string, string> = {}): Promise<Response | null> {
    return this.request("POST", url, {
      body: new URLSearchParams(body).toString(),
      headers: { "Content-Type": "application/x-www-form-urlencoded", ...headers },
    });
  }
}

export type { LinkRef };
