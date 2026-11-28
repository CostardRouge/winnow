// POST /api/handoffs/preview { asset_ids } → what "Open in Atelier" would send,
// before anything is written: counts by kind, how many derivatives are not
// ready, how many asked ids are gone, the one session they come from, and when
// Atelier last claimed a hand-off for this account (lib/handoffs.ts). A POST
// only because a selection of thousands of ids does not fit a query string;
// it writes nothing.
import type { NextRequest } from "next/server";
import { badRequest, json, serverError } from "@/lib/api";
import { previewHandoff } from "@/lib/handoffs";
import { MAX_HANDOFF_ASSETS, parseAssetIds } from "@/lib/handoffRules";
import { jsonBody, whoAsks } from "@/lib/handoffRequest";

export const dynamic = "force-dynamic";

export async function POST(req: NextRequest) {
  try {
    const who = whoAsks(req);
    if ("error" in who) return who.error;
    const parsed = await jsonBody(req);
    if ("error" in parsed) return parsed.error;
    const ids = parseAssetIds(parsed.body.asset_ids);
    if (!ids || ids.length === 0) return badRequest("asset_ids must be a non-empty list of ids");
    const preview = await previewHandoff(who.me.id, ids.slice(0, MAX_HANDOFF_ASSETS));
    return json({ ...preview, asked: ids.length, max: MAX_HANDOFF_ASSETS });
  } catch (err) {
    return serverError(err);
  }
}
