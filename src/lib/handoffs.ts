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
import { type HandoffFilter, type SessionFacets, scopeFor } from "./handoffFilter";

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

// The rating's bucket, in SQL — `bucketOf` in lib/handoffFilter.ts, the same
// rule: a flag beats a star. Ratings and ♥ are mirrored across a RAW+JPEG
// pair (lib/pairing.ts), so a filter keeps both files of a pair together.
const BUCKET_SQL = `CASE WHEN r.verdict = 'pick' THEN 'pick'
                         WHEN r.verdict = 'reject' THEN 'reject'
                         WHEN r.verdict = 'skip' THEN 'skip'
                         WHEN COALESCE(r.star, 0) > 0 THEN 'star'
                         ELSE 'unrated' END`;

const SESSION_ROWS = `SELECT a.id, a.media_type, a.captured_at, COALESCE(r.star, 0) AS star,
                             (f.asset_id IS NOT NULL) AS fav, ${BUCKET_SQL} AS bucket
                        FROM assets a
                        LEFT JOIN ratings r ON r.asset_id = a.id
                        LEFT JOIN favourites f ON f.asset_id = a.id
                       WHERE a.session_id = $1 AND a.deleted_at IS NULL`;

// A session's media through a filter, in capture order — what the session's
// grid shows, every file of it (a RAW+JPEG pair sends both: Develop wants the
// RAW). Trashed media never travel.
export async function sessionFilteredIds(sessionId: number, filter: HandoffFilter): Promise<number[]> {
  const rows = await many<{ id: string | number }>(
    `SELECT s.id FROM (${SESSION_ROWS}) s
      WHERE s.bucket = ANY($2::text[]) AND s.star >= $3 AND (NOT $4 OR s.fav) AND s.media_type = ANY($5::text[])
      ORDER BY s.captured_at ASC NULLS LAST, s.id ASC`,
    [sessionId, filter.buckets, filter.minStar, filter.fav, filter.kinds],
  );
  return rows.map((r) => Number(r.id));
}

// What a session holds, facet by facet — the dialog's chips. Each count is
// the session's own, so ticking one chip never moves another's number.
export async function sessionFacets(sessionId: number): Promise<SessionFacets> {
  const r = await one<Record<string, number>>(
    `SELECT count(*)::int AS total,
            count(*) FILTER (WHERE bucket = 'pick')::int AS pick,
            count(*) FILTER (WHERE bucket = 'star')::int AS star,
            count(*) FILTER (WHERE bucket = 'unrated')::int AS unrated,
            count(*) FILTER (WHERE bucket = 'skip')::int AS skip,
            count(*) FILTER (WHERE bucket = 'reject')::int AS reject,
            count(*) FILTER (WHERE star >= 1)::int AS s1, count(*) FILTER (WHERE star >= 2)::int AS s2,
            count(*) FILTER (WHERE star >= 3)::int AS s3, count(*) FILTER (WHERE star >= 4)::int AS s4,
            count(*) FILTER (WHERE star >= 5)::int AS s5,
            count(*) FILTER (WHERE fav)::int AS fav,
            count(*) FILTER (WHERE media_type = 'photo')::int AS photo,
            count(*) FILTER (WHERE media_type = 'video')::int AS video
       FROM (${SESSION_ROWS}) s`,
    [sessionId],
  );
  const v = (k: string) => r?.[k] ?? 0;
  return {
    total: v("total"),
    buckets: { pick: v("pick"), star: v("star"), unrated: v("unrated"), skip: v("skip"), reject: v("reject") },
    starsAtLeast: [v("total"), v("s1"), v("s2"), v("s3"), v("s4"), v("s5")],
    fav: v("fav"),
    kinds: { photo: v("photo"), video: v("video") },
  };
}

// The media an Atelier DOCUMENT was already sent — every claimed hand-off and
// register of this account that names the same document as `handoffId`
// (kind + id), whatever session they came from. What Winnow was TOLD: a
// picture removed from the document in Atelier still counts (the
// maintainer's call, 2026-12-06). Null when `handoffId` is not one of this
// account's claimed hand-offs.
export async function documentHas(
  userId: number,
  handoffId: string,
): Promise<{ ids: Set<number>; title: string } | null> {
  const doc = await one<{ kind: string; doc: string; title: string }>(
    `SELECT target->>'kind' AS kind, target->>'id' AS doc, target->>'title' AS title
       FROM app_handoffs WHERE id = $1 AND user_id = $2 AND claimed_at IS NOT NULL AND target IS NOT NULL`,
    [handoffId, userId],
  );
  if (!doc) return null;
  const rows = await many<{ asset_id: string | number }>(
    `SELECT DISTINCT ha.asset_id
       FROM app_handoffs h JOIN app_handoff_assets ha ON ha.handoff_id = h.id
      WHERE h.user_id = $1 AND h.app = $2 AND h.claimed_at IS NOT NULL
        AND h.target->>'kind' = $3 AND h.target->>'id' = $4`,
    [userId, HANDOFF_APP, doc.kind, doc.doc],
  );
  return { ids: new Set(rows.map((r) => Number(r.asset_id))), title: doc.title };
}

/** Why some media did not travel — stored on the row (0064), said by Atelier. */
export type LeftOut = {
  /** Left out because the named document already has them. */
  already: number;
  /** That document's title. */
  of: string | null;
  /** Kept back by the session filter. */
  filtered: number;
  /** The filter in words ("Picks"); empty for none. */
  filter: string;
};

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
  /** Documents this account already started from this session, newest first:
   * the dialog's "Add to «…»" (one row per Atelier document). */
  continuable: Continuable[];
};

export type Continuable = {
  /** The latest claimed hand-off of that document — what `continues` names. */
  handoff_id: string;
  target: HandoffTarget;
  tool_hint: HandoffTool | null;
  claimed_at: string;
  /** Distinct media already sent to it. */
  frames: number;
  /** Of the media now asked, how many it does not have yet. */
  new: number;
};

// One row per Atelier document this account started from the session — a
// hand-off belongs to every session its media come from, so a document that
// spans two sessions is offered from both — with how many of `ids` it lacks.
// Documents Atelier REGISTERED (scope 'atelier') are offered too.
async function continuableFor(userId: number, sessionId: number, ids: number[]): Promise<Continuable[]> {
  const rows = await many<Continuable & { frames: number; new: number }>(
    `WITH mine AS (
       SELECT h.id, h.target, h.tool_hint, h.claimed_at,
              h.target->>'kind' AS tk, h.target->>'id' AS ti
         FROM app_handoffs h
        WHERE h.user_id = $1 AND h.app = $2 AND h.claimed_at IS NOT NULL
          AND EXISTS (SELECT 1 FROM app_handoff_assets hx JOIN assets ax ON ax.id = hx.asset_id
                        WHERE hx.handoff_id = h.id AND ax.session_id = $3)
     ), docs AS (
       SELECT DISTINCT ON (tk, ti) tk, ti, id AS handoff_id, target, tool_hint, claimed_at
         FROM mine ORDER BY tk, ti, claimed_at DESC
     ), sent AS (
       SELECT m.tk, m.ti, ha.asset_id
         FROM mine m JOIN app_handoff_assets ha ON ha.handoff_id = m.id
         JOIN assets a ON a.id = ha.asset_id AND a.session_id = $3
        GROUP BY m.tk, m.ti, ha.asset_id
     )
     SELECT d.handoff_id, d.target, d.tool_hint, d.claimed_at,
            (SELECT count(*)::int FROM sent s WHERE s.tk = d.tk AND s.ti = d.ti) AS frames,
            (SELECT count(*)::int FROM unnest($4::bigint[]) AS a(id)
              WHERE NOT EXISTS (SELECT 1 FROM sent s WHERE s.tk = d.tk AND s.ti = d.ti AND s.asset_id = a.id)) AS new
       FROM docs d
      ORDER BY d.claimed_at DESC`,
    [userId, HANDOFF_APP, sessionId, ids],
  );
  return rows;
}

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
  const continuable =
    sessionId == null ? [] : await continuableFor(userId, sessionId, rows.map((r) => r.id));
  return {
    continuable,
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
  | { status: "ok"; id: string; count: number; skipped: number; already: number }
  | { status: "empty"; skipped: number }
  /** Everything asked is already in the document named by `leaveOutOf`. */
  | { status: "nothing_new"; already: number }
  | { status: "bad_continues" };

export async function createHandoff(
  userId: number,
  input: {
    assetIds: number[];
    scope: HandoffScope;
    toolHint: HandoffTool | null;
    /** An earlier hand-off of this account, claimed, whose document this one continues. */
    continues?: string | null;
    /** A claimed hand-off whose DOCUMENT's media stay behind (`documentHas`):
     * "only what it does not have yet" when continuing it, "leave out the 46"
     * when starting a new one beside it. */
    leaveOutOf?: string | null;
    /** The session filter that chose the ids, and how many it kept back. */
    filter?: { filter: HandoffFilter; label: string; filtered: number } | null;
  },
): Promise<CreatedHandoff> {
  if (input.continues) {
    const prior = await one<{ id: string }>(
      "SELECT id FROM app_handoffs WHERE id = $1 AND user_id = $2 AND claimed_at IS NOT NULL",
      [input.continues, userId],
    );
    if (!prior) return { status: "bad_continues" };
  }
  let rows = await liveAssets(input.assetIds);
  const skipped = input.assetIds.length - rows.length;
  if (rows.length === 0) return { status: "empty", skipped };
  let already = 0;
  let of: string | null = null;
  if (input.leaveOutOf) {
    const has = await documentHas(userId, input.leaveOutOf);
    if (!has) return { status: "bad_continues" };
    const kept = rows.filter((r) => !has.ids.has(r.id));
    already = rows.length - kept.length;
    of = has.title;
    if (kept.length === 0) return { status: "nothing_new", already };
    rows = kept;
  }
  const filtered = input.filter?.filtered ?? 0;
  const leftOut: LeftOut | null =
    already > 0 || filtered > 0 ? { already, of, filtered, filter: input.filter?.label ?? "" } : null;
  // A session filter that is exactly Picks or ♥ keeps the scope Atelier titles by.
  const scope = input.filter && input.scope === "session" ? scopeFor(input.filter.filter) : input.scope;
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
      `INSERT INTO app_handoffs (id, app, user_id, session_id, scope, tool_hint, continues, filter, left_out)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8::jsonb, $9::jsonb)`,
      [
        id,
        HANDOFF_APP,
        userId,
        soleSession(rows),
        scope,
        input.toolHint,
        input.continues ?? null,
        input.filter ? JSON.stringify(input.filter.filter) : null,
        leftOut ? JSON.stringify(leftOut) : null,
      ],
    );
    await c.query(
      `INSERT INTO app_handoff_assets (handoff_id, asset_id, position)
       SELECT $1, a, p::int - 1 FROM unnest($2::bigint[]) WITH ORDINALITY AS t(a, p)`,
      [id, rows.map((r) => r.id)],
    );
  });
  return { status: "ok", id, count: rows.length, skipped, already };
}

export type HandoffAsset = {
  id: number;
  media_type: "photo" | "video";
  filename: string;
  captured_at: string | null;
  /** The capture's LOCAL day, `YYYY-MM-DD` (migration 0046's offset): what a
   * trip's day is — a morning in Queensland is the day before in UTC. */
  capture_date: string | null;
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
  /** The document this hand-off adds to ("Add to «…»"), for Atelier to
   * pre-select: the earlier hand-off and the pointer it was claimed with. */
  continues: { id: string; target: HandoffTarget | null } | null;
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
  /** What stayed in Winnow and why (0064); null when nothing did. */
  left_out: LeftOut | null;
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
    continues: string | null;
    continues_target: HandoffTarget | null;
    left_out: LeftOut | null;
  }>(
    `SELECT h.id, h.app, h.scope, h.tool_hint, h.created_at, h.claimed_at, h.target, h.session_id,
            h.continues, c.target AS continues_target, h.left_out
       FROM app_handoffs h LEFT JOIN app_handoffs c ON c.id = h.continues AND c.user_id = h.user_id
      WHERE h.id = $1 AND h.user_id = $2`,
    [id, userId],
  );
  if (!h) return null;
  const [rows, total, session] = await Promise.all([
    many<HandoffAsset & { id: string | number }>(
      `SELECT a.id, a.media_type, a.filename, a.captured_at,
              to_char(a.capture_date, 'YYYY-MM-DD') AS capture_date,
              (a.derivative_status = 'ready') AS ready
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
    continues: h.continues ? { id: h.continues, target: h.continues_target } : null,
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
    left_out: h.left_out ?? null,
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

// Forget: the owner removes a hand-off (an unclaimed one, typically). The
// Atelier document it became, if any, is Atelier's and stays.
export async function forgetHandoff(userId: number, id: string): Promise<boolean> {
  const r = await one<{ id: string }>("DELETE FROM app_handoffs WHERE id = $1 AND user_id = $2 RETURNING id", [
    id,
    userId,
  ]);
  return r != null;
}

// --- What a session and a frame remember (the brief §4.4) -------------------

export type InAtelierDoc = {
  /** The latest claimed hand-off of this document. */
  handoff_id: string;
  target: HandoffTarget;
  tool_hint: HandoffTool | null;
  first_sent_at: string;
  last_claimed_at: string;
  /** Started in Atelier and REGISTERED there, never sent from Winnow. */
  from_atelier: boolean;
  /** Distinct media of THIS session in it. */
  frames: number;
  /** Finals that came back for those media (assets.original_asset_id). */
  finals: number;
};

export type InAtelierPending = {
  handoff_id: string;
  tool_hint: HandoffTool | null;
  created_at: string;
  frames: number;
};

export type SessionInAtelier = {
  docs: InAtelierDoc[];
  /** Sent and not opened (yet) — dropped 30 days on. */
  pending: InAtelierPending[];
  /** Other accounts' documents, as a count per person, never a link: their
   * Atelier documents live in their own bucket (the brief's H1). */
  others: Array<{ name: string; docs: number }>;
  /** Finals back for this session's media — lineage, whoever sent them. */
  finals: number;
};

export async function sessionInAtelier(userId: number, sessionId: number): Promise<SessionInAtelier> {
  const [docs, pending, others, back] = await Promise.all([
    many<InAtelierDoc>(
      `WITH mine AS (
         SELECT h.id, h.target, h.tool_hint, h.created_at, h.claimed_at, h.scope,
                h.target->>'kind' AS tk, h.target->>'id' AS ti
           FROM app_handoffs h
          WHERE h.user_id = $1 AND h.app = $2 AND h.claimed_at IS NOT NULL
            AND EXISTS (SELECT 1 FROM app_handoff_assets hx JOIN assets ax ON ax.id = hx.asset_id
                        WHERE hx.handoff_id = h.id AND ax.session_id = $3)
       ), latest AS (
         SELECT DISTINCT ON (tk, ti) tk, ti, id AS handoff_id, target, tool_hint
           FROM mine ORDER BY tk, ti, claimed_at DESC
       ), sent AS (
         SELECT m.tk, m.ti, ha.asset_id
           FROM mine m JOIN app_handoff_assets ha ON ha.handoff_id = m.id
           JOIN assets a ON a.id = ha.asset_id AND a.session_id = $3
          GROUP BY m.tk, m.ti, ha.asset_id
       ), spans AS (
         SELECT tk, ti, min(created_at) AS first_sent_at, max(claimed_at) AS last_claimed_at,
                bool_and(scope = 'atelier') AS from_atelier
           FROM mine GROUP BY tk, ti
       )
       SELECT l.handoff_id, l.target, l.tool_hint, s.first_sent_at, s.last_claimed_at, s.from_atelier,
              (SELECT count(*)::int FROM sent x WHERE x.tk = l.tk AND x.ti = l.ti) AS frames,
              (SELECT count(*)::int FROM assets f
                WHERE f.deleted_at IS NULL
                  AND f.original_asset_id IN (SELECT x.asset_id FROM sent x WHERE x.tk = l.tk AND x.ti = l.ti)) AS finals
         FROM latest l JOIN spans s ON s.tk = l.tk AND s.ti = l.ti
        ORDER BY s.last_claimed_at DESC`,
      [userId, HANDOFF_APP, sessionId],
    ),
    many<InAtelierPending>(
      `SELECT h.id AS handoff_id, h.tool_hint, h.created_at, count(*)::int AS frames
         FROM app_handoffs h
         JOIN app_handoff_assets ha ON ha.handoff_id = h.id
         JOIN assets a ON a.id = ha.asset_id AND a.session_id = $3
        WHERE h.user_id = $1 AND h.app = $2 AND h.claimed_at IS NULL
          AND h.created_at >= now() - make_interval(days => $4)
        GROUP BY h.id ORDER BY h.created_at DESC`,
      [userId, HANDOFF_APP, sessionId, UNCLAIMED_TTL_DAYS],
    ),
    many<{ name: string; docs: number }>(
      `SELECT COALESCE(NULLIF(u.display_name, ''), u.username) AS name,
              count(DISTINCT (h.target->>'kind') || ':' || (h.target->>'id'))::int AS docs
         FROM app_handoffs h JOIN users u ON u.id = h.user_id
        WHERE h.app = $2 AND h.user_id <> $1 AND h.claimed_at IS NOT NULL
          AND EXISTS (SELECT 1 FROM app_handoff_assets hx JOIN assets ax ON ax.id = hx.asset_id
                        WHERE hx.handoff_id = h.id AND ax.session_id = $3)
        GROUP BY 1 ORDER BY 2 DESC, 1`,
      [userId, HANDOFF_APP, sessionId],
    ),
    // Counted once per final, whichever documents its source went to.
    one<{ n: number }>(
      `SELECT count(*)::int AS n FROM assets f JOIN assets src ON src.id = f.original_asset_id
        WHERE src.session_id = $1 AND f.deleted_at IS NULL`,
      [sessionId],
    ),
  ]);
  return { docs, pending, others, finals: back?.n ?? 0 };
}

export type AssetInAtelier = {
  /** The Atelier documents this frame was sent to, newest first. Its edits
   * that came back are NOT here: the viewer already shows them (the Edit
   * block of the info sheet), and a count is drawn once. */
  docs: Array<{ handoff_id: string; target: HandoffTarget; tool_hint: HandoffTool | null; last_claimed_at: string }>;
};

export async function assetInAtelier(userId: number, assetId: number): Promise<AssetInAtelier> {
  const docs = await many<AssetInAtelier["docs"][number]>(
    `SELECT DISTINCT ON (h.target->>'kind', h.target->>'id')
            h.id AS handoff_id, h.target, h.tool_hint, h.claimed_at AS last_claimed_at
       FROM app_handoff_assets ha JOIN app_handoffs h ON h.id = ha.handoff_id
      WHERE ha.asset_id = $2 AND h.user_id = $1 AND h.app = $3 AND h.claimed_at IS NOT NULL
      ORDER BY h.target->>'kind', h.target->>'id', h.claimed_at DESC`,
    [userId, assetId, HANDOFF_APP],
  );
  docs.sort((a, b) => (a.last_claimed_at < b.last_claimed_at ? 1 : -1));
  return { docs };
}

// --- The other direction: a document Atelier started itself (H2) -------------

export type Registered =
  | { status: "ok"; id: string; count: number; added: number; skipped: number }
  | { status: "empty"; skipped: number };

// Atelier says "this document of mine holds these Winnow media" for one it
// started from its own picker. ONE row per (account, document), born claimed
// with scope 'atelier': called again as pictures are added, the media join it
// (never leave — removing a picture in Atelier does not unsay that it was
// edited there) and the pointer is refreshed (a renamed roll). So the session
// band and the viewer know the document without Winnow having sent anything.
export async function registerDocument(
  userId: number,
  input: { assetIds: number[]; target: HandoffTarget; toolHint: HandoffTool | null },
): Promise<Registered> {
  const rows = await liveAssets(input.assetIds);
  const skipped = input.assetIds.length - rows.length;
  if (rows.length === 0) return { status: "empty", skipped };
  return tx(async (c) => {
    const found = await c.query<{ id: string }>(
      `INSERT INTO app_handoffs (id, app, user_id, session_id, scope, tool_hint, claimed_at, target)
       VALUES ($1, $2, $3, $4, 'atelier', $5, now(), $6::jsonb)
       ON CONFLICT (user_id, app, (target->>'kind'), (target->>'id')) WHERE scope = 'atelier'
       DO UPDATE SET target = EXCLUDED.target, claimed_at = now(),
                     tool_hint = COALESCE(EXCLUDED.tool_hint, app_handoffs.tool_hint)
       RETURNING id`,
      [randomUUID(), HANDOFF_APP, userId, soleSession(rows), input.toolHint, JSON.stringify(input.target)],
    );
    const id = found.rows[0].id;
    const added = await c.query(
      `INSERT INTO app_handoff_assets (handoff_id, asset_id, position)
       SELECT $1, a, (SELECT COALESCE(max(position), -1) FROM app_handoff_assets WHERE handoff_id = $1) + p::int
         FROM unnest($2::bigint[]) WITH ORDINALITY AS t(a, p)
       ON CONFLICT (handoff_id, asset_id) DO NOTHING`,
      [id, rows.map((r) => r.id)],
    );
    const total = await c.query<{ n: number }>(
      "SELECT count(*)::int AS n FROM app_handoff_assets WHERE handoff_id = $1",
      [id],
    );
    return { status: "ok", id, count: total.rows[0].n, added: added.rowCount ?? 0, skipped };
  });
}
