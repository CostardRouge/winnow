// lib/cors.ts: the grant goes to an allowlisted origin only, and EVERY API
// answer varies on Origin — the ungranted one too, or a derivative cached from
// Winnow's own page is served to Atelier without its grant for a year.
import { test } from "node:test";
import assert from "node:assert/strict";
import { apiResponseHeaders, corsResponseHeaders, isAllowedOrigin } from "./cors";

test("an allowed origin gets the grant, compared exactly after normalising", () => {
  const list = ["https://Atelier.steeve.website/"];
  assert.equal(isAllowedOrigin("https://atelier.steeve.website", list), true);
  assert.equal(isAllowedOrigin("https://evil.steeve.website", list), false);
  assert.equal(isAllowedOrigin(null, list), false);
  assert.equal(apiResponseHeaders("https://atelier.steeve.website")["Access-Control-Allow-Origin"], "https://atelier.steeve.website");
});

test("every API answer says it varies on Origin, granted or not", () => {
  assert.equal(corsResponseHeaders("https://atelier.steeve.website").Vary, "Origin");
  // A request with no Origin (Winnow's own <img>) or a refused one: no grant,
  // but the Vary that keeps its cached answer from serving Atelier's request.
  assert.deepEqual(apiResponseHeaders(null), { Vary: "Origin" });
});
