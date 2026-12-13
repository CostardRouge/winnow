// lib/config.ts: the boot checks that keep an instance from starting in a
// state nobody can use. Pure: the schema is parsed against a made-up env.
import { test } from "node:test";
import assert from "node:assert/strict";
import { EnvSchema } from "./config";

const SESAME = {
  SESAME_ISSUER: "https://auth.example.test",
  SESAME_CLIENT_ID: "winnow",
  SESAME_CLIENT_SECRET: "s3cret",
};

function problemsWith(env: Record<string, string>): string[] {
  const parsed = EnvSchema.safeParse(env);
  return parsed.success ? [] : parsed.error.issues.map((i) => i.path.join("."));
}

test("the password door is on by default", () => {
  const parsed = EnvSchema.safeParse({});
  assert.equal(parsed.success, true);
  assert.equal(parsed.success && parsed.data.PASSWORD_LOGIN_ENABLED, true);
});

test("turning the password off without Sésame refuses to boot: there would be no door", () => {
  assert.deepEqual(problemsWith({ PASSWORD_LOGIN_ENABLED: "false" }), ["PASSWORD_LOGIN_ENABLED"]);
});

test("turning the password off with Sésame boots", () => {
  const parsed = EnvSchema.safeParse({ ...SESAME, PASSWORD_LOGIN_ENABLED: "false" });
  assert.equal(parsed.success, true);
  assert.equal(parsed.success && parsed.data.PASSWORD_LOGIN_ENABLED, false);
});

test("a typo in the flag is refused, never read as false", () => {
  assert.ok(problemsWith({ ...SESAME, PASSWORD_LOGIN_ENABLED: "flase" }).includes("PASSWORD_LOGIN_ENABLED"));
});

test("SESAME_RESOURCE is this instance's bare origin, and needs Sésame", () => {
  assert.deepEqual(problemsWith({ ...SESAME, SESAME_RESOURCE: "https://winnow.example.test" }), []);
  for (const bad of ["https://winnow.example.test/", "https://winnow.example.test/api", "winnow.example.test", "http://winnow.example.test"])
    assert.deepEqual(problemsWith({ ...SESAME, SESAME_RESOURCE: bad }), ["SESAME_RESOURCE"], bad);
  assert.deepEqual(problemsWith({ SESAME_RESOURCE: "https://winnow.example.test" }), ["SESAME_RESOURCE"]);
});
