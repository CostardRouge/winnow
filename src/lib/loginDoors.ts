// Which doors /login opens, the pure half (cf. app/login/page.tsx and
// LoginForm.tsx). Client-safe: no Node import.
//
// Two doors at most: the password (PASSWORD_LOGIN_ENABLED, on by default) and
// Sésame (SESAME_*). With both, /login is the house's pattern B — Sésame's
// button first, the password below it as « another way in ». With Sésame
// alone it is pattern A (Sésame's docs/sign-in-button.md): no page on the way
// in, a visit goes straight to Sésame; the page is drawn only where going
// straight there would be wrong — after a sign-out (Sésame still has its own
// session and would sign the person right back in) or when a round trip came
// back with a ?sesame= error (going again would loop) — and then it shows the
// button alone. The first-run setup form is never hidden: with no account
// there is nobody Sésame could sign in.

export type LoginDoors = { password: boolean; sesame: boolean };

/** The query flag the sign-out lands with: /login?signed_out=1. */
export const SIGNED_OUT_PARAM = "signed_out";

/** True when the password form is not offered at all (Sésame is the only door). */
export function sesameOnly(doors: LoginDoors): boolean {
  return doors.sesame && !doors.password;
}

/**
 * Whether /login sends this visit straight to Sésame instead of drawing a
 * page. `setupNeeded` is asked last by the caller (it costs a query), so it
 * may be omitted while the other answers already say no.
 */
export function straightToSesame(
  doors: LoginDoors,
  visit: { sesameError: string | null; signedOut: boolean; setupNeeded?: boolean },
): boolean {
  if (!sesameOnly(doors)) return false;
  if (visit.sesameError || visit.signedOut) return false;
  return visit.setupNeeded === false || visit.setupNeeded === undefined;
}
