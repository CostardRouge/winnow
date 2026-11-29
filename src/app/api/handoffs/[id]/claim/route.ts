// POST /api/handoffs/:id/claim { kind, id, title, route } → { claimed_at }
//
// Atelier says which of its documents the hand-off became, so the session can
// list it under "In Atelier" and link back (the brief §4.4). The pointer is
// opaque: checked for shape (lib/handoffRules.ts `parseTarget` — a hash path
// of Atelier's own, a bounded title) and stored, never interpreted. Sent again
// on later saves when the title changes: last write wins. 404 for an id that
// is not the caller's.
import type { NextRequest } from "next/server";
import { badRequest, json, notFound, serverError } from "@/lib/api";
import { claimHandoff } from "@/lib/handoffs";
import { isHandoffId, parseTarget } from "@/lib/handoffRules";
import { jsonBody, whoAsks } from "@/lib/handoffRequest";

export const dynamic = "force-dynamic";

type Params = { params: Promise<{ id: string }> };

export async function POST(req: NextRequest, { params }: Params) {
  try {
    const who = whoAsks(req);
    if ("error" in who) return who.error;
    const { id } = await params;
    if (!isHandoffId(id)) return badRequest("bad id");
    const parsed = await jsonBody(req);
    if ("error" in parsed) return parsed.error;
    const target = parseTarget(parsed.body);
    if (!target) {
      return badRequest(
        "a claim is { kind, id, title, route }: kind a lowercase slug, route a hash path starting with one '/', title ≤ 200 characters",
      );
    }
    const r = await claimHandoff(who.me.id, id, target);
    if (!r) return notFound();
    return json(r);
  } catch (err) {
    return serverError(err);
  }
}
