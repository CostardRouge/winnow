// What /login says when the round trip to Sésame ends badly (?sesame=…).
// Client-safe: no Node import, read by the login form and lib/sesameFlow.ts.
// expired, refused and failed are the house's three sentences, worded once in
// Sésame's reference (SIGN_IN_MESSAGES in its src/lib/signin-button.ts, {app}
// = Winnow): copied, never reworded. unlinked and disabled are Winnow's own.
export const SESAME_ERRORS = {
  expired: "The sign-in with Sésame took too long or started in another tab. Try again.",
  refused: "Sésame did not let you into Winnow. Ask the person who runs it for access.",
  failed: "Sésame could not be reached, or its answer could not be checked. Try again in a moment.",
  unlinked:
    "No Winnow account is linked to this Sésame identity yet. Sign in with your password once, then choose Link Sésame in your account menu.",
  disabled: "This Winnow account is disabled.",
} as const;
export type SesameError = keyof typeof SESAME_ERRORS;

// `unlinked` when the password door is off (PASSWORD_LOGIN_ENABLED=false):
// « sign in with your password once » would send the person to a form that is
// not there. An invitation or reset link (Users) still opens a session, and
// that session is where Link Sésame lives.
export const UNLINKED_WITHOUT_PASSWORD =
  "No Winnow account is linked to this Sésame identity yet. Ask the person who runs Winnow for a sign-in link, open it, then choose Link Sésame in your account menu.";

/** The sentence for `?sesame=<code>`, or null for a code /login does not know. */
export function sesameMessage(code: string | null, passwordLogin: boolean): string | null {
  if (!code || !Object.hasOwn(SESAME_ERRORS, code)) return null;
  if (code === "unlinked" && !passwordLogin) return UNLINKED_WITHOUT_PASSWORD;
  return SESAME_ERRORS[code as SesameError];
}
