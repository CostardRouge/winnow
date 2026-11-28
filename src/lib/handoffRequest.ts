// The request half shared by the api/handoffs routes: who is asking, and the
// JSON body. A write requires `Content-Type: application/json` — it forces a
// CORS preflight only an allowlisted origin passes (lib/cors.ts), the same
// stand-in for a CSRF token as the document bucket (docs/memory/auth.md).
import type { NextRequest } from "next/server";
import { json } from "./api";
import { identityFromHeaders } from "./auth";

export function whoAsks(req: NextRequest) {
  const me = identityFromHeaders(req.headers);
  return me ? { me } : { error: json({ error: "authentication required" }, 401) };
}

export async function jsonBody(req: NextRequest): Promise<{ body: Record<string, unknown> } | { error: Response }> {
  const type = req.headers.get("content-type") ?? "";
  if (!/^application\/json\b/i.test(type)) {
    return { error: json({ error: "Content-Type must be application/json" }, 415) };
  }
  try {
    const body = await req.json();
    if (!body || typeof body !== "object" || Array.isArray(body)) {
      return { error: json({ error: "expected a JSON object" }, 400) };
    }
    return { body: body as Record<string, unknown> };
  } catch {
    return { error: json({ error: "invalid JSON" }, 400) };
  }
}
