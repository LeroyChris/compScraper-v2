// Admin auth: single shared password + HMAC-signed cookie.
import type { Env } from "./index.ts";

const COOKIE = "admin";
const MAX_AGE_SECONDS = 12 * 3600;

const enc = new TextEncoder();

async function hmac(secret: string, msg: string): Promise<string> {
  const key = await crypto.subtle.importKey("raw", enc.encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const sig = new Uint8Array(await crypto.subtle.sign("HMAC", key, enc.encode(msg)));
  return btoa(String.fromCharCode(...sig)).replace(/=+$/, "");
}

function timingSafeEqual(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

export async function checkPassword(env: Env, password: string): Promise<boolean> {
  const expected = await hmac(env.ADMIN_SECRET, `pw:${env.ADMIN_PASSWORD}`);
  const got = await hmac(env.ADMIN_SECRET, `pw:${password ?? ""}`);
  return timingSafeEqual(expected, got);
}

export function sessionCookie(value: string): string {
  return `${COOKIE}=${value}; HttpOnly; Secure; SameSite=Strict; Path=/; Max-Age=${MAX_AGE_SECONDS}`;
}

export function clearCookie(): string {
  return `${COOKIE}=; HttpOnly; Secure; SameSite=Strict; Path=/; Max-Age=0`;
}

export async function issueSession(env: Env): Promise<string> {
  const exp = Date.now() + MAX_AGE_SECONDS * 1000;
  return `${exp}.${await hmac(env.ADMIN_SECRET, `sess:${exp}`)}`;
}

export async function isAuthed(env: Env, request: Request): Promise<boolean> {
  const header = request.headers.get("Cookie") ?? "";
  const match = new RegExp(`(?:^|;\\s*)${COOKIE}=([^;]+)`).exec(header);
  if (!match) return false;
  const [expStr, sig] = match[1].split(".");
  const exp = Number(expStr);
  if (!Number.isFinite(exp) || exp < Date.now()) return false;
  return timingSafeEqual(sig ?? "", await hmac(env.ADMIN_SECRET, `sess:${exp}`));
}

export const COOKIE_NAME = COOKIE;
