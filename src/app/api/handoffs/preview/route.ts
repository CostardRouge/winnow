// POST /api/handoffs/preview { asset_ids } | { session_id, filter? } → what
// "Open in Atelier" would send, before anything is written: counts by kind, how
// many derivatives are not ready, how many asked ids are gone, the one session
// they come from, when Atelier last claimed a hand-off for this account, the
// documents already started from that session (`continuable`, the dialog's
// "Add to «…»", each with how many of these it lacks), and — for a session —
// the filter used (the folder's default when none was sent), the folder's
// facet counts (`facets`, the dialog's chips) and how many the filter keeps
// back (`filtered`). lib/handoffs.ts, lib/handoffFilter.ts. A POST only
// because a selection of thousands of ids does not fit a query string; it
// writes nothing.
import type { NextRequest } from "next/server";
import { badRequest, json, serverError } from "@/lib/api";
import { previewHandoff } from "@/lib/handoffs";
import { MAX_HANDOFF_ASSETS } from "@/lib/handoffRules";
import { jsonBody, namedMedia, whoAsks } from "@/lib/handoffRequest";

export const dynamic = "force-dynamic";

export async function POST(req: NextRequest) {
  try {
    const who = whoAsks(req);
    if ("error" in who) return who.error;
    const parsed = await jsonBody(req);
    if ("error" in parsed) return parsed.error;
    const media = await namedMedia(parsed.body, { scopeRequired: false });
    if ("error" in media) return badRequest(media.error);
    const preview = await previewHandoff(who.me.id, media.ids.slice(0, MAX_HANDOFF_ASSETS));
    const session = media.session;
    return json({
      ...preview,
      asked: media.ids.length,
      max: MAX_HANDOFF_ASSETS,
      filter: session?.filter ?? null,
      facets: session?.facets ?? null,
      filtered: session?.filtered ?? 0,
    });
  } catch (err) {
    return serverError(err);
  }
}
