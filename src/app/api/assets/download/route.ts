// GET /api/assets/download?ids=1,2,3&format=&raw= → streams the selection as a
// single ZIP (photos and videos alike), so a grid selection can be pulled down
// without running an export first. The whole-session ZIP
// (api/sessions/:id/download) is the same thing over a folder.
//
// format: `jpeg` | `light` (a JPEG per photo, clips as their MP4 proxy) |
// `original`; raw=1 adds the RAW side of each pair. Without a format: exactly
// the files named, as they are, each clip's sidecars riding along. The plan is
// lib/downloadPlan.ts, the bytes lib/downloadItems.ts.
import { badRequest, notFound, serverError } from "@/lib/api";
import { parseIds, parseSetOptions, zipResponse } from "@/lib/downloadItems";

// Streamed from disk: never pre-rendered/cached at build time.
export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  try {
    const sp = new URL(req.url).searchParams;
    const ids = parseIds(sp);
    if (typeof ids === "string") return badRequest(ids);
    const options = parseSetOptions(sp);
    if (typeof options === "string") return badRequest(options);
    // No format = the files named and nothing else: the pair's other side is
    // the business of ?raw=1.
    if (!sp.has("format")) options.raw = false;
    return (
      (await zipResponse({ ids }, options, "winnow-selection.zip")) ??
      notFound("No downloadable files in this selection")
    );
  } catch (err) {
    return serverError(err);
  }
}
