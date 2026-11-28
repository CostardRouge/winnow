// "Open in Atelier" — the hand-off rows (migration 0063,
// docs/ATELIER-HANDOFF.md). The pure rules are in lib/handoffRules.ts; this
// module holds every query, so the routes under api/handoffs only map outcomes
// to status codes, like every other lib/ + api/ pair.
//
// The rules, in the order forgetting them bites:
//   1. Every query carries `user_id = $me`. Another account's hand-off does
//      not exist as far as the answer goes: 404, never 403 (as app_documents).
//   2. The media are frozen at creation, in the order given, and only media
//      that exist and are not in the Trash are kept; the rest are COUNTED and
//      said (`skipped`), never dropped quietly.
//   3. The claim is opaque: stored as Atelier gave it once it passes
//      parseTarget, never read for meaning. Winnow knows the pointer, not the
//      edit; "edited" is the finals that came back (original_asset_id).
import { randomUUID } from "node:crypto";
import { config } from "./config";
import { many, one, tx } from "./db";
import {
  HANDOFF_APP,
  type HandoffScope,
  type HandoffTarget,
  type HandoffTool,
  UNCLAIMED_TTL_DAYS,
  folderName,
} from "./handoffRules";

type LiveAsset = { id: number; session_id: number; media_type: "photo" | "video"; ready: boolean };

// The asked ids that are still in the library, in the order asked.
async function liveAssets(ids: number[]): Promise<LiveAsset[]> {
  if (ids.length === 0) return [];
  const rows = await many<LiveAsset & { id: string | number; session_id: string | number }>(
    `SELECT id, session_id, media_type, (derivative_status = 'ready') AS ready
       FROM assets
      WHERE id = ANY($1::bigint[]) AND deleted_at IS NULL`,
    [ids],
  );
  const byId = new Map(rows.map((r) => [Number(r.id), { ...r, id: Number(r.id), session_id: Number(r.session_id) }]));
  return ids.flatMap((id) => {
    const r = byId.get(id);
    return r ? [r] : [];
  });
}

// The one session the media all come from, or null when they span several.
function soleSession(rows: LiveAsset[]): number | null {
  const ids = new Set(rows.map((r) => r.session_id));
  return ids.size === 1 ? [...ids][0] : null;
}

export type HandoffPreview = {
  count: number;
  photos: number;
  videos: number;
  /** Media whose derivatives are not ready yet: Atelier shows them later. */
  not_ready: number;
  /** Asked ids that are gone or in the Trash, and will not travel. */
  skipped: number;
  session: { id: number; name: string } | null;
  /** The last time Atelier claimed one of this account's hand-offs. */
  last_claimed_at: string | null;
};

// What the dialog prints before anything is written.
export async function previewHandoff(userId: number, ids: number[]): Promise<HandoffPreview> {
  const rows = await liveAssets(ids);
  const sessionId = soleSession(rows);
  const [session, last] = await Promise.all([
    sessionId == null
      ? Promise.resolve(null)
      : one<{ id: string | number; name: string }>("SELECT id, name FROM sessions WHERE id = $1", [sessionId]),
    one<{ at: string | null }>(
      "SELECT max(claimed_at) AS at FROM app_handoffs WHERE user_id = $1 AND app = $2",
      [userId, HANDOFF_APP],
    ),
  ]);
  return {
    count: rows.length,
    photos: rows.filter((r) => r.media_type === "photo").length,
    videos: rows.filter((r) => r.media_type === "video").length,
    not_ready: rows.filter((r) => !r.ready).length,
    skipped: ids.length - rows.length,
    session: session ? { id: Number(session.id), name: session.name } : null,
    last_claimed_at: last?.at ?? null,
  };
}

export type CreatedHandoff =
  | { status: "ok"; id: string; count: number; skipped: number }
  | { status: "empty"; skipped: number };

export async function createHandoff(
  userId: number,
  input: { assetIds: number[]; scope: HandoffScope; toolHint: HandoffTool | null },
): Promise<CreatedHandoff> {
  const rows = await liveAssets(input.assetIds);
  const skipped = input.assetIds.length - rows.length;
  if (rows.length === 0) return { status: "empty", skipped };
  const id = randomUUID();
  await tx(async (c) => {
    // The retention rule, applied by the owner's next gesture: no janitor.
    await c.query(
      `DELETE FROM app_handoffs
        WHERE user_id = $1 AND claimed_at IS NULL
          AND created_at < now() - make_interval(days => $2)`,
      [userId, UNCLAIMED_TTL_DAYS],
    );
    await c.query(
      `INSERT INTO app_handoffs (id, app, user_id, session_id, scope, tool_hint)
       VALUES ($1, $2, $3, $4, $5, $6)`,
      [id, HANDOFF_APP, userId, soleSession(rows), input.scope, input.toolHint],
    );
    await c.query(
      `INSERT INTO app_handoff_assets (handoff_id, asset_id, position)
       SELECT $1, a, p::int - 1 FROM unnest($2::bigint[]) WITH ORDINALITY AS t(a, p)`,
      [id, rows.map((r) => r.id)],
    );
  });
  return { status: "ok", id, count: rows.length, skipped };
}

export type HandoffAsset = {
  id: number;
  media_type: "photo" | "video";
  filename: string;
  captured_at: string | null;
  /** Thumbnail and proxy ready (`/api/assets/:id/thumb|proxy`). */
  ready: boolean;
};

export type HandoffView = {
  id: string;
  app: string;
  scope: HandoffScope;
  tool_hint: HandoffTool | null;
  created_at: string;
  claimed_at: string | null;
  target: HandoffTarget | null;
  session: {
    id: number;
    name: string;
    /** The folder's name — what a person recognises. */
    folder: string;
    captured_from: string | null;
    captured_to: string | null;
    /** The full path on the NAS — only when ATELIER_SHARE_PATH is on. */
    path?: string;
  } | null;
  counts: { photo: number; video: number };
  /** In the order they were sent. A frame trashed since is left out and
   * counted in `gone`. */
  assets: HandoffAsset[];
  gone: number;
};

export async function getHandoff(userId: number, id: string): Promise<HandoffView | null> {
  const h = await one<{
    id: string;
    app: string;
    scope: HandoffScope;
    tool_hint: HandoffTool | null;
    created_at: string;
    claimed_at: string | null;
    target: HandoffTarget | null;
    session_id: string | number | null;
  }>(
    `SELECT id, app, scope, tool_hint, created_at, claimed_at, target, session_id
       FROM app_handoffs WHERE id = $1 AND user_id = $2`,
    [id, userId],
  );
  if (!h) return null;
  const [rows, total, session] = await Promise.all([
    many<HandoffAsset & { id: string | number }>(
      `SELECT a.id, a.media_type, a.filename, a.captured_at, (a.derivative_status = 'ready') AS ready
         FROM app_handoff_assets ha JOIN assets a ON a.id = ha.asset_id
        WHERE ha.handoff_id = $1 AND a.deleted_at IS NULL
        ORDER BY ha.position`,
      [id],
    ),
    one<{ n: number }>("SELECT count(*)::int AS n FROM app_handoff_assets WHERE handoff_id = $1", [id]),
    h.session_id == null
      ? Promise.resolve(null)
      : one<{ id: string | number; name: string; source_path: string; captured_at_min: string | null; captured_at_max: string | null }>(
          "SELECT id, name, source_path, captured_at_min, captured_at_max FROM sessions WHERE id = $1",
          [h.session_id],
        ),
  ]);
  const assets = rows.map((r) => ({ ...r, id: Number(r.id) }));
  return {
    id: h.id,
    app: h.app,
    scope: h.scope,
    tool_hint: h.tool_hint,
    created_at: h.created_at,
    claimed_at: h.claimed_at,
    target: h.target,
    session: session
      ? {
          id: Number(session.id),
          name: session.name,
          folder: folderName(session.source_path),
          captured_from: session.captured_at_min,
          captured_to: session.captured_at_max,
          ...(config.atelier.sharePath ? { path: session.source_path } : {}),
        }
      : null,
    counts: {
      photo: assets.filter((a) => a.media_type === "photo").length,
      video: assets.filter((a) => a.media_type === "video").length,
    },
    assets,
    gone: (total?.n ?? 0) - assets.length,
  };
}

// Atelier says which document the hand-off became. Repeated on later saves
// (a renamed roll): last write wins, `claimed_at` moves with it.
export async function claimHandoff(
  userId: number,
  id: string,
  target: HandoffTarget,
): Promise<{ claimed_at: string } | null> {
  return one<{ claimed_at: string }>(
    `UPDATE app_handoffs SET target = $3::jsonb, claimed_at = now()
      WHERE id = $1 AND user_id = $2
      RETURNING claimed_at`,
    [id, userId, JSON.stringify(target)],
  );
}
