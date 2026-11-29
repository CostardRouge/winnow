import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { SESAME_ERRORS } from "@/lib/sesameMessages";
import { SesameButton } from "./SesameButton";

// « Sign in with Sésame » is copied from Sésame's reference (/brand on Sésame,
// src/lib/signin-button.ts there): these tests hold the copy to it, so a
// local "improvement" fails here instead of drifting from the other apps.

test("draws the reference's button: plate, arch with its vermilion dot, the words", () => {
  const html = renderToStaticMarkup(createElement(SesameButton, { href: "/api/auth/sesame/login?next=%2Flibrary" }));
  assert.match(html, /^<a class="sesame-button" href="\/api\/auth\/sesame\/login\?next=%2Flibrary">/);
  assert.match(html, /<svg class="sesame-arch" viewBox="14 14 36 36" width="22" height="22" aria-hidden="true">/);
  assert.match(html, /stroke="currentColor"/, "the arch takes the button's colour");
  assert.match(html, /<circle cx="32" cy="38" r="4" fill="#d9442a"><\/circle>/, "its dot stays vermilion");
  assert.match(html, /<span>Sign in with Sésame<\/span><\/a>$/);
});

test("names its variants by class, ink being the bare one", () => {
  const html = renderToStaticMarkup(
    createElement(SesameButton, { href: "/x", variant: "outline", size: "lg", wide: true }),
  );
  assert.match(html, /class="sesame-button outline lg wide"/);
});

test("ships the reference's CSS, in Sésame's colours", () => {
  const css = readFileSync(new URL("../globals.css", import.meta.url), "utf8");
  for (const rule of [
    ".sesame-button { display: inline-flex; align-items: center; justify-content: center; gap: 10px; box-sizing: border-box; min-height: 44px; padding: 0 18px 0 14px; border: 1.5px solid #1b1813; border-radius: 10px; background: #1b1813; color: #f4f0e7; font: inherit; font-size: 15px; font-weight: 600; line-height: 1.2; text-decoration: none; white-space: nowrap; cursor: pointer; }",
    ".sesame-button.paper { background: #f4f0e7; border-color: #f4f0e7; color: #1b1813; }",
    ".sesame-button.lg { min-height: 52px; font-size: 16px; }",
  ]) {
    assert.ok(css.includes(rule), `globals.css carries: ${rule.slice(0, 40)}…`);
  }
});

test("says the house's three failures in the reference's words", () => {
  assert.equal(SESAME_ERRORS.expired, "The sign-in with Sésame took too long or started in another tab. Try again.");
  assert.equal(SESAME_ERRORS.refused, "Sésame did not let you into Winnow. Ask the person who runs it for access.");
  assert.equal(
    SESAME_ERRORS.failed,
    "Sésame could not be reached, or its answer could not be checked. Try again in a moment.",
  );
});
