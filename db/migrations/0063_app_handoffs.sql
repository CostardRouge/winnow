-- "Open in Atelier": a HAND-OFF is Winnow's record of one gesture — this
-- person sent these media to a client app (Atelier), from this session, with
-- this tool suggested, at this time (docs/ATELIER-HANDOFF.md §4.1).
--
-- Why a row and not a long URL: a session is routinely thousands of frames, a
-- folder path in a URL lands in history, sync and the tunnel's logs, and the
-- row is what "the edit in progress" is remembered by. The link Winnow opens
-- carries only the instance's host and this row's id; the client reads the
-- rest through the API with the person's own credential.
--
-- Ownership is a column, like app_documents (0041): every query carries
-- user_id, and another account's hand-off answers 404, never 403. The media
-- are FROZEN at the click, in the order shown: "the 48 I sent" stays 48 when a
-- filter moves later.
--
-- `target` is the CLAIM: the pointer the client hands back once the hand-off
-- became one of its documents — {kind, id, title, route}. It is opaque, like
-- app_documents.doc: Winnow stores it and links to it, and never learns what a
-- roll or a trip is. Whether something was edited is answered by the finals
-- that came back (assets.original_asset_id), never by a status kept here.
--
-- (Widened twice before it was applied anywhere — the P2 scopes and
-- `continues`, then P3's 'day' and 'atelier' — so it stays one migration;
-- docs/ATELIER-HANDOFF.md §11–§13.)
--
-- Retention: a hand-off nobody claimed is dropped 30 days after it was made,
-- by the next hand-off its owner creates (lib/handoffs.ts) — the import_links
-- rule; a claimed one lives until its owner goes (CASCADE). A frame removed
-- for good leaves the hand-off it was in (CASCADE on the join).

CREATE TABLE IF NOT EXISTS app_handoffs (
  id          UUID PRIMARY KEY,
  app         TEXT NOT NULL,
  user_id     BIGINT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  session_id  BIGINT REFERENCES sessions(id) ON DELETE SET NULL,
  -- What the person handed off: one frame, a selection, a capture day, or a
  -- whole session (all of it, its picks, its ♥) — ids resolved and frozen at
  -- the click. 'atelier' is the other direction: a document Atelier started
  -- from its own picker and REGISTERED (POST /api/handoffs/register), born
  -- claimed, one row per document, its media added as Atelier adds them.
  scope       TEXT NOT NULL
              CHECK (scope IN ('asset', 'selection', 'day', 'session', 'picks', 'favourites', 'atelier')),
  tool_hint   TEXT,
  -- "Add to «Noosa edits»": the earlier, claimed hand-off whose document this
  -- one continues. Atelier pre-selects that document; deleting the earlier
  -- row (Forget) only loses the suggestion.
  continues   UUID REFERENCES app_handoffs(id) ON DELETE SET NULL,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
  claimed_at  TIMESTAMPTZ,
  target      JSONB
);

CREATE INDEX IF NOT EXISTS app_handoffs_user_idx ON app_handoffs (user_id, created_at DESC);
CREATE INDEX IF NOT EXISTS app_handoffs_session_idx ON app_handoffs (session_id) WHERE session_id IS NOT NULL;

-- A registered document is ONE row per (account, document): Atelier calls the
-- register route again as pictures are added, and the media join that row.
CREATE UNIQUE INDEX IF NOT EXISTS app_handoffs_registered_uniq
  ON app_handoffs (user_id, app, (target->>'kind'), (target->>'id'))
  WHERE scope = 'atelier';

CREATE TABLE IF NOT EXISTS app_handoff_assets (
  handoff_id UUID NOT NULL REFERENCES app_handoffs(id) ON DELETE CASCADE,
  asset_id   BIGINT NOT NULL REFERENCES assets(id) ON DELETE CASCADE,
  position   INTEGER NOT NULL,
  PRIMARY KEY (handoff_id, asset_id)
);

-- "Which hand-offs is this frame in" (the viewer's line, P2) reads this way.
CREATE INDEX IF NOT EXISTS app_handoff_assets_asset_idx ON app_handoff_assets (asset_id);
