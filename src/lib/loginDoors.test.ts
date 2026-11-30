// lib/loginDoors.ts + lib/sesameMessages.ts: which doors /login opens when
// PASSWORD_LOGIN_ENABLED and Sésame are on or off. Pure, no database.
import { test } from "node:test";
import assert from "node:assert/strict";
import { passwordFields, sesameOnly, straightToSesame } from "./loginDoors";
import { SESAME_ERRORS, UNLINKED_WITHOUT_PASSWORD, sesameMessage } from "./sesameMessages";

const both = { password: true, sesame: true };
const sesameAlone = { password: false, sesame: true };
const passwordAlone = { password: true, sesame: false };
const plain = { sesameError: null, signedOut: false, setupNeeded: false };

test("Sésame is the only door only when the password is off AND Sésame is set", () => {
  assert.equal(sesameOnly(sesameAlone), true);
  assert.equal(sesameOnly(both), false);
  assert.equal(sesameOnly(passwordAlone), false);
  // The configuration refuses this at boot; the page must not read it as « Sésame only ».
  assert.equal(sesameOnly({ password: false, sesame: false }), false);
});

test("with Sésame alone, a plain visit goes straight to Sésame", () => {
  assert.equal(straightToSesame(sesameAlone, plain), true);
  assert.equal(straightToSesame(sesameAlone, { sesameError: null, signedOut: false }), true);
});

test("with the password still on, /login is always drawn (pattern B)", () => {
  assert.equal(straightToSesame(both, plain), false);
  assert.equal(straightToSesame(passwordAlone, plain), false);
});

test("after a sign-out the page is drawn, or Sésame would sign the person right back in", () => {
  assert.equal(straightToSesame(sesameAlone, { ...plain, signedOut: true }), false);
});

test("after a failed round trip the page is drawn, or it would loop", () => {
  for (const code of Object.keys(SESAME_ERRORS))
    assert.equal(straightToSesame(sesameAlone, { ...plain, sesameError: code }), false, code);
});

test("a fresh install keeps its setup form whatever the doors", () => {
  assert.equal(straightToSesame(sesameAlone, { ...plain, setupNeeded: true }), false);
});

test("the password fields: shown alone, behind a link beside Sésame, or not at all", () => {
  const closed = { setup: false, opened: false };
  assert.equal(passwordFields(passwordAlone, closed), "shown", "no Sésame: the password is the door");
  assert.equal(passwordFields(both, closed), "link", "Sésame leads, the password waits behind a link");
  assert.equal(passwordFields(both, { setup: false, opened: true }), "shown");
  assert.equal(passwordFields(sesameAlone, closed), "none");
  assert.equal(passwordFields(sesameAlone, { setup: false, opened: true }), "none", "a link cannot reopen a closed door");
  for (const doors of [both, sesameAlone, passwordAlone])
    assert.equal(passwordFields(doors, { setup: true, opened: false }), "shown", "the first-run form always shows");
});

test("unlinked never points at a password form that is not there", () => {
  assert.equal(sesameMessage("unlinked", true), SESAME_ERRORS.unlinked);
  assert.equal(sesameMessage("unlinked", false), UNLINKED_WITHOUT_PASSWORD);
  assert.doesNotMatch(UNLINKED_WITHOUT_PASSWORD, /password/i);
  assert.equal(sesameMessage("failed", false), SESAME_ERRORS.failed);
  assert.equal(sesameMessage("toString", true), null, "an inherited key is not a message");
  assert.equal(sesameMessage("nope", true), null);
  assert.equal(sesameMessage(null, true), null);
});
