// Migration 0063 + lib/handoffs.ts: a hand-off is the caller's own (404 for
// anyone else), its media frozen in the order sent with the gone ones counted,
// the claim stored as given, and an unclaimed one dropped after 30 days by the
// owner's next hand-off. Database-backed: runs only with
// WINNOW_TEST_DATABASE_URL.
import { after, before, test } from "node:test";
import assert from "node:assert/strict";
import { skipWithoutDb, useTestDatabase } from "../test/db";

useTestDatabase();

let h: typeof import("./handoffs");
let db: typeof import("./db");
let me: number;
let other: number;
let rootId: number;
let sessionId: number;
let otherSessionId: number;
const ids: number[] = [];

async function asset(session: number, name: string, type: "photo" | "video", ready = true): Promise<number> {
  const row = await db.one<{ id: number }>(
    `INSERT INTO assets (session_id, abs_path, rel_path, filename, ext, media_type, derivative_status)
     VALUES ($1, $2, $3, $3, 'x', $4, $5) RETURNING id`,
    [session, `/handoff-test/${session}/${name}`, name, type, ready ? "ready" : "pending"],
  );
  return Number(row!.id);
}

before(async () => {
  if (skipWithoutDb) return;
  h = await import("./handoffs");
  db = await import("./db");
  me = Number((await db.one<{ id: number }>(
    "INSERT INTO users (username, password_hash, role) VALUES ('handoff-me', 'x', 'viewer') RETURNING id",
  ))!.id);
  other = Number((await db.one<{ id: number }>(
    "INSERT INTO users (username, password_hash, role) VALUES ('handoff-other', 'x', 'editor') RETURNING id",
  ))!.id);
  rootId = Number((await db.one<{ id: number }>(
    "INSERT INTO roots (path, kind, watch) VALUES ('/handoff-test', 'source', false) RETURNING id",
  ))!.id);
  sessionId = Number((await db.one<{ id: number }>(
    "INSERT INTO sessions (root_id, name, source_path) VALUES ($1, 'Noosa', '/handoff-test/Sony/2025-03-14 Noosa') RETURNING id",
    [rootId],
  ))!.id);
  otherSessionId = Number((await db.one<{ id: number }>(
    "INSERT INTO sessions (root_id, name, source_path) VALUES ($1, 'Tewantin', '/handoff-test/Sony/Tewantin') RETURNING id",
    [rootId],
  ))!.id);
  ids.push(await asset(sessionId, "A.ARW", "photo"));
  ids.push(await asset(sessionId, "B.ARW", "photo", false));
  ids.push(await asset(sessionId, "C.MP4", "video"));
});

after(async () => {
  if (skipWithoutDb) return;
  await db.q("DELETE FROM users WHERE id = ANY($1)", [[me, other]]);
  await db.q("DELETE FROM roots WHERE id = $1", [rootId]);
  await db.pool.end();
});

test("the preview counts kinds, unready derivatives and ids that are gone", { skip: skipWithoutDb }, async () => {
  const p = await h.previewHandoff(me, [ids[0], ids[1], ids[2], 999_999_999]);
  assert.equal(p.count, 3);
  assert.equal(p.photos, 2);
  assert.equal(p.videos, 1);
  assert.equal(p.not_ready, 1);
  assert.equal(p.skipped, 1);
  assert.deepEqual(p.session, { id: sessionId, name: "Noosa" });
});

test("a hand-off freezes its media in the order sent, and is its owner's alone", { skip: skipWithoutDb }, async () => {
  const r = await h.createHandoff(me, { assetIds: [ids[2], ids[0]], scope: "selection", toolHint: "studio" });
  assert.equal(r.status, "ok");
  if (r.status !== "ok") return;
  const view = await h.getHandoff(me, r.id);
  assert.ok(view);
  assert.deepEqual(view.assets.map((a) => a.id), [ids[2], ids[0]]);
  assert.equal(view.tool_hint, "studio");
  assert.equal(view.session?.name, "Noosa");
  assert.equal(view.session?.folder, "2025-03-14 Noosa");
  // ATELIER_SHARE_PATH is off by default: the folder's name, never its path.
  assert.equal(view.session?.path, undefined);
  assert.deepEqual(view.counts, { photo: 1, video: 1 });
  // Another account: as if it did not exist.
  assert.equal(await h.getHandoff(other, r.id), null);
  assert.equal(await h.claimHandoff(other, r.id, { kind: "project", id: "p", title: "t", route: "/studio/open/p" }), null);
});

test("a frame trashed later is left out and counted", { skip: skipWithoutDb }, async () => {
  const extra = await asset(sessionId, "D.ARW", "photo");
  const r = await h.createHandoff(me, { assetIds: [extra, ids[0]], scope: "selection", toolHint: null });
  assert.equal(r.status, "ok");
  if (r.status !== "ok") return;
  await db.q("UPDATE assets SET deleted_at = now() WHERE id = $1", [extra]);
  const view = await h.getHandoff(me, r.id);
  assert.deepEqual(view?.assets.map((a) => a.id), [ids[0]]);
  assert.equal(view?.gone, 1);
  // …and a trashed frame never enters a new one.
  const r2 = await h.createHandoff(me, { assetIds: [extra], scope: "asset", toolHint: null });
  assert.deepEqual(r2, { status: "empty", skipped: 1 });
});

test("media from several sessions belong to no one session", { skip: skipWithoutDb }, async () => {
  const far = await asset(otherSessionId, "E.ARW", "photo");
  const r = await h.createHandoff(me, { assetIds: [ids[0], far], scope: "selection", toolHint: "develop" });
  assert.equal(r.status, "ok");
  if (r.status !== "ok") return;
  assert.equal((await h.getHandoff(me, r.id))?.session, null);
});

test("the claim is stored as given and dates the account's last contact", { skip: skipWithoutDb }, async () => {
  const r = await h.createHandoff(me, { assetIds: [ids[0]], scope: "asset", toolHint: "develop" });
  assert.equal(r.status, "ok");
  if (r.status !== "ok") return;
  const target = { kind: "roll", id: "noosa-3b525ba1", title: "Noosa edits", route: "/develop/noosa-3b525ba1" };
  const claimed = await h.claimHandoff(me, r.id, target);
  assert.ok(claimed?.claimed_at);
  assert.deepEqual((await h.getHandoff(me, r.id))?.target, target);
  const p = await h.previewHandoff(me, [ids[0]]);
  assert.ok(p.last_claimed_at);
});

test("an unclaimed hand-off is dropped 30 days on, by its owner's next one", { skip: skipWithoutDb }, async () => {
  const old = await h.createHandoff(me, { assetIds: [ids[0]], scope: "asset", toolHint: null });
  const kept = await h.createHandoff(me, { assetIds: [ids[0]], scope: "asset", toolHint: null });
  assert.equal(old.status, "ok");
  assert.equal(kept.status, "ok");
  if (old.status !== "ok" || kept.status !== "ok") return;
  await h.claimHandoff(me, kept.id, { kind: "roll", id: "r", title: "Kept", route: "/develop/r" });
  await db.q("UPDATE app_handoffs SET created_at = now() - interval '31 days' WHERE id = ANY($1::uuid[])", [
    [old.id, kept.id],
  ]);
  await h.createHandoff(me, { assetIds: [ids[0]], scope: "asset", toolHint: null });
  assert.equal(await h.getHandoff(me, old.id), null);
  assert.ok(await h.getHandoff(me, kept.id), "a claimed hand-off stays");
});
