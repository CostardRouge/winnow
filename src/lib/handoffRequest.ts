// The request half shared by the api/handoffs routes: who is asking, the JSON
// body, and WHICH media a body names. A write requires
// `Content-Type: application/json` — it forces a CORS preflight only an
// allowlisted origin passes (lib/cors.ts), the same stand-in for a CSRF token
// as the document bucket (docs/memory/auth.md).
import type { NextRequest } from "next/server";
import { json } from "./api";
import { identityFromHeaders } from "./auth";
import { one } from "./db";
import { sessionFacets, sessionFilteredIds } from "./handoffs";
import { type HandoffScope, ID_SCOPES, type SessionScope, isSessionScope, parseAssetIds } from "./handoffRules";
import {
  EVERYTHING,
  type HandoffFilter,
  PICKS,
  type SessionFacets,
  defaultFilter,
  filterLabel,
  parseFilter,
} from "./handoffFilter";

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
//   { session_id: N, filter?: {...} } — a session through a filter
//     (lib/handoffFilter.ts), resolved here (a session's grid pages, so the
//     page cannot hold every id) and frozen by the caller. No filter: the
//     folder's default (its picks, else all of it). The older
//     `scope: "session" | "picks" | "favourites"` — what the agent bridge
//     sends — reads as the filter it always meant.
// `scope` may be omitted on a preview of ids.
export type NamedMedia = {
  ids: number[];
  scope: HandoffScope;
  sessionId: number | null;
  /** For a session: the filter used, its words, the folder's facets, and how many it kept back. */
  session: { filter: HandoffFilter; label: string; facets: SessionFacets; filtered: number } | null;
};

const SCOPE_FILTER: Record<SessionScope, HandoffFilter> = {
  session: EVERYTHING,
  picks: PICKS,
  favourites: { ...EVERYTHING, fav: true },
};

export async function namedMedia(
  body: Record<string, unknown>,
  opts: { scopeRequired: boolean },
): Promise<NamedMedia | { error: string }> {
  if (body.session_id != null) {
    const sid = body.session_id;
    if (typeof sid !== "number" || !Number.isSafeInteger(sid) || sid <= 0) return { error: "bad session_id" };
    let asked: HandoffFilter | null = null;
    if (body.filter != null) {
      asked = parseFilter(body.filter);
      if (!asked) return { error: "a filter names buckets, kinds (each non-empty), minStar 0–5 and fav" };
    } else if (body.scope != null) {
      if (!isSessionScope(body.scope)) return { error: "a session hand-off's scope is 'session', 'picks' or 'favourites'" };
      asked = SCOPE_FILTER[body.scope];
    }
    const exists = await one("SELECT 1 FROM sessions WHERE id = $1", [sid]);
    if (!exists) return { error: "no such session" };
    const facets = await sessionFacets(sid);
    const filter = asked ?? defaultFilter(facets);
    const ids = await sessionFilteredIds(sid, filter);
    return {
      ids,
      scope: "session",
      sessionId: sid,
      session: { filter, label: filterLabel(filter), facets, filtered: facets.total - ids.length },
    };
  }
  const ids = parseAssetIds(body.asset_ids);
  if (!ids || ids.length === 0) return { error: "asset_ids must be a non-empty list of ids" };
  if (body.scope == null && !opts.scopeRequired) return { ids, scope: "selection", sessionId: null, session: null };
  const scope = (ID_SCOPES as readonly unknown[]).includes(body.scope) ? (body.scope as HandoffScope) : null;
  if (!scope) return { error: "with asset_ids, scope is 'asset', 'selection' or 'day'" };
  return { ids, scope, sessionId: null, session: null };
}
