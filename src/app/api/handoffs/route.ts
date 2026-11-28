// POST /api/handoffs { asset_ids, scope, tool_hint? } → 201 { id, count, skipped }
//
// "Open in Atelier": freezes the media into a hand-off row (migration 0063,
// docs/ATELIER-HANDOFF.md) and answers its id. The dialog builds the link
// itself (lib/handoffRules.ts `handoffUrl`, with the host the browser sees)
// and opens the tab it reserved in the click. Any signed-in role: a hand-off
// is a read plus a row of one's own (lib/authz.ts, SELF_SERVICE_PREFIXES).
//
// 413 past MAX_HANDOFF_ASSETS, said in words; 422 when none of the media is
// still in the library. The rules and the SQL live in lib/handoffs.ts.
import type { NextRequest } from "next/server";
import { badRequest, json, serverError } from "@/lib/api";
import { createHandoff } from "@/lib/handoffs";
import { MAX_HANDOFF_ASSETS, isHandoffScope, isHandoffTool, parseAssetIds } from "@/lib/handoffRules";
import { jsonBody, whoAsks } from "@/lib/handoffRequest";

export const dynamic = "force-dynamic";

export async function POST(req: NextRequest) {
  try {
    const who = whoAsks(req);
    if ("error" in who) return who.error;
    const parsed = await jsonBody(req);
    if ("error" in parsed) return parsed.error;
    const { body } = parsed;

    const ids = parseAssetIds(body.asset_ids);
    if (!ids || ids.length === 0) return badRequest("asset_ids must be a non-empty list of ids");
    if (ids.length > MAX_HANDOFF_ASSETS) {
      return json(
        {
          error: `A hand-off takes at most ${MAX_HANDOFF_ASSETS.toLocaleString("en-GB")} media; this one names ${ids.length.toLocaleString("en-GB")}. Narrow the selection.`,
        },
        413,
      );
    }
    if (!isHandoffScope(body.scope)) return badRequest("scope must be 'asset' or 'selection'");
    const toolHint = body.tool_hint == null ? null : body.tool_hint;
    if (toolHint !== null && !isHandoffTool(toolHint)) return badRequest("unknown tool_hint");

    const r = await createHandoff(who.me.id, { assetIds: ids, scope: body.scope, toolHint });
    if (r.status === "empty") {
      return json({ error: "None of these media is still in the library.", skipped: r.skipped }, 422);
    }
    return json({ id: r.id, count: r.count, skipped: r.skipped }, 201);
  } catch (err) {
    return serverError(err);
  }
}
