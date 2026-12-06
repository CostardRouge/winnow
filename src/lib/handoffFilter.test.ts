// lib/handoffFilter.ts: what of a session travels to Atelier.
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  EVERYTHING,
  PICKS,
  activeCount,
  bucketOf,
  defaultFilter,
  filterLabel,
  parseFilter,
  sameFilter,
  scopeFor,
} from "./handoffFilter";

test("a flag beats a star, and a star with no flag is its own bucket", () => {
  assert.equal(bucketOf("pick", 3), "pick");
  assert.equal(bucketOf("reject", 5), "reject");
  assert.equal(bucketOf("skip", 0), "skip");
  assert.equal(bucketOf("unrated", 2), "star");
  assert.equal(bucketOf(null, null), "unrated");
});

test("a folder opens on its picks when it has any, else on all of it", () => {
  const facets = (pick: number) => ({ buckets: { pick, star: 3, unrated: 40, skip: 0, reject: 1 } });
  assert.deepEqual(defaultFilter(facets(48)), PICKS);
  assert.deepEqual(defaultFilter(facets(0)), EVERYTHING);
});

test("a filter is read strictly, in the canonical order", () => {
  assert.deepEqual(parseFilter({ buckets: ["star", "pick"], kinds: ["video", "photo"] }), {
    buckets: ["pick", "star"],
    minStar: 0,
    fav: false,
    kinds: ["photo", "video"],
  });
  assert.deepEqual(parseFilter({ buckets: ["pick"], kinds: ["photo"], minStar: 3, fav: true }), {
    buckets: ["pick"],
    minStar: 3,
    fav: true,
    kinds: ["photo"],
  });
  assert.equal(parseFilter({ buckets: [], kinds: ["photo"] }), null, "nothing ticked is never a filter");
  assert.equal(parseFilter({ buckets: ["pick"], kinds: [] }), null);
  assert.equal(parseFilter({ buckets: ["maybe"], kinds: ["photo"] }), null);
  assert.equal(parseFilter({ buckets: ["pick"], kinds: ["photo"], minStar: 6 }), null);
  assert.equal(parseFilter({ buckets: ["pick"], kinds: ["photo"], minStar: 1.5 }), null);
  assert.equal(parseFilter({ buckets: ["pick"], kinds: ["photo"], fav: "yes" }), null);
  assert.equal(parseFilter(["pick"]), null);
});

test("the dialog counts what narrows, and names it in a few words", () => {
  assert.equal(activeCount(EVERYTHING), 0);
  assert.equal(activeCount(PICKS), 1);
  assert.equal(activeCount({ buckets: ["pick", "star"], minStar: 3, fav: true, kinds: ["photo"] }), 4);
  assert.equal(filterLabel(EVERYTHING), "");
  assert.equal(filterLabel(PICKS), "Picks");
  assert.equal(filterLabel({ buckets: ["pick", "star"], minStar: 3, fav: true, kinds: ["video"] }), "Picks + Starred · ★3+ · ♥ · Clips");
});

test("the row keeps the two scopes it always named, and 'session' for any other filter", () => {
  assert.equal(scopeFor(PICKS), "picks");
  assert.equal(scopeFor({ ...EVERYTHING, fav: true }), "favourites");
  assert.equal(scopeFor(EVERYTHING), "session");
  assert.equal(scopeFor({ ...PICKS, kinds: ["photo"] }), "session");
  assert.equal(sameFilter(PICKS, { buckets: ["pick"], minStar: 0, fav: false, kinds: ["photo", "video"] }), true);
});
