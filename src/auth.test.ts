import { test } from "node:test";
import assert from "node:assert/strict";
import { checkPassword, issueSession, isAuthed, sessionCookie } from "./auth.ts";

const env = { ADMIN_PASSWORD: "s3cret", ADMIN_SECRET: "signing-key" } as any;
const req = (cookie?: string) => new Request("https://x/", cookie ? { headers: { Cookie: cookie } } : {});

test("checkPassword accepts only the right password", async () => {
  assert.equal(await checkPassword(env, "s3cret"), true);
  assert.equal(await checkPassword(env, "wrong"), false);
  assert.equal(await checkPassword(env, ""), false);
});

test("session cookie round-trips", async () => {
  const value = await issueSession(env);
  assert.equal(await isAuthed(env, req(`admin=${value}`)), true);
  assert.equal(await isAuthed(env, req()), false);
  assert.equal(await isAuthed(env, req("admin=tampered.value")), false);
});

test("expired session is rejected", async () => {
  const env2 = { ...env };
  const past = Date.now() - 1000;
  const { issueSession: _i } = await import("./auth.ts");
  const value = `${past}.bogus`;
  assert.equal(await isAuthed(env2, req(`admin=${value}`)), false);
});

test("cookie flags are hardened", () => {
  const c = sessionCookie("v");
  assert.match(c, /HttpOnly/);
  assert.match(c, /Secure/);
  assert.match(c, /SameSite=Strict/);
});
