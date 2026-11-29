// lib/handoffRules.ts: what a hand-off may carry, what Atelier's claim may say,
// and the link — the URL names a host and an id, nothing else.
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  folderName,
  handoffUrl,
  isHandoffId,
  isSafeRoute,
  originOf,
  parseAssetIds,
  parseTarget,
  targetUrl,
  toolFit,
} from "./handoffRules";

test("asset ids keep their order, drop repeats, and refuse anything else whole", () => {
  assert.deepEqual(parseAssetIds([5, 3, 5, 9]), [5, 3, 9]);
  assert.equal(parseAssetIds([1, "2"]), null);
  assert.equal(parseAssetIds([1, 0]), null);
  assert.equal(parseAssetIds([1.5]), null);
  assert.equal(parseAssetIds("1,2"), null);
});

test("the link names the instance by host and the hand-off by id, nothing else", () => {
  const id = "0b8c8f9e-2a1d-4c3e-9f6a-1b2c3d4e5f60";
  assert.equal(
    handoffUrl("https://atelier.steeve.website/", "Winnow.Steeve.Website", id),
    `https://atelier.steeve.website/#/handoff?source=winnow.steeve.website&id=${id}`,
  );
  // A deploy base and a port survive.
  assert.equal(
    handoffUrl("http://localhost:5173/atelier", "localhost:3000", id),
    `http://localhost:5173/atelier/#/handoff?source=localhost%3A3000&id=${id}`,
  );
  assert.ok(isHandoffId(id));
  assert.equal(isHandoffId("../etc"), false);
});

test("a claim's route is a hash path of Atelier's own, never another host", () => {
  assert.ok(isSafeRoute("/develop/noosa-3b525ba1"));
  assert.equal(isSafeRoute("//evil.example/x"), false);
  assert.equal(isSafeRoute("https://evil.example"), false);
  assert.equal(isSafeRoute("develop/x"), false);
  assert.equal(isSafeRoute("/a b"), false);
  assert.equal(isSafeRoute("/a\\b"), false);
  assert.equal(targetUrl("https://atelier.steeve.website", "//evil"), null);
  assert.equal(targetUrl("https://atelier.steeve.website", "/develop/r1"), "https://atelier.steeve.website/#/develop/r1");
});

test("a claim is shaped and bounded, and its title tidied", () => {
  assert.deepEqual(parseTarget({ kind: "roll", id: "r-1", title: "  Noosa   edits ", route: "/develop/r-1" }), {
    kind: "roll",
    id: "r-1",
    title: "Noosa edits",
    route: "/develop/r-1",
  });
  assert.equal(parseTarget({ kind: "Roll", id: "r", title: "t", route: "/x" }), null);
  assert.equal(parseTarget({ kind: "roll", id: "r/1", title: "t", route: "/x" }), null);
  assert.equal(parseTarget({ kind: "roll", id: "r", title: " ", route: "/x" }), null);
  assert.equal(parseTarget({ kind: "roll", id: "r", title: "x".repeat(201), route: "/x" }), null);
  assert.equal(parseTarget([]), null);
});

test("the CORS check compares Atelier's origin, not its address", () => {
  assert.equal(originOf("https://Atelier.Steeve.Website/base"), "https://atelier.steeve.website");
  assert.equal(originOf("not a url"), null);
});

test("a folder's name is the last segment of its path", () => {
  assert.equal(folderName("/nas/Sony/Organized/2025-03-14 Noosa"), "2025-03-14 Noosa");
  assert.equal(folderName("/nas/Sony/Organized/2025-03-14 Noosa/"), "2025-03-14 Noosa");
});

test("Develop takes videos as clips, or Atelier asks when stills came too", () => {
  assert.deepEqual(toolFit("develop", 0, 1), { ok: true, note: "1 video joins as a clip: colour, look and crop." });
  assert.deepEqual(toolFit("develop", 0, 7), { ok: true, note: "7 videos join as clips: colour, look and crop." });
  assert.deepEqual(toolFit("develop", 41, 7), {
    ok: true,
    note: "7 videos: clips on the roll, or a Studio project of their own — Atelier asks.",
  });
  assert.deepEqual(toolFit("develop", 3, 0), { ok: true, note: null });
  assert.deepEqual(toolFit("studio", 0, 1), { ok: true, note: null });
});
