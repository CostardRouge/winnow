// GET /api/sessions/:id/download?format=&raw= → streams the whole session as a
// single ZIP, so a shoot can be pulled down without running an export. Reads the
// indexed originals (or converts them) directly, never an export's copies.
//
// format: `jpeg` | `light` (a JPEG per photo, clips as their MP4 proxy) |
// `original`; raw=1 adds the RAW side of each pair. Without a format: every
// non-deleted file, RAW + JPEG + Live Photo motion alike, with the clips'
// sidecars (Sony XML/THM, DJI .SRT). The plan is lib/downloadPlan.ts, the bytes
// lib/downloadItems.ts.
import { one } from "@/lib/db";
import { sanitize } from "@/lib/export";
import { badRequest, notFound, serverError } from "@/lib/api";
import { parseSetOptions, zipResponse } from "@/lib/downloadItems";

// Streamed from disk: never pre-rendered/cached at build time.
export const dynamic = "force-dynamic";

export async function GET(
  req: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  try {
    const { id } = await params;
    const sessionId = Number.parseInt(id, 10);
    if (!Number.isFinite(sessionId)) return badRequest("invalid id");
    const options = parseSetOptions(new URL(req.url).searchParams);
    if (typeof options === "string") return badRequest(options);

    const session = await one<{ id: number; name: string }>(
      "SELECT id, name FROM sessions WHERE id = $1",
      [sessionId],
    );
    if (!session) return notFound("Session not found");

    return (
      (await zipResponse({ sessionId }, options, `${sanitize(session.name)}.zip`)) ??
      notFound("No downloadable files in this session")
    );
  } catch (err) {
    return serverError(err);
  }
}
