// POST /api/handoffs/preview { asset_ids } | { session_id, scope } → what "Open
// in Atelier" would send, before anything is written: counts by kind, how many
// derivatives are not ready, how many asked ids are gone, the one session they
// come from, when Atelier last claimed a hand-off for this account, the
// documents already started from that session (`continuable`, the dialog's
// "Add to «…»"), and — for a session — how many each scope would send
// (`scopes`: All · Picks · ♥). lib/handoffs.ts. A POST only because a
// selection of thousands of ids does not fit a query string; it writes nothing.
import type { NextRequest } from "next/server";
import { badRequest, json, serverError } from "@/lib/api";
import { previewHandoff, sessionScopeCounts } from "@/lib/handoffs";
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
    const [preview, scopes] = await Promise.all([
      previewHandoff(who.me.id, media.ids.slice(0, MAX_HANDOFF_ASSETS)),
      media.sessionId != null ? sessionScopeCounts(media.sessionId) : Promise.resolve(null),
    ]);
    return json({ ...preview, asked: media.ids.length, max: MAX_HANDOFF_ASSETS, scopes });
  } catch (err) {
    return serverError(err);
  }
}
