// The request half shared by the api/handoffs routes: who is asking, the JSON
// body, and WHICH media a body names. A write requires
// `Content-Type: application/json` — it forces a CORS preflight only an
// allowlisted origin passes (lib/cors.ts), the same stand-in for a CSRF token
// as the document bucket (docs/memory/auth.md).
import type { NextRequest } from "next/server";
import { json } from "./api";
import { identityFromHeaders } from "./auth";
import { one } from "./db";
import { sessionAssetIds } from "./handoffs";
import { type HandoffScope, ID_SCOPES, isSessionScope, parseAssetIds } from "./handoffRules";

export function whoAsks(req: NextRequest) {
  const me = identityFromHeaders(req.headers);
  return me ? { me } : { error: json({ error: "authentication required" }, 401) };
}

export async function jsonBody(req: NextRequest): Promise<{ body: Record<string, unknown> } | { error: Response }> {
  const type = req.headers.get("content-type") ?? "";
  if (!/^application\/json\b/i.test(type)) {
    return { error: json({ error: "Content-Type must be application/json" }, 415) };
  }
  try {
    const body = await req.json();
    if (!body || typeof body !== "object" || Array.isArray(body)) {
      return { error: json({ error: "expected a JSON object" }, 400) };
    }
    return { body: body as Record<string, unknown> };
  } catch {
    return { error: json({ error: "invalid JSON" }, 400) };
  }
}

// The media a body names, in one of two forms:
//   { asset_ids: [...], scope: "asset" | "selection" | "day" } — the ids the page holds;
//   { session_id: N, scope: "session" | "picks" | "favourites" } — a whole
//     session, resolved here (a session's grid pages, so the page cannot hold
//     every id) and frozen by the caller.
// `scope` may be omitted on a preview of ids.
export type NamedMedia = { ids: number[]; scope: HandoffScope; sessionId: number | null };

export async function namedMedia(
  body: Record<string, unknown>,
  opts: { scopeRequired: boolean },
): Promise<NamedMedia | { error: string }> {
  if (body.session_id != null) {
    const sid = body.session_id;
    if (typeof sid !== "number" || !Number.isSafeInteger(sid) || sid <= 0) return { error: "bad session_id" };
    if (!isSessionScope(body.scope)) return { error: "a session hand-off's scope is 'session', 'picks' or 'favourites'" };
    const exists = await one("SELECT 1 FROM sessions WHERE id = $1", [sid]);
    if (!exists) return { error: "no such session" };
    return { ids: await sessionAssetIds(sid, body.scope), scope: body.scope, sessionId: sid };
  }
  const ids = parseAssetIds(body.asset_ids);
  if (!ids || ids.length === 0) return { error: "asset_ids must be a non-empty list of ids" };
  if (body.scope == null && !opts.scopeRequired) return { ids, scope: "selection", sessionId: null };
  const scope = (ID_SCOPES as readonly unknown[]).includes(body.scope) ? (body.scope as HandoffScope) : null;
  if (!scope) return { error: "with asset_ids, scope is 'asset', 'selection' or 'day'" };
  return { ids, scope, sessionId: null };
}
