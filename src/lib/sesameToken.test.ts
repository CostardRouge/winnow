// lib/sesameToken.ts + POST /api/auth/sesame/exchange: a Sésame access token
// made for this instance opens a session, and nothing else does. The check is
// pure (its keys are handed in); the route is database-backed
// (WINNOW_TEST_DATABASE_URL) and asks a stand-in Sésame for its keys.
import { after, before, test } from "node:test";
import assert from "node:assert/strict";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { SignJWT, createLocalJWKSet, exportJWK, generateKeyPair, type CryptoKey, type JWK } from "jose";
import { NextRequest } from "next/server";
import { skipWithoutDb, useTestDatabase } from "../test/db";
import { anyBearer, checkSesameToken } from "./sesameToken";

const HERE = "https://winnow.example.test";
let key: CryptoKey;
let other: CryptoKey;
let jwk: JWK;
let sesame: Server;
let issuer: string;

before(async () => {
  const pair = await generateKeyPair("RS256");
  key = pair.privateKey;
  other = (await generateKeyPair("RS256")).privateKey;
  jwk = { ...(await exportJWK(pair.publicKey)), kid: "k1", alg: "RS256", use: "sig" };
  sesame = createServer((req, res) => {
    res.setHeader("content-type", "application/json");
    if (req.url === "/.well-known/openid-configuration")
      return res.end(
        JSON.stringify({
          issuer,
          jwks_uri: `${issuer}/jwks`,
          authorization_endpoint: `${issuer}/auth`,
          token_endpoint: `${issuer}/token`,
        }),
      );
    if (req.url === "/jwks") return res.end(JSON.stringify({ keys: [jwk] }));
    res.statusCode = 404;
    res.end("{}");
  });
  await new Promise<void>((done) => sesame.listen(0, "127.0.0.1", done));
  issuer = `http://127.0.0.1:${(sesame.address() as AddressInfo).port}`;
  if (!skipWithoutDb) await openDatabase();
});

type Claims = { sub?: string; aud?: string; iss?: string; scope?: string; client_id?: string; exp?: string };
function mint(claims: Claims = {}, signer = key) {
  const { sub = "person-1", aud = HERE, iss = issuer, exp = "1h", scope = "winnow", client_id = "atelier" } = claims;
  return new SignJWT({ scope, client_id })
    .setProtectedHeader({ alg: "RS256", kid: "k1", typ: "at+jwt" })
    .setSubject(sub)
    .setAudience(aud)
    .setIssuer(iss)
    .setIssuedAt()
    .setExpirationTime(exp)
    .sign(signer);
}
const check = (token: string) =>
  checkSesameToken(token, { issuer, audience: HERE, keys: createLocalJWKSet({ keys: [jwk] }) });

test("a token made for this instance names the person and the app", async () => {
  assert.deepEqual(await check(await mint()), { ok: true, sub: "person-1", app: "atelier" });
  assert.equal((await check(await mint({ scope: "openid winnow" }))).ok, true);
});

test("a token for another API, another issuer, another key or gone by is a 401", async () => {
  for (const token of [
    await mint({ aud: "https://stockage.example.test" }),
    await mint({ iss: "https://evil.example.test" }),
    await mint({}, other),
    await mint({ exp: "-1m" }),
    "not-a-token",
    `${(await mint()).slice(0, -4)}AAAA`,
  ]) {
    const result = await check(token);
    assert.equal(result.ok === false && result.status, 401, token.slice(0, 20));
  }
});

test("a token without the scope, and one that names no app (an ID token), open nothing", async () => {
  const unscoped = await check(await mint({ scope: "openid stockage" }));
  assert.equal(unscoped.ok === false && unscoped.status, 403);
  const idToken = await check(await mint({ client_id: "" }));
  assert.equal(idToken.ok === false && idToken.status, 401);
});

test("keys that cannot be had are Sésame's trouble, not the token's: 503", async () => {
  const result = await checkSesameToken(await mint(), {
    issuer,
    audience: HERE,
    keys: async () => {
      throw new TypeError("fetch failed");
    },
  });
  assert.equal(result.ok === false && result.status, 503);
});

test("anyBearer reads the header's token and nothing else", () => {
  assert.equal(anyBearer("Bearer a.b.c"), "a.b.c");
  assert.equal(anyBearer("bearer a.b.c"), "a.b.c");
  assert.equal(anyBearer("Basic abc"), null);
  assert.equal(anyBearer(null), null);
});

// --- The route ---------------------------------------------------------------

let db: typeof import("./db");
let auth: typeof import("./auth");
let route: typeof import("../app/api/auth/sesame/exchange/route");
let config: typeof import("./config")["config"];
let linked: number;
let disabled: number;

async function openDatabase() {
  useTestDatabase({
    SESAME_ISSUER: issuer,
    SESAME_CLIENT_ID: "winnow",
    SESAME_CLIENT_SECRET: "s3cret",
    SESAME_RESOURCE: HERE,
  });
  db = await import("./db");
  auth = await import("./auth");
  ({ config } = await import("./config"));
  route = await import("../app/api/auth/sesame/exchange/route");
  const mk = async (name: string, sub: string, off: boolean) =>
    (await db.one<{ id: number }>(
      "INSERT INTO users (username, password_hash, role, sesame_sub, disabled) VALUES ($1, 'x', 'editor', $2, $3) RETURNING id",
      [name, sub, off],
    ))!.id;
  linked = await mk("sxchg-linked", "sxchg-sub-linked", false);
  disabled = await mk("sxchg-off", "sxchg-sub-off", true);
}

after(async () => {
  sesame.close();
  if (skipWithoutDb) return;
  await db.q("DELETE FROM users WHERE id = ANY($1)", [[linked, disabled]]);
  await db.pool.end();
});

const post = (headers: Record<string, string>) =>
  route.POST(new NextRequest(`${HERE}/api/auth/sesame/exchange`, { method: "POST", headers }));
const bearer = async (claims?: Claims) => ({ authorization: `Bearer ${await mint(claims)}` });

test("a linked account gets the ordinary session cookie", { skip: skipWithoutDb }, async () => {
  const res = await post(await bearer({ sub: "sxchg-sub-linked" }));
  assert.equal(res.status, 200);
  const cookie = res.cookies.get(auth.SESSION_COOKIE);
  assert.ok(cookie?.value);
  assert.equal(cookie.httpOnly, true);
  assert.equal(cookie.sameSite, "lax");
  assert.equal(cookie.secure, true);
  const who = await auth.validateSession(cookie.value);
  assert.equal(who?.id, linked);
  assert.equal(who?.role, "editor");

  // Asked again with that session in hand: the same one is kept.
  const again = await post({ ...(await bearer({ sub: "sxchg-sub-linked" })), cookie: `${auth.SESSION_COOKIE}=${cookie.value}` });
  assert.equal(again.status, 200);
  assert.equal(again.cookies.get(auth.SESSION_COOKIE), undefined);
});

test("no session for an unlinked identity, a disabled account, a wrong audience or no token", { skip: skipWithoutDb }, async () => {
  const unlinked = await post(await bearer({ sub: "sxchg-nobody" }));
  assert.equal(unlinked.status, 403);
  assert.equal((await unlinked.json()).reason, "unlinked");
  const off = await post(await bearer({ sub: "sxchg-sub-off" }));
  assert.equal(off.status, 403);
  assert.equal((await off.json()).reason, "disabled");
  // The Host a request claims is never the audience.
  const elsewhere = await post({
    ...(await bearer({ sub: "sxchg-sub-linked", aud: "https://stockage.example.test" })),
    "x-forwarded-host": "stockage.example.test",
  });
  assert.equal(elsewhere.status, 401);
  assert.equal((await post({})).status, 401);
  for (const res of [unlinked, off, elsewhere]) assert.equal(res.cookies.get(auth.SESSION_COOKIE), undefined);
});

test("an instance that declares no resource has no such door", { skip: skipWithoutDb }, async () => {
  const held = config.sesame!.resource;
  (config.sesame as { resource: string }).resource = "";
  try {
    assert.equal((await post(await bearer({ sub: "sxchg-sub-linked" }))).status, 404);
  } finally {
    (config.sesame as { resource: string }).resource = held;
  }
});
