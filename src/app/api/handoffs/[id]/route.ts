// GET /api/handoffs/:id (DELETE below: Forget) → the hand-off Atelier's landing reads (the brief §4.2):
// the session it came from (name, folder name, dates; the full NAS path only
// with ATELIER_SHARE_PATH), counts by kind, the media in the order sent, how
// many have gone to the Trash since, the suggested tool, and the claim if any.
// Winnow's nouns only. 404 for an id that is not the caller's — a forwarded
// link is useless to anyone else.
import type { NextRequest } from "next/server";
import { badRequest, notFound, serverError } from "@/lib/api";
import { NextResponse } from "next/server";
import { forgetHandoff, getHandoff } from "@/lib/handoffs";
import { isHandoffId } from "@/lib/handoffRules";
import { whoAsks } from "@/lib/handoffRequest";

export const dynamic = "force-dynamic";

type Params = { params: Promise<{ id: string }> };

export async function GET(req: NextRequest, { params }: Params) {
  try {
    const who = whoAsks(req);
    if ("error" in who) return who.error;
    const { id } = await params;
    if (!isHandoffId(id)) return badRequest("bad id");
    const h = await getHandoff(who.me.id, id);
    if (!h) return notFound();
    // The frames can go to the Trash at any time: never cached.
    return NextResponse.json(h, { headers: { "Cache-Control": "no-store" } });
  } catch (err) {
    return serverError(err);
  }
}

// DELETE /api/handoffs/:id → 204. Forget: the owner's own hand-off goes (the
// band's "Forget" on one never opened). The Atelier document it became, if
// any, is Atelier's and stays; a later hand-off that continued it keeps its
// media and loses only the suggestion (ON DELETE SET NULL).
export async function DELETE(req: NextRequest, { params }: Params) {
  try {
    const who = whoAsks(req);
    if ("error" in who) return who.error;
    const { id } = await params;
    if (!isHandoffId(id)) return badRequest("bad id");
    if (!(await forgetHandoff(who.me.id, id))) return notFound();
    return new NextResponse(null, { status: 204 });
  } catch (err) {
    return serverError(err);
  }
}
