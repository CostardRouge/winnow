// GET /api/sessions/:id/files → what a session holds: `shots`, pair by pair, is
// what the Download dialog plans every format from (lib/downloadPlan.ts);
// `files` + `sidecars`, the flat list of every non-deleted original, is the
// older answer, kept for a client that pulls them one by one through
// /api/assets/:id/download. The whole-session ZIP has its own streaming route.
import { NextRequest } from "next/server";
import { json, badRequest, serverError } from "@/lib/api";
import { loadShots } from "@/lib/downloadItems";

// DB-backed route: never pre-rendered/cached at build time.
export const dynamic = "force-dynamic";

export async function GET(
  _req: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  try {
    const { id } = await params;
    const sessionId = Number.parseInt(id, 10);
    if (!Number.isFinite(sessionId)) return badRequest("invalid id");

    const { shots, assets, sidecars } = await loadShots({ sessionId });
    const names = (m: Map<number, { id: number; filename: string }>) =>
      [...m.values()].map(({ id, filename }) => ({ id, filename }));

    return json({ files: names(assets), sidecars: names(sidecars), shots });
  } catch (err) {
    return serverError(err);
  }
}
