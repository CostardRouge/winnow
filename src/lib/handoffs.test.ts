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

test("a session filter takes the verdict, a star floor, the ♥ and the type, in capture order, never the Trash", { skip: skipWithoutDb }, async () => {
  const sid = Number((await db.one<{ id: number }>(
    "INSERT INTO sessions (root_id, name, source_path) VALUES ($1, 'Scopes', '/handoff-test/Sony/Scopes') RETURNING id",
    [rootId],
  ))!.id);
  const late = await asset(sid, "Z.ARW", "photo");
  const early = await asset(sid, "Y.ARW", "photo");
  const clip = await asset(sid, "C.MP4", "video");
  const starred = await asset(sid, "S.ARW", "photo");
  const trashed = await asset(sid, "X.ARW", "photo");
  await db.q("UPDATE assets SET captured_at = '2025-03-14T08:00:00Z' WHERE id = $1", [late]);
  await db.q("UPDATE assets SET captured_at = '2025-03-14T06:00:00Z' WHERE id = $1", [early]);
  await db.q("UPDATE assets SET captured_at = '2025-03-14T07:00:00Z' WHERE id IN ($1, $2)", [clip, starred]);
  await db.q("UPDATE assets SET deleted_at = now() WHERE id = $1", [trashed]);
  await db.q("INSERT INTO ratings (asset_id, verdict, star) VALUES ($1, 'pick', 4), ($2, 'pick', 0), ($3, 'unrated', 2), ($4, 'pick', 5)", [
    late,
    clip,
    starred,
    trashed,
  ]);
  await db.q("INSERT INTO favourites (asset_id) VALUES ($1)", [early]);
  const { EVERYTHING, PICKS } = await import("./handoffFilter");
  // 06:00, then the two shot at 07:00 by id, then 08:00.
  assert.deepEqual(await h.sessionFilteredIds(sid, EVERYTHING), [early, Math.min(clip, starred), Math.max(clip, starred), late]);
  assert.deepEqual(await h.sessionFilteredIds(sid, PICKS), [clip, late]);
  assert.deepEqual(await h.sessionFilteredIds(sid, { ...PICKS, kinds: ["photo"] }), [late]);
  assert.deepEqual(await h.sessionFilteredIds(sid, { ...EVERYTHING, minStar: 2 }), [starred, late]);
  assert.deepEqual(await h.sessionFilteredIds(sid, { ...EVERYTHING, fav: true }), [early]);
  assert.deepEqual(await h.sessionFilteredIds(sid, { ...EVERYTHING, buckets: ["star"] }), [starred]);
  // Every count is the folder's own, the Trash left out.
  assert.deepEqual(await h.sessionFacets(sid), {
    total: 4,
    buckets: { pick: 2, star: 1, unrated: 1, skip: 0, reject: 0 },
    starsAtLeast: [4, 2, 2, 1, 1, 0],
    fav: 1,
    kinds: { photo: 3, video: 1 },
  });
});

test("only what the document lacks: the rest stays behind and is said, and nothing new is refused", { skip: skipWithoutDb }, async () => {
  const sid = Number((await db.one<{ id: number }>(
    "INSERT INTO sessions (root_id, name, source_path) VALUES ($1, 'OnlyNew', '/handoff-test/Sony/OnlyNew') RETURNING id",
    [rootId],
  ))!.id);
  const a1 = await asset(sid, "N1.ARW", "photo");
  const a2 = await asset(sid, "N2.ARW", "photo");
  const a3 = await asset(sid, "N3.ARW", "photo");
  const a4 = await asset(sid, "N4.ARW", "photo");
  const first = await h.createHandoff(me, { assetIds: [a1, a2], scope: "selection", toolHint: "develop" });
  assert.equal(first.status, "ok");
  if (first.status !== "ok") return;
  const target = { kind: "roll", id: "only-new", title: "Only new", route: "/develop/only-new" };
  await h.claimHandoff(me, first.id, target);
  // The roll registered a3 too, from Atelier's own picker: the document has it.
  await h.registerDocument(me, { assetIds: [a3], target, toolHint: "develop" });

  const { PICKS } = await import("./handoffFilter");
  const next = await h.createHandoff(me, {
    assetIds: [a1, a2, a3, a4],
    scope: "session",
    toolHint: "develop",
    continues: first.id,
    leaveOutOf: first.id,
    filter: { filter: PICKS, label: "Picks", filtered: 7 },
  });
  assert.equal(next.status, "ok");
  if (next.status !== "ok") return;
  assert.equal(next.count, 1);
  assert.equal(next.already, 3);
  const view = await h.getHandoff(me, next.id);
  assert.deepEqual(view?.assets.map((a) => a.id), [a4]);
  assert.deepEqual(view?.left_out, { already: 3, of: "Only new", filtered: 7, filter: "Picks" });
  assert.equal(view?.scope, "picks", "a filter that is exactly Picks keeps the scope Atelier titles by");

  // Everything already there: nothing is written.
  assert.deepEqual(
    await h.createHandoff(me, { assetIds: [a1, a2], scope: "selection", toolHint: "develop", leaveOutOf: first.id }),
    { status: "nothing_new", already: 2 },
  );
  // Nothing left out, nothing said.
  const plain = await h.createHandoff(me, { assetIds: [a4], scope: "asset", toolHint: "develop" });
  assert.equal(plain.status, "ok");
  if (plain.status === "ok") assert.equal((await h.getHandoff(me, plain.id))?.left_out, null);
  // Another account cannot name this document.
  assert.deepEqual(
    await h.createHandoff(other, { assetIds: [a4], scope: "asset", toolHint: null, leaveOutOf: first.id }),
    { status: "bad_continues" },
  );
});

test("Continue: a document already started is offered, with what it lacks, and named by the next hand-off", { skip: skipWithoutDb }, async () => {
  const sid = Number((await db.one<{ id: number }>(
    "INSERT INTO sessions (root_id, name, source_path) VALUES ($1, 'Continue', '/handoff-test/Sony/Continue') RETURNING id",
    [rootId],
  ))!.id);
  const a1 = await asset(sid, "C1.ARW", "photo");
  const a2 = await asset(sid, "C2.ARW", "photo");
  const a3 = await asset(sid, "C3.ARW", "photo");
  const first = await h.createHandoff(me, { assetIds: [a1, a2], scope: "selection", toolHint: "develop" });
  assert.equal(first.status, "ok");
  if (first.status !== "ok") return;
  // Not claimed yet: nothing to continue, and it cannot be named.
  assert.deepEqual((await h.previewHandoff(me, [a1, a2, a3])).continuable, []);
  assert.deepEqual(
    await h.createHandoff(me, { assetIds: [a3], scope: "asset", toolHint: null, continues: first.id }),
    { status: "bad_continues" },
  );
  const target = { kind: "roll", id: "cont-1", title: "Continue edits", route: "/develop/cont-1" };
  await h.claimHandoff(me, first.id, target);
  const [c] = (await h.previewHandoff(me, [a1, a2, a3])).continuable;
  assert.equal(c.handoff_id, first.id);
  assert.deepEqual(c.target, target);
  assert.equal(c.frames, 2);
  assert.equal(c.new, 1);
  // Another account cannot continue it, nor see it offered.
  assert.deepEqual(await h.createHandoff(other, { assetIds: [a3], scope: "asset", toolHint: null, continues: first.id }), {
    status: "bad_continues",
  });
  assert.deepEqual((await h.previewHandoff(other, [a1, a2, a3])).continuable, []);
  const second = await h.createHandoff(me, { assetIds: [a3], scope: "asset", toolHint: "develop", continues: first.id });
  assert.equal(second.status, "ok");
  if (second.status !== "ok") return;
  assert.deepEqual((await h.getHandoff(me, second.id))?.continues, { id: first.id, target });
});

test("a session remembers one row per document, what is pending, finals back and others as a count", { skip: skipWithoutDb }, async () => {
  const sid = Number((await db.one<{ id: number }>(
    "INSERT INTO sessions (root_id, name, source_path) VALUES ($1, 'Band', '/handoff-test/Sony/Band') RETURNING id",
    [rootId],
  ))!.id);
  const a1 = await asset(sid, "B1.ARW", "photo");
  const a2 = await asset(sid, "B2.ARW", "photo");
  const a3 = await asset(sid, "B3.MP4", "video");
  const target = { kind: "roll", id: "band-1", title: "Band edits", route: "/develop/band-1" };
  const h1 = await h.createHandoff(me, { assetIds: [a1, a2], scope: "selection", toolHint: "develop" });
  const h2 = await h.createHandoff(me, { assetIds: [a2, a3], scope: "selection", toolHint: "develop" });
  const pending = await h.createHandoff(me, { assetIds: [a3], scope: "asset", toolHint: "studio" });
  const theirs = await h.createHandoff(other, { assetIds: [a1], scope: "asset", toolHint: "develop" });
  assert.ok(h1.status === "ok" && h2.status === "ok" && pending.status === "ok" && theirs.status === "ok");
  if (h1.status !== "ok" || h2.status !== "ok" || pending.status !== "ok" || theirs.status !== "ok") return;
  await h.claimHandoff(me, h1.id, target);
  await h.claimHandoff(me, h2.id, { ...target, title: "Band edits, renamed" });
  await h.claimHandoff(other, theirs.id, { kind: "roll", id: "theirs", title: "Theirs", route: "/develop/theirs" });
  // A final came back for a1 (Atelier's send-back sets original_asset_id).
  const fin = await asset(sid, "B1-edit.jpg", "photo");
  await db.q("UPDATE assets SET original_asset_id = $1 WHERE id = $2", [a1, fin]);

  const band = await h.sessionInAtelier(me, sid);
  assert.equal(band.docs.length, 1, "two claims of one document are one row");
  assert.equal(band.docs[0].target.title, "Band edits, renamed");
  assert.equal(band.docs[0].frames, 3);
  assert.equal(band.docs[0].finals, 1);
  assert.deepEqual(band.pending.map((p) => p.handoff_id), [pending.id]);
  assert.deepEqual(band.others, [{ name: "handoff-other", docs: 1 }]);
  assert.equal(band.finals, 1);

  const line = await h.assetInAtelier(me, a1);
  assert.deepEqual(line.docs.map((d) => d.target.id), ["band-1"]);
  assert.deepEqual((await h.assetInAtelier(other, a2)).docs, [], "only the caller's documents");

  // Forget the pending one: gone for its owner, refused to anyone else.
  assert.equal(await h.forgetHandoff(other, pending.id), false);
  assert.equal(await h.forgetHandoff(me, pending.id), true);
  assert.deepEqual((await h.sessionInAtelier(me, sid)).pending, []);
});

test("a document Atelier registers is one row that grows, and shows on every session its media come from", { skip: skipWithoutDb }, async () => {
  const s1 = Number((await db.one<{ id: number }>(
    "INSERT INTO sessions (root_id, name, source_path) VALUES ($1, 'Reg one', '/handoff-test/Sony/Reg1') RETURNING id",
    [rootId],
  ))!.id);
  const s2 = Number((await db.one<{ id: number }>(
    "INSERT INTO sessions (root_id, name, source_path) VALUES ($1, 'Reg two', '/handoff-test/Sony/Reg2') RETURNING id",
    [rootId],
  ))!.id);
  const a = await asset(s1, "R1.ARW", "photo");
  const b = await asset(s1, "R2.ARW", "photo");
  const c = await asset(s2, "R3.ARW", "photo");
  const target = { kind: "roll", id: "reg-1", title: "Picked in Atelier", route: "/develop/reg-1" };

  const first = await h.registerDocument(me, { assetIds: [a], target, toolHint: "develop" });
  assert.equal(first.status, "ok");
  if (first.status !== "ok") return;
  assert.equal(first.added, 1);
  const again = await h.registerDocument(me, {
    assetIds: [a, b, c],
    target: { ...target, title: "Picked in Atelier, renamed" },
    toolHint: null,
  });
  assert.equal(again.status, "ok");
  if (again.status !== "ok") return;
  assert.equal(again.id, first.id, "one row per document");
  assert.equal(again.added, 2);
  assert.equal(again.count, 3);
  // Another account registering the same document id gets its own row.
  const theirs = await h.registerDocument(other, { assetIds: [a], target, toolHint: null });
  assert.ok(theirs.status === "ok" && theirs.id !== first.id);

  // Both sessions show it, each counting its own media; it was never sent.
  const band1 = await h.sessionInAtelier(me, s1);
  const band2 = await h.sessionInAtelier(me, s2);
  assert.deepEqual(band1.docs.map((d) => [d.target.title, d.frames, d.from_atelier]), [
    ["Picked in Atelier, renamed", 2, true],
  ]);
  assert.deepEqual(band2.docs.map((d) => [d.target.title, d.frames]), [["Picked in Atelier, renamed", 1]]);
  assert.deepEqual(band1.others, [{ name: "handoff-other", docs: 1 }]);
  // …and it can be continued from Winnow.
  const [cont] = (await h.previewHandoff(me, [a, b])).continuable;
  assert.equal(cont.handoff_id, first.id);
  assert.equal(cont.new, 0);
  // The frame knows it too.
  assert.deepEqual((await h.assetInAtelier(me, c)).docs.map((d) => d.target.id), ["reg-1"]);
  // Nothing left in the library: refused, nothing written.
  const gone = await asset(s2, "R4.ARW", "photo");
  await db.q("UPDATE assets SET deleted_at = now() WHERE id = $1", [gone]);
  assert.deepEqual(await h.registerDocument(me, { assetIds: [gone], target, toolHint: null }), {
    status: "empty",
    skipped: 1,
  });
});

test("each frame carries its local capture day, what a trip's day is", { skip: skipWithoutDb }, async () => {
  const dated = await asset(sessionId, "DAY.ARW", "photo");
  // 21:00 UTC is the next morning in Queensland (+10): the day is the LOCAL one.
  await db.q(
    "UPDATE assets SET captured_at = '2025-03-13T21:00:00Z', capture_offset_min = 600, capture_offset_source = 'gps' WHERE id = $1",
    [dated],
  );
  const r = await h.createHandoff(me, { assetIds: [dated], scope: "asset", toolHint: "roadtrip" });
  assert.equal(r.status, "ok");
  if (r.status !== "ok") return;
  const view = await h.getHandoff(me, r.id);
  assert.equal(view?.assets[0].capture_date, "2025-03-14");
});
