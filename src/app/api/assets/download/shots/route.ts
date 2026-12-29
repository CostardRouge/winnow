// GET /api/assets/download/shots?ids=1,2,3 → what a selection holds, pair by
// pair, for the Download dialog: it plans every format from this one answer
// (lib/downloadPlan.ts), so switching format asks the server nothing.
import { badRequest, json, serverError } from "@/lib/api";
import { loadShots, parseIds } from "@/lib/downloadItems";

// DB-backed route: never pre-rendered/cached at build time.
export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  try {
    const ids = parseIds(new URL(req.url).searchParams);
    if (typeof ids === "string") return badRequest(ids);
    return json({ shots: (await loadShots({ ids })).shots });
  } catch (err) {
    return serverError(err);
  }
}
