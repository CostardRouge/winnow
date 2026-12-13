// POST /api/auth/sesame/exchange, `Authorization: Bearer <Sésame access token>`
// → the session cookie. Public (cf. lib/authz.ts): the token IS the credential.
//
// For a client app that signed the person in to Sésame itself (Atelier): it
// asks Sésame for a token made for this instance and trades it here for the
// SAME session as Sign in with Sésame, so one sign-in opens both. It opens no
// account the button would not: linked by `sub`, enabled, else a 403 saying
// which. The role is left as it is — an access token carries none, and absence
// never changes one (lib/sesameRole.ts).
//
// No CSRF surface: the Authorization header forces a preflight, which only an
// origin of CORS_ALLOWED_ORIGINS passes (lib/cors.ts).
import { NextRequest } from "next/server";
import { SESSION_COOKIE, createSession, validateSession } from "@/lib/auth";
import { cookieSecure, json, serverError } from "@/lib/api";
import { config } from "@/lib/config";
import { q } from "@/lib/db";
import { sesameKeys, userBySesameSub } from "@/lib/sesame";
import { anyBearer, checkSesameToken } from "@/lib/sesameToken";

export const dynamic = "force-dynamic";

export async function POST(req: NextRequest) {
  try {
    const sesame = config.sesame;
    if (!sesame?.resource) return json({ error: "This instance takes no Sésame token" }, 404);
    const token = anyBearer(req.headers.get("authorization"));
    if (!token) return json({ error: "a Sésame access token is required" }, 401);

    const keys = await sesameKeys(sesame).catch(() => null);
    if (!keys) return json({ error: "Sésame cannot be reached to check the token" }, 503);
    const check = await checkSesameToken(token, { issuer: sesame.issuer, audience: sesame.resource, keys });
    if (!check.ok) return json({ error: check.reason }, check.status);

    const user = await userBySesameSub(check.sub);
    if (!user) return json({ error: "No account here is linked to this Sésame identity", reason: "unlinked" }, 403);
    if (user.disabled) return json({ error: "This account is disabled", reason: "disabled" }, 403);

    // Already signed in as them: keep that session rather than pile up rows.
    const held = req.cookies.get(SESSION_COOKIE)?.value;
    if (held && (await validateSession(held))?.id === user.id) return json({ ok: true });

    const { token: session, expiresAt } = await createSession(user.id, req.headers.get("user-agent"));
    await q("UPDATE users SET last_login_at = now() WHERE id = $1", [user.id]);
    const res = json({ ok: true });
    res.cookies.set(SESSION_COOKIE, session, {
      httpOnly: true,
      sameSite: "lax",
      secure: cookieSecure(req),
      path: "/",
      expires: expiresAt,
    });
    return res;
  } catch (err) {
    return serverError(err);
  }
}
