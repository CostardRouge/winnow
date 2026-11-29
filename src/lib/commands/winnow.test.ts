import { test } from "node:test";
import assert from "node:assert/strict";
import sharp from "sharp";
import { createCommandRegistry, type CommandError } from "./registry";
import { HttpError, facesFilter, httpClient, resolvePeople, winnowCommands, type PersonRow, type WinnowClient } from "./winnow";
import { BRIDGE_VERSION, bridgeLabel } from "./bridgeVersion";
import { imageSize } from "./imageSize";

type Call = { method: string; path: string; body?: unknown };

function fakeClient(opts: { role?: string; via?: string; timeline?: boolean; bytes?: Uint8Array; asset?: object; search?: object; rejected?: number[]; peopleOff?: boolean; atelier?: boolean } = {}) {
  const calls: Call[] = [];
  const client: WinnowClient = {
    base: "https://winnow.test",
    async json(method, path, body) {
      calls.push({ method, path, body });
      if (path === "/api/auth/me")
        return { user: { id: 1, username: "steeve", displayName: null, role: opts.role ?? "editor", via: opts.via ?? "agent" } } as never;
      if (path === "/api/capabilities") return { api: { version: 1 }, media: { timeline: opts.timeline ?? false } } as never;
      if (path.startsWith("/api/assets?") && path.includes("verdict=reject") && path.includes("ids="))
        return { assets: (opts.rejected ?? []).map((id) => ({ ...ROW, id })), next_cursor: null } as never;
      if (path.startsWith("/api/assets?")) return { assets: [ROW], next_cursor: "abc" } as never;
      if (/^\/api\/assets\/\d+$/.test(path)) return { asset: opts.asset ?? ROW } as never;
      if (path.endsWith("/rating")) return { rating: { asset_id: 7, ...(body as object) } } as never;
      if (path.startsWith("/api/sessions"))
        return { sessions: [1, 2, 3].map((id) => ({ id, name: `f${id}`, asset_count: 10, pick_count: 1, reject_count: 2, skip_count: 0, unrated_count: 7, status: "to_sort", captured_at_min: null, captured_at_max: null, ignored: false, last_reviewed_at: null, device_hint: null })) } as never;
      if (path === "/api/features") return { features: { people: !opts.peopleOff } } as never;
      if (path === "/api/people/suggestions") return { suggestions: [{ a: 1, b: 2, similarity: 0.81234 }], more: false } as never;
      if (path.startsWith("/api/people/") && method === "GET")
        return { person: { id: 1, name: "Vanessa" }, faces: [{ id: 10, asset_id: 7, score: 0.93859 }, { id: 11, asset_id: 8, score: 0.5 }] } as never;
      if (path.startsWith("/api/people/")) return { ok: true } as never;
      if (path.endsWith("/faces"))
        return { faces: [{ id: 5, person_id: 1, person_name: "Vanessa", score: 0.85629, x1: 1, y1: 2, x2: 3, y2: 4, img_width: 2048, img_height: 1365 }] } as never;
      if (path === "/api/people")
        return { people: [
          { id: 1, name: "Vanessa", hidden: false, asset_count: 9, incoming_asset_count: 8, gallery_asset_count: 1, cover_face_id: 10 },
          { id: 2, name: null, hidden: false, asset_count: 5, incoming_asset_count: 5, gallery_asset_count: 0, cover_face_id: null },
          { id: 3, name: "Hidden", hidden: true, asset_count: 4, incoming_asset_count: 4, gallery_asset_count: 0 },
        ] } as never;
      if (path.startsWith("/api/search")) return (opts.search ?? { items: [{ ...ROW, distance: 0.21234 }], enabled: true, indexed: 10 }) as never;
      if (path === "/api/handoffs/status")
        return { enabled: opts.atelier !== false, atelier_url: opts.atelier === false ? null : "https://atelier.test", cors_allowed: true } as never;
      if (path === "/api/handoffs" && method === "POST")
        return { id: "0b8c8f9e-2a1d-4c3e-9f6a-1b2c3d4e5f60", count: 3, skipped: 0 } as never;
      return {} as never;
    },
    async bytes(path) {
      calls.push({ method: "GET", path });
      return opts.bytes ?? new Uint8Array();
    },
  };
  const reg = createCommandRegistry();
  reg.register("winnow", winnowCommands(client));
  return { reg, calls };
}

const ROW = {
  id: 7,
  filename: "DSC01234.ARW",
  ext: "arw",
  media_type: "photo",
  rel_path: "2025/01/DSC01234.ARW",
  session_id: 3,
  captured_at: "2025-01-04T10:00:00Z",
  capture_date: "2025-01-04T00:00:00.000Z",
  width: 7008,
  height: 4672,
  duration_s: null,
  device: "Sony ILCE-7CM2",
  camera_model: "ILCE-7CM2",
  lens: "FE 35mm F1.8",
  iso: 100,
  aperture: 2.8,
  shutter: "1/250",
  focal_length: 35,
  place_city: "Sydney",
  place_country: "Australia",
  place_poi: null,
  gps_lat: -33.8,
  gps_lon: 151.2,
  derivative_status: "ready",
  verdict: "pick",
  star: 3,
  color_label: null,
  rated_via: "agent",
  tags: [],
  companion_id: 8,
  group_kind: "raw_jpeg",
  burst_id: null,
  burst_count: null,
  burst_kind: null,
  face_count: 0,
  sharpness: null,
};

const failure = (p: Promise<unknown>) =>
  p.then(
    () => null,
    (e: CommandError) => `${e.code}: ${e.message}`,
  );

test("a viewer token is told why it cannot cull, before it tries", async () => {
  const { reg, calls } = fakeClient({ role: "viewer" });
  const cull = (await reg.list()).find((c) => c.id === "cull.set")!;
  assert.equal(cull.available, false);
  assert.match(cull.reason!, /reads only .* editor token/);
  assert.match((await failure(reg.execute("cull.set", { id: 7, verdict: "pick" })))!, /^unavailable/);
  assert.ok(!calls.some((c) => c.method === "PATCH"), "nothing was sent");
});

test("cull.set sends the grid's own PATCH, colour 'none' clearing the label", async () => {
  const { reg, calls } = fakeClient();
  await reg.execute("cull.set", { id: 7, verdict: "reject", star: 0, color: "none" });
  assert.deepEqual(calls.at(-1), {
    method: "PATCH",
    path: "/api/assets/7/rating",
    body: { verdict: "reject", star: 0, color: null },
  });
  assert.match((await failure(reg.execute("cull.set", { id: 7 })))!, /^invalid: nothing to set/);
  assert.match((await failure(reg.execute("cull.set", { id: 7, star: 6 })))!, /above its maximum 5/);
});

test("assets.list maps a day onto the filter and folds by default", async () => {
  const { reg, calls } = fakeClient();
  const r = (await reg.execute("assets.list", { day: "2025-01-04", verdict: "pick" })) as {
    assets: { culling: object; exposure: string; pair: object }[];
    next_cursor: string;
  };
  const url = new URL(`https://x${calls.at(-1)!.path}`);
  assert.equal(url.pathname, "/api/assets");
  assert.equal(url.searchParams.get("date_from"), "2025-01-04");
  assert.equal(url.searchParams.get("date_to"), "2025-01-04");
  assert.equal(url.searchParams.get("collapse"), "1");
  assert.equal(url.searchParams.get("verdict"), "pick");
  assert.equal(url.searchParams.get("limit"), "50");
  assert.deepEqual(r.assets[0].culling, { verdict: "pick", star: 3, color: null, by: "agent" });
  assert.equal(r.assets[0].exposure, "35mm f/2.8 1/250s ISO 100");
  assert.equal((r.assets[0] as unknown as { day: string }).day, "2025-01-04");
  assert.deepEqual(r.assets[0].pair, { kind: "raw_jpeg", companion_id: 8 });
  assert.equal(r.next_cursor, "abc");
  assert.match((await failure(reg.execute("assets.list", { day: "2025-1-4" })))!, /YYYY-MM-DD/);
  assert.match((await failure(reg.execute("assets.list", { day: "2025-01-04", from: "2025-01-01" })))!, /not both/);
});

test("library.days refuses a reversed or over-long span", async () => {
  const { reg } = fakeClient();
  assert.match((await failure(reg.execute("library.days", { from: "2025-02-01", to: "2025-01-01" })))!, /before/);
  assert.match((await failure(reg.execute("library.days", { from: "2020-01-01", to: "2025-01-01" })))!, /366 at most/);
  await reg.execute("library.days", { from: "2025-01-01", to: "2025-12-31", kind: "incoming" });
});

test("library.chapters is unavailable while the Timeline is off, with the reason", async () => {
  const off = fakeClient({ timeline: false });
  const c = (await off.reg.list()).find((x) => x.id === "library.chapters")!;
  assert.equal(c.available, false);
  assert.match(c.reason!, /Timeline is turned off/);
});

test("app.status says who the agent is and whether it may write", async () => {
  const { reg } = fakeClient({ role: "viewer", via: "agent", timeline: true });
  assert.deepEqual(await reg.execute("app.status"), {
    instance: "https://winnow.test",
    api: 1,
    actsAs: "steeve",
    role: "viewer",
    via: "agent",
    writes: false,
    markedAsAgent: true,
    timeline: true,
    // This bridge's own number; the fake instance names no served bridge
    // (an instance from before numbering), so no latestBridge / update.
    bridge: bridgeLabel(BRIDGE_VERSION),
  });
});

test("assets.look answers the thumbnail as a picture, sized from its header", async () => {
  const webp = new Uint8Array(
    await sharp({ create: { width: 400, height: 267, channels: 3, background: "#888" } }).webp().toBuffer(),
  );
  const { reg, calls } = fakeClient({ bytes: webp });
  const img = (await reg.execute("assets.look", { id: 7 })) as Record<string, unknown>;
  assert.equal(calls.at(-1)!.path, "/api/assets/7/thumb");
  assert.equal(img.kind, "image");
  assert.equal(img.mimeType, "image/webp");
  assert.equal(img.width, 400);
  assert.equal(img.height, 267);
  assert.equal(Buffer.from(img.data as string, "base64").length, webp.length);

  const video = fakeClient({ bytes: webp, asset: { ...ROW, media_type: "video" } });
  assert.match((await failure(video.reg.execute("assets.look", { id: 7, detail: true })))!, /^invalid: a video's proxy is a movie/);
  const pending = fakeClient({ asset: { ...ROW, derivative_status: "pending" } });
  assert.match((await failure(pending.reg.execute("assets.look", { id: 7 })))!, /^unavailable: no picture yet/);
});

test("imageSize reads WebP (lossy, lossless, extended), PNG and JPEG headers", async () => {
  const base = () => sharp({ create: { width: 123, height: 45, channels: 4, background: { r: 1, g: 2, b: 3, alpha: 0.5 } } });
  const cases: [string, Buffer][] = [
    ["image/webp", await base().webp().toBuffer()],
    ["image/webp", await base().webp({ lossless: true }).toBuffer()],
    ["image/webp", await base().withMetadata().webp().toBuffer()],
    ["image/png", await base().png().toBuffer()],
    ["image/jpeg", await base().jpeg().toBuffer()],
  ];
  for (const [mime, buf] of cases) {
    assert.deepEqual(imageSize(new Uint8Array(buf)), { mimeType: mime, width: 123, height: 45 });
  }
  assert.equal(imageSize(new Uint8Array([1, 2, 3])), null);
});

test("httpClient sends the Bearer token and surfaces the server's error text", async () => {
  const seen: { url: string; init: RequestInit }[] = [];
  const fakeFetch = (async (url: string, init: RequestInit) => {
    seen.push({ url, init });
    return new Response(JSON.stringify({ error: "requires the editor role (you are viewer)" }), { status: 403 });
  }) as unknown as typeof fetch;
  const c = httpClient("https://w.test/", "wnw_secret", fakeFetch);
  await assert.rejects(c.json("PATCH", "/api/assets/1/rating", { star: 1 }), (e: HttpError) => {
    assert.equal(e.status, 403);
    assert.match(e.message, /HTTP 403 requires the editor role/);
    return true;
  });
  assert.equal(seen[0].url, "https://w.test/api/assets/1/rating");
  assert.equal((seen[0].init.headers as Record<string, string>).Authorization, "Bearer wnw_secret");
});

test("cull.setMany sends the bulk gesture, the pile only when asked", async () => {
  const { reg, calls } = fakeClient();
  await reg.execute("cull.setMany", { ids: [7, 9], verdict: "reject", wholePile: true });
  assert.deepEqual(calls.at(-1), {
    method: "POST",
    path: "/api/ratings/bulk",
    body: { ids: [7, 9], verdict: "reject", expand_bursts: true },
  });
  await reg.execute("cull.setMany", { ids: [7], star: 2 });
  assert.deepEqual(calls.at(-1)!.body, { ids: [7], star: 2 });
  assert.match((await failure(reg.execute("cull.setMany", { ids: [7] })))!, /^invalid: nothing to set/);
  const many = Array.from({ length: 501 }, (_, i) => i + 1);
  assert.match((await failure(reg.execute("cull.setMany", { ids: many, verdict: "pick" })))!, /500 at most/);
});

test("tags.assign sends trimmed names and refuses an empty gesture", async () => {
  const { reg, calls } = fakeClient();
  await reg.execute("tags.assign", { ids: [7], add: [" keeper "], remove: ["todo"] });
  assert.deepEqual(calls.at(-1), {
    method: "POST",
    path: "/api/tags/assign",
    body: { ids: [7], add: ["keeper"], remove: ["todo"] },
  });
  assert.match((await failure(reg.execute("tags.assign", { ids: [7] })))!, /^invalid: nothing to do/);
  assert.match((await failure(reg.execute("tags.assign", { ids: [7], add: ["  "] })))!, /1–64 characters/);
  const ro = fakeClient({ role: "viewer" });
  assert.match((await failure(ro.reg.execute("tags.assign", { ids: [7], add: ["x"] })))!, /^unavailable/);
});

test("library.folders defaults to Incoming and says when it shows part", async () => {
  const { reg, calls } = fakeClient();
  const r = (await reg.execute("library.folders", { progress: "incomplete", limit: 2 })) as { total: number; shown: number; folders: { id: number; unrated: number }[] };
  const url = new URL(`https://x${calls.at(-1)!.path}`);
  assert.equal(url.searchParams.get("kind"), "incoming");
  assert.equal(url.searchParams.get("progress"), "incomplete");
  assert.equal(r.total, 3);
  assert.equal(r.shown, 2);
  assert.deepEqual(r.folders.map((f) => f.id), [1, 2]);
  assert.equal(r.folders[0].unrated, 7);
});

test("people.list hides hidden stacks and filters to named ones on request", async () => {
  const { reg } = fakeClient();
  const all = (await reg.execute("people.list")) as { total: number; people: { id: number }[] };
  assert.deepEqual(all.people.map((x) => x.id), [1, 2]);
  const named = (await reg.execute("people.list", { named: true })) as { people: { id: number; name: string }[] };
  assert.deepEqual(named.people, [{ id: 1, name: "Vanessa", media: 9, incoming: 8, gallery: 1 }]);
});

test("assets.search summarises hits and reports an index that is off", async () => {
  const { reg, calls } = fakeClient();
  const r = (await reg.execute("assets.search", { text: " sunset ", source: "incoming" })) as { enabled: boolean; assets: { id: number; distance: number }[] };
  const url = new URL(`https://x${calls.at(-1)!.path}`);
  assert.equal(url.searchParams.get("q"), "sunset");
  assert.equal(url.searchParams.get("limit"), "30");
  assert.deepEqual([r.enabled, r.assets[0].id, r.assets[0].distance], [true, 7, 0.212]);
  const off = fakeClient({ search: { items: [], enabled: false, reason: "pgvector not installed" } });
  assert.deepEqual(await off.reg.execute("assets.search", { text: "x" }), { enabled: false, reason: "pgvector not installed", assets: [] });
  assert.match((await failure(reg.execute("assets.search", { text: "   " })))!, /1–300/);
});

test("assets.list maps folder, tag, people, camera and city onto the filter", async () => {
  const { reg, calls } = fakeClient();
  await reg.execute("assets.list", { folder: 12, tag: "keeper", people: [515], camera: "ILCE-7CM2", city: "Ubud" });
  const sp = new URL(`https://x${calls.at(-1)!.path}`).searchParams;
  assert.deepEqual(
    ["session_id", "tags", "person", "camera_model", "place_city"].map((k) => sp.get(k)),
    ["12", "keeper", "515", "ILCE-7CM2", "Ubud"],
  );
});

test("trash.move trashes only rejected media, refusing the whole call otherwise", async () => {
  const { reg, calls } = fakeClient({ rejected: [7] });
  const err = (await failure(reg.execute("trash.move", { ids: [7, 9] })))!;
  assert.match(err, /^invalid: not rejected .*: 9 — reject them first .*nothing was trashed/);
  assert.ok(!calls.some((c) => c.path === "/api/assets/delete"), "nothing was sent");
  const check = new URL(`https://x${calls.at(-1)!.path}`).searchParams;
  assert.deepEqual([check.get("ids"), check.get("verdict")], ["7,9", "reject"]);

  await reg.execute("trash.move", { ids: [7, 7] });
  assert.deepEqual(calls.at(-1), { method: "POST", path: "/api/assets/delete", body: { ids: [7] } });
  await reg.execute("trash.restore", { ids: [7] });
  assert.deepEqual(calls.at(-1)!.body, { ids: [7], restore: true });
});

test("assets.lookMany answers one picture per id, skipping one without a derivative", async () => {
  const webp = new Uint8Array(
    await sharp({ create: { width: 40, height: 30, channels: 3, background: "#888" } }).webp().toBuffer(),
  );
  const calls: string[] = [];
  const client: WinnowClient = {
    base: "x",
    async json(_m, path) {
      calls.push(path);
      if (path === "/api/auth/me") return { user: { role: "viewer", via: "agent" } } as never;
      const id = Number(path.split("/").pop());
      return { asset: { ...ROW, id, derivative_status: id === 2 ? "pending" : "ready" } } as never;
    },
    async bytes() {
      return webp;
    },
  };
  const reg = createCommandRegistry();
  reg.register("w", winnowCommands(client));
  const out = (await reg.execute("assets.lookMany", { ids: [1, 2, 3] })) as Record<string, unknown>[];
  assert.deepEqual(out.map((o) => o.kind ?? `skipped ${o.skipped}`), ["image", "skipped 2", "image"]);
  assert.equal(out[2].width, 40);
  assert.match(String(out[1].why), /no picture yet/);
  assert.match((await failure(reg.execute("assets.lookMany", { ids: Array.from({ length: 13 }, (_, i) => i + 1) })))!, /12 at most/);
});

const PEOPLE: PersonRow[] = [
  { id: 1, name: "Vanessa", hidden: false, asset_count: 9, incoming_asset_count: 8, gallery_asset_count: 1 },
  { id: 2, name: "Élio", hidden: false, asset_count: 5, incoming_asset_count: 5, gallery_asset_count: 0 },
  { id: 3, name: "Sam", hidden: false, asset_count: 3, incoming_asset_count: 3, gallery_asset_count: 0 },
  { id: 4, name: "Sam", hidden: false, asset_count: 2, incoming_asset_count: 2, gallery_asset_count: 0 },
  { id: 5, name: null, hidden: false, asset_count: 2, incoming_asset_count: 2, gallery_asset_count: 0 },
];

test("resolvePeople matches whole names regardless of case and accents, and refuses guesses", () => {
  assert.deepEqual(resolvePeople(["vanessa", " ELIO "], PEOPLE), [1, 2]);
  assert.throws(() => resolvePeople(["Sam"], PEOPLE), /names 2 people: #3, #4/);
  assert.throws(() => resolvePeople(["Van"], PEOPLE), /nobody is named "Van" — close: Vanessa \(#1\)/);
  assert.throws(() => resolvePeople(["Zoé"], PEOPLE), /nobody is named "Zoé" — people.list/);
});

test("facesFilter maps none, any, solo and group onto the face filters", () => {
  assert.deepEqual(facesFilter("none"), { has_faces: "false" });
  assert.deepEqual(facesFilter("any"), { has_faces: "true" });
  assert.deepEqual(facesFilter("solo"), { face_count: "1" });
  assert.equal(facesFilter("group").face_count.split(",")[0], "2");
  assert.equal(facesFilter("group").face_count.split(",").at(-1), "30");
  assert.deepEqual(facesFilter(undefined), {});
});

test("assets.list resolves who, people and together into person + person_mode", async () => {
  const { reg, calls } = fakeClient();
  await reg.execute("assets.list", { who: ["vanessa"], people: [2], together: true, faces: "group" });
  const sp = new URL(`https://x${calls.at(-1)!.path}`).searchParams;
  assert.equal(sp.get("person"), "2,1");
  assert.equal(sp.get("person_mode"), "all");
  assert.ok(sp.get("face_count")?.startsWith("2,3"));
  await reg.execute("assets.list", { people: [2] });
  assert.equal(new URL(`https://x${calls.at(-1)!.path}`).searchParams.get("person_mode"), null);
  assert.match((await failure(reg.execute("assets.list", { people: [2], together: true })))!, /two people or more/);
  assert.match((await failure(reg.execute("assets.list", { who: ["nobody"] })))!, /^invalid: nobody is named/);
});

test("people.sheet answers one labelled face per person and names the ones it skips", async () => {
  const webp = new Uint8Array(
    await sharp({ create: { width: 256, height: 256, channels: 3, background: "#888" } }).webp().toBuffer(),
  );
  const { reg, calls } = fakeClient({ bytes: webp });
  const out = (await reg.execute("people.sheet", { ids: [1, 2] })) as Record<string, unknown>[];
  assert.equal(out[0].kind, "image");
  assert.equal(out[0].note, "#1 Vanessa — 9 media");
  assert.equal(calls.at(-1)!.path, "/api/faces/10/thumb");
  assert.match(String(out[1].why), /#2 \(unnamed\) — 5 media: no face to show/);
  assert.match((await failure(reg.execute("people.sheet", { ids: [99] })))!, /no such person: 99/);
});

test("people writes go through the People page's routes and wait for the section and an editor", async () => {
  const { reg, calls } = fakeClient();
  await reg.execute("people.name", { id: 5, name: "  Lou " });
  assert.deepEqual(calls.at(-1), { method: "PATCH", path: "/api/people/5", body: { name: "Lou" } });
  await reg.execute("people.name", { id: 5, name: "" });
  assert.deepEqual(calls.at(-1)!.body, { name: null });
  await reg.execute("people.hide", { id: 5, hidden: true });
  assert.deepEqual(calls.at(-1)!.body, { hidden: true });
  await reg.execute("people.merge", { from: 4, into: 3 });
  assert.deepEqual(calls.at(-1), { method: "POST", path: "/api/people/3/merge", body: { source_id: 4 } });
  await reg.execute("people.reassign", { person: 3, assets: [7, 8] });
  assert.deepEqual(calls.at(-1), { method: "POST", path: "/api/people/3/reassign", body: { asset_ids: [7, 8] } });
  assert.match((await failure(reg.execute("people.merge", { from: 3, into: 3 })))!, /same person/);

  const ro = fakeClient({ role: "viewer" });
  assert.match((await failure(ro.reg.execute("people.name", { id: 5, name: "x" })))!, /^unavailable: this token reads only/);
  const off = fakeClient({ peopleOff: true });
  assert.match((await failure(off.reg.execute("people.merge", { from: 4, into: 3 })))!, /People section is turned off/);
  assert.match((await failure(off.reg.execute("people.get", { id: 1 })))!, /People section is turned off/);
});

test("people.get, people.suggestions and assets.faces summarise their routes", async () => {
  const { reg } = fakeClient();
  const g = (await reg.execute("people.get", { id: 1, faces: 1 })) as { facesTotal: number; faces: unknown[] };
  assert.equal(g.facesTotal, 2);
  assert.deepEqual(g.faces, [{ face: 10, asset: 7, score: 0.939 }]);
  const s = (await reg.execute("people.suggestions")) as { pairs: { a: { name: string }; similarity: number }[] };
  assert.equal(s.pairs[0].a.name, "Vanessa");
  assert.equal(s.pairs[0].similarity, 0.812);
  const f = (await reg.execute("assets.faces", { id: 7 })) as { faces: { name: string; box: number[] }[] };
  assert.deepEqual(f.faces[0].box, [1, 2, 3, 4]);
  assert.equal(f.faces[0].name, "Vanessa");
});

test("atelier.handoff writes a hand-off and answers the link the person opens", async () => {
  const { reg, calls } = fakeClient({ role: "viewer" });
  const r = (await reg.execute("atelier.handoff", { folder: 3, scope: "picks", tool: "develop" })) as {
    link: string;
    count: number;
  };
  assert.deepEqual(calls.find((c) => c.path === "/api/handoffs")?.body, {
    session_id: 3,
    scope: "picks",
    tool_hint: "develop",
  });
  assert.equal(r.link, "https://atelier.test/#/handoff?source=winnow.test&id=0b8c8f9e-2a1d-4c3e-9f6a-1b2c3d4e5f60");
  assert.equal(r.count, 3);
  // ids, one of them: an `asset` hand-off; neither or both: refused.
  await reg.execute("atelier.handoff", { ids: [7] });
  assert.deepEqual(calls.filter((c) => c.path === "/api/handoffs").at(-1)?.body, {
    asset_ids: [7],
    scope: "asset",
    tool_hint: "ask",
  });
  assert.match((await failure(reg.execute("atelier.handoff", {})))!, /^invalid: give either ids or folder/);
  assert.match((await failure(reg.execute("atelier.handoff", { ids: [7], folder: 3 })))!, /^invalid/);
});

test("atelier.handoff is unavailable on an instance with no Atelier", async () => {
  const { reg } = fakeClient({ atelier: false });
  assert.match((await failure(reg.execute("atelier.handoff", { ids: [7] })))!, /^unavailable: Atelier is not set up/);
});
