// HTTP routes: public read API + admin write API.
import { checkPassword, clearCookie, isAuthed, issueSession, sessionCookie } from "./auth.ts";
import { ingestRaw } from "./pipeline.ts";
import type { RawCompetition } from "./types.ts";
import type { Env } from "./index.ts";

const SCHOOLS = new Set(["SEN", "SBE", "SCD", "SPE", "SLA", "UMUM"]);
const STATUSES = new Set(["baru", "disetujui", "ditolak"]);

const PUBLIC_COLS = "id,title,organizer,location,fee,deadline,school,registration_url,source_url,ig_handle,scraped_at";
const ADMIN_COLS = `${PUBLIC_COLS},status`;

const json = (data: unknown, status = 200, headers: Record<string, string> = {}) =>
  Response.json(data, { status, headers });

const error = (code: string, status: number) => json({ error: code }, status);

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

function decodeId(s: string): string | null {
  try {
    return decodeURIComponent(s);
  } catch {
    return null;
  }
}

// Login throttle. ponytail: per-isolate memory only (resets on cold start, per-colo);
// pair with a Cloudflare rate-limiting rule for a hard global bound.
const LOGIN_WINDOW_MS = 10 * 60 * 1000;
const LOGIN_MAX = 10;
const loginHits = new Map<string, { n: number; reset: number }>();

function allowLogin(ip: string): boolean {
  const now = Date.now();
  if (loginHits.size > 10000) loginHits.clear();
  const e = loginHits.get(ip);
  if (!e || now > e.reset) {
    loginHits.set(ip, { n: 1, reset: now + LOGIN_WINDOW_MS });
    return true;
  }
  return ++e.n <= LOGIN_MAX;
}

interface Filters {
  where: string[];
  binds: unknown[];
  limit: number;
  offset: number;
  order: string;
}

function parseFilters(url: URL, admin: boolean): Filters {
  const where: string[] = [];
  const binds: unknown[] = [];
  if (!admin) where.push("status != 'ditolak'");

  const school = url.searchParams.get("school");
  if (school) {
    if (!SCHOOLS.has(school)) throw new Response("bad school", { status: 400 });
    where.push("school = ?");
    binds.push(school);
  }
  const status = url.searchParams.get("status");
  if (admin && status) {
    if (!STATUSES.has(status)) throw new Response("bad status", { status: 400 });
    where.push("status = ?");
    binds.push(status);
  }
  const q = url.searchParams.get("q");
  if (q) {
    const like = `%${q.replace(/[\\%_]/g, (c) => `\\${c}`)}%`;
    where.push("(title LIKE ? ESCAPE '\\' OR organizer LIKE ? ESCAPE '\\')");
    binds.push(like, like);
  }
  const from = url.searchParams.get("deadline_from");
  if (from) {
    if (!DATE_RE.test(from)) throw new Response("bad deadline_from", { status: 400 });
    where.push("deadline IS NOT NULL AND deadline >= ?");
    binds.push(from);
  }
  const to = url.searchParams.get("deadline_to");
  if (to) {
    if (!DATE_RE.test(to)) throw new Response("bad deadline_to", { status: 400 });
    where.push("deadline IS NOT NULL AND deadline <= ?");
    binds.push(to);
  }

  return {
    where,
    binds,
    limit: Math.min(Math.max(Number(url.searchParams.get("limit")) || 100, 1), 500),
    offset: Math.max(Number(url.searchParams.get("offset")) || 0, 0),
    order: "ORDER BY (deadline IS NULL), deadline ASC, title ASC",
  };
}

async function list(db: D1Database, filters: Filters, cols: string): Promise<{ items: unknown[]; total: number }> {
  const whereSql = filters.where.length ? `WHERE ${filters.where.join(" AND ")}` : "";
  const { results } = await db
    .prepare(`SELECT ${cols} FROM competitions ${whereSql} ${filters.order} LIMIT ? OFFSET ?`)
    .bind(...filters.binds, filters.limit, filters.offset)
    .all();
  const count = await db
    .prepare(`SELECT COUNT(*) AS n FROM competitions ${whereSql}`)
    .bind(...filters.binds)
    .first<{ n: number }>();
  return { items: results, total: count?.n ?? results.length };
}

export async function handleApi(request: Request, env: Env, url: URL): Promise<Response | null> {
  const { pathname } = url;
  const method = request.method;

  if (pathname === "/api/competitions" && method === "GET") {
    try {
      return json(await list(env.DB, parseFilters(url, false), PUBLIC_COLS));
    } catch {
      return error("bad_request", 400);
    }
  }

  const publicOne = /^\/api\/competitions\/(.+)$/.exec(pathname);
  if (publicOne && method === "GET") {
    const id = decodeId(publicOne[1]);
    if (id === null) return error("bad_request", 400);
    const row = await env.DB.prepare(`SELECT ${PUBLIC_COLS} FROM competitions WHERE id = ? AND status != 'ditolak'`)
      .bind(id).first();
    return row ? json(row) : error("not_found", 404);
  }

  if (pathname === "/api/admin/session" && method === "GET") {
    return json({ authed: await isAuthed(env, request) });
  }

  if (pathname === "/api/admin/login" && method === "POST") {
    if (!allowLogin(request.headers.get("CF-Connecting-IP") ?? "unknown")) return error("too_many_requests", 429);
    const body = (await request.json().catch(() => ({}))) as { password?: string };
    if (!(await checkPassword(env, body.password ?? ""))) return error("unauthorized", 401);
    return json({ ok: true }, 200, { "Set-Cookie": sessionCookie(await issueSession(env)) });
  }

  if (pathname === "/api/admin/logout" && method === "POST") {
    if (!(await isAuthed(env, request))) return error("unauthorized", 401);
    return json({ ok: true }, 200, { "Set-Cookie": clearCookie() });
  }

  // Scrape ingest (trusted scheduler). Same password as admin, sent as a bearer token.
  if (pathname === "/api/ingest" && method === "POST") {
    const token = (request.headers.get("Authorization") ?? "").replace(/^Bearer\s+/i, "");
    if (!(await checkPassword(env, token))) return error("unauthorized", 401);
    const body = (await request.json().catch(() => null)) as { items?: unknown } | null;
    if (!body || !Array.isArray(body.items)) return error("bad_request", 400);
    const items = body.items.filter((x): x is RawCompetition => !!x && typeof x === "object");
    if (!items.length) return error("bad_request", 400);
    return json(await ingestRaw(env.DB, items));
  }

  // Remaining routes require auth.
  if (pathname.startsWith("/api/admin/")) {
    if (!(await isAuthed(env, request))) return error("unauthorized", 401);

    if (pathname === "/api/admin/competitions" && method === "GET") {
      try {
        return json(await list(env.DB, parseFilters(url, true), ADMIN_COLS));
      } catch {
        return error("bad_request", 400);
      }
    }

    const one = /^\/api\/admin\/competitions\/(.+)$/.exec(pathname);
    if (one && method === "PATCH") {
      const id = decodeId(one[1]);
      if (id === null) return error("bad_request", 400);
      const body = (await request.json().catch(() => ({}))) as { status?: string; ig_handle?: string };
      if (body.status !== undefined && !STATUSES.has(body.status)) return error("bad_status", 400);

      const sets: string[] = [];
      const binds: unknown[] = [];
      if (body.status !== undefined) { sets.push("status = ?"); binds.push(body.status); }
      if (body.ig_handle !== undefined) { sets.push("ig_handle = ?"); binds.push(body.ig_handle || null); }
      if (!sets.length) return error("nothing_to_update", 400);
      sets.push("updated_at = ?");
      binds.push(new Date().toISOString(), id);

      const result = await env.DB.prepare(`UPDATE competitions SET ${sets.join(", ")} WHERE id = ?`).bind(...binds).run();
      if (!result.meta.changes) return error("not_found", 404);
      const row = await env.DB.prepare(`SELECT ${ADMIN_COLS} FROM competitions WHERE id = ?`).bind(id).first();
      return json(row);
    }
  }

  return null;
}
