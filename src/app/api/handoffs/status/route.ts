// GET /api/handoffs/status → whether "Open in Atelier" is offered here, and
// the facts its dialog checks that do not depend on the media (the brief §4.3):
//
//   { enabled, atelier_url, atelier_origin, cors_allowed, role, can_send_back }
//
// `enabled` is ATELIER_URL being set; every host hides the verb otherwise.
// `cors_allowed` says whether Atelier's ORIGIN is in CORS_ALLOWED_ORIGINS —
// without it, every call Atelier makes back fails, so the dialog blocks with
// the variable's name. `can_send_back`: a finished edit comes back through the
// upload route, which wants an editor. What Winnow cannot know — whether THIS
// browser's Atelier is connected — is not here: Atelier checks it on arrival.
import type { NextRequest } from "next/server";
import { json, serverError } from "@/lib/api";
import { config } from "@/lib/config";
import { originOf } from "@/lib/handoffRules";
import { whoAsks } from "@/lib/handoffRequest";
import { normalizeOrigin } from "@/lib/cors";

export const dynamic = "force-dynamic";

export async function GET(req: NextRequest) {
  try {
    const who = whoAsks(req);
    if ("error" in who) return who.error;
    const url = config.atelier.url;
    const origin = url ? originOf(url) : null;
    return json({
      enabled: url !== "",
      atelier_url: url || null,
      atelier_origin: origin,
      cors_allowed:
        origin != null && config.cors.allowedOrigins.some((o) => normalizeOrigin(o) === normalizeOrigin(origin)),
      role: who.me.role,
      can_send_back: who.me.role === "editor" || who.me.role === "admin",
    });
  } catch (err) {
    return serverError(err);
  }
}
