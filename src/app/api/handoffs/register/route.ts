// POST /api/handoffs/register { asset_ids, target: { kind, id, title, route }, tool_hint? }
//      → 200 { id, count, added, skipped }
//
// The other direction of "Open in Atelier" (docs/ATELIER-HANDOFF.md §13, the
// brief's H2): Atelier REGISTERS a document it started from its own picker —
// "this roll of mine holds these Winnow media" — so the session's "In Atelier"
// band and the viewer know it, though Winnow never sent anything. One row per
// (account, document): call it again as pictures are added; the media join,
// never leave, and the pointer is refreshed. The target is shaped exactly like
// a claim's (lib/handoffRules.ts `parseTarget`) and stays opaque.
//
// Any signed-in role, cookie or token (SELF_SERVICE_PREFIXES): it records what
// the caller did, in a row of their own. 413 past MAX_HANDOFF_ASSETS a call;
// 422 when none of the media is still in the library.
import type { NextRequest } from "next/server";
import { badRequest, json, serverError } from "@/lib/api";
import { registerDocument } from "@/lib/handoffs";
import { MAX_HANDOFF_ASSETS, isHandoffTool, parseAssetIds, parseTarget } from "@/lib/handoffRules";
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
        { error: `Register at most ${MAX_HANDOFF_ASSETS.toLocaleString("en-GB")} media a call; send the rest in another.` },
        413,
      );
    }
    const target = parseTarget(body.target);
    if (!target) {
      return badRequest(
        "target is { kind, id, title, route }: kind a lowercase slug, route a hash path starting with one '/', title ≤ 200 characters",
      );
    }
    const toolHint = body.tool_hint == null ? null : body.tool_hint;
    if (toolHint !== null && !isHandoffTool(toolHint)) return badRequest("unknown tool_hint");
    const r = await registerDocument(who.me.id, { assetIds: ids, target, toolHint });
    if (r.status === "empty") {
      return json({ error: "None of these media is still in the library.", skipped: r.skipped }, 422);
    }
    return json({ id: r.id, count: r.count, added: r.added, skipped: r.skipped });
  } catch (err) {
    return serverError(err);
  }
}
