// POST /api/handoffs { asset_ids, scope, tool_hint?, continues?, leave_out_of? }
//                  | { session_id, filter? | scope, tool_hint?, continues?, leave_out_of? }
//      → 201 { id, count, skipped, already }
//      → 409 { error, already } when everything asked is already in the
//        document `leave_out_of` names (the dialog opens that document instead)
// GET  /api/handoffs?session_id=N → what this session remembers ("In Atelier")
// GET  /api/handoffs?asset_id=N   → the same for one frame (the viewer's line)
//
// "Open in Atelier": POST freezes the media into a hand-off row (migration
// 0063, docs/ATELIER-HANDOFF.md) and answers its id — a session scope is
// resolved here, at the click. The dialog builds the link itself
// (lib/handoffRules.ts `handoffUrl`, with the host the browser sees) and opens
// the tab it reserved in the click. `continues` names an earlier, claimed
// hand-off of this account whose document this one adds to; `leave_out_of`
// names one whose DOCUMENT's media stay behind — the same one when the dialog
// sends "only what it does not have yet", another when a new document is
// started beside it (docs/ATELIER-HANDOFF.md §14). A session is read through
// its filter (lib/handoffFilter.ts), which the row keeps with what it left
// out (migration 0064) so Atelier can say it.
//
// Any signed-in role: a hand-off is a read plus a row of one's own
// (lib/authz.ts, SELF_SERVICE_PREFIXES). 413 past MAX_HANDOFF_ASSETS, said in
// words; 422 when none of the media is still in the library. The rules and the
// SQL live in lib/handoffs.ts.
import type { NextRequest } from "next/server";
import { badRequest, json, serverError } from "@/lib/api";
import { assetInAtelier, createHandoff, sessionInAtelier } from "@/lib/handoffs";
import { MAX_HANDOFF_ASSETS, isHandoffId, isHandoffTool } from "@/lib/handoffRules";
import { jsonBody, namedMedia, whoAsks } from "@/lib/handoffRequest";

export const dynamic = "force-dynamic";

export async function POST(req: NextRequest) {
  try {
    const who = whoAsks(req);
    if ("error" in who) return who.error;
    const parsed = await jsonBody(req);
    if ("error" in parsed) return parsed.error;
    const { body } = parsed;

    const media = await namedMedia(body, { scopeRequired: true });
    if ("error" in media) return badRequest(media.error);
    if (media.ids.length > MAX_HANDOFF_ASSETS) {
      return json(
        {
          error: `A hand-off takes at most ${MAX_HANDOFF_ASSETS.toLocaleString("en-GB")} media; this one names ${media.ids.length.toLocaleString("en-GB")}. Narrow the selection.`,
        },
        413,
      );
    }
    const toolHint = body.tool_hint == null ? null : body.tool_hint;
    if (toolHint !== null && !isHandoffTool(toolHint)) return badRequest("unknown tool_hint");
    const continues = body.continues == null ? null : body.continues;
    if (continues !== null && !isHandoffId(continues)) return badRequest("bad continues");
    const leaveOutOf = body.leave_out_of == null ? null : body.leave_out_of;
    if (leaveOutOf !== null && !isHandoffId(leaveOutOf)) return badRequest("bad leave_out_of");

    const r = await createHandoff(who.me.id, {
      assetIds: media.ids,
      scope: media.scope,
      toolHint,
      continues,
      leaveOutOf,
      filter: media.session
        ? { filter: media.session.filter, label: media.session.label, filtered: media.session.filtered }
        : null,
    });
    if (r.status === "bad_continues") {
      return badRequest("continues and leave_out_of must name one of your claimed hand-offs");
    }
    if (r.status === "empty") {
      return json({ error: "None of these media is still in the library.", skipped: r.skipped }, 422);
    }
    if (r.status === "nothing_new") {
      return json({ error: "That document already has every one of these media.", already: r.already }, 409);
    }
    return json({ id: r.id, count: r.count, skipped: r.skipped, already: r.already }, 201);
  } catch (err) {
    return serverError(err);
  }
}

function positiveInt(raw: string | null): number | null {
  if (raw == null || !/^\d+$/.test(raw)) return null;
  const n = Number(raw);
  return Number.isSafeInteger(n) && n > 0 ? n : null;
}

export async function GET(req: NextRequest) {
  try {
    const who = whoAsks(req);
    if ("error" in who) return who.error;
    const sp = req.nextUrl.searchParams;
    const sessionId = positiveInt(sp.get("session_id"));
    const assetId = positiveInt(sp.get("asset_id"));
    if (sessionId != null) return json(await sessionInAtelier(who.me.id, sessionId));
    if (assetId != null) return json(await assetInAtelier(who.me.id, assetId));
    return badRequest("give session_id or asset_id");
  } catch (err) {
    return serverError(err);
  }
}
