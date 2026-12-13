// A Sésame access token made for THIS instance, checked here.
//
// Atelier signs a person in to Sésame itself; with `SESAME_RESOURCE` set, the
// token Sésame hands it for this instance opens a Winnow session without a
// second sign-in (api/auth/sesame/exchange). Sésame signs a JWT for an API it
// declares (its RESOURCES) to an app ticked for that API, for a member of that
// app: RS256, `iss` Sésame, `aud` this instance, `sub` the person, `client_id`
// the app, `scope` containing `winnow`, one hour.
//
// The audience comes from the configuration and never from the request's Host:
// a token made for another API must not open this one because a header says so.
// Pure but for the keys, which the caller hands in (the tests hand their own).
import { errors, jwtVerify, type JWTVerifyGetKey } from "jose";

/** The API's name in Sésame's RESOURCES, hence the scope its tokens carry. */
export const SESAME_RESOURCE_SCOPE = "winnow";

export type SesameTokenCheck =
  | { ok: true; sub: string; app: string }
  | { ok: false; status: 401 | 403 | 503; reason: string };

/** The bearer of `Authorization`, whatever its shape; null when there is none. */
export function anyBearer(header: string | null): string | null {
  return /^Bearer\s+(\S+)$/i.exec(header ?? "")?.[1] ?? null;
}

// What jose throws when the TOKEN is at fault. Anything else is the keys not
// being had (Sésame down): the token may well be good, so never a 401.
const TOKEN_AT_FAULT = [
  errors.JWTExpired,
  errors.JWTClaimValidationFailed,
  errors.JWTInvalid,
  errors.JWSInvalid,
  errors.JWSSignatureVerificationFailed,
  errors.JWKSNoMatchingKey,
  errors.JOSEAlgNotAllowed,
  errors.JOSENotSupported,
];

export async function checkSesameToken(
  token: string,
  expected: { issuer: string; audience: string; keys: JWTVerifyGetKey },
): Promise<SesameTokenCheck> {
  let payload: Record<string, unknown>;
  try {
    ({ payload } = await jwtVerify(token, expected.keys, {
      issuer: expected.issuer,
      audience: expected.audience,
      algorithms: ["RS256"],
      requiredClaims: ["sub", "exp"],
    }));
  } catch (err) {
    if (err instanceof errors.JWTExpired) return { ok: false, status: 401, reason: "the Sésame token has expired" };
    if (TOKEN_AT_FAULT.some((kind) => err instanceof kind))
      return { ok: false, status: 401, reason: "the token is not a Sésame token for this Winnow" };
    return { ok: false, status: 503, reason: "Sésame cannot be reached to check the token" };
  }
  // RFC 9068: an access token names its app in `client_id`. An ID token does
  // not (it has `azp`), and must never open anything here.
  const { sub, client_id: app, scope } = payload;
  if (typeof sub !== "string" || !sub || typeof app !== "string" || !app)
    return { ok: false, status: 401, reason: "the token is not a Sésame token for this Winnow" };
  if (typeof scope !== "string" || !scope.split(" ").includes(SESAME_RESOURCE_SCOPE))
    return { ok: false, status: 403, reason: `the token lacks the scope "${SESAME_RESOURCE_SCOPE}"` };
  return { ok: true, sub, app };
}
