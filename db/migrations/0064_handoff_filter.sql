-- What of a session a hand-off took, and what it left in Winnow
-- (docs/ATELIER-HANDOFF.md §14, the "Winnow — Open in Atelier: what travels"
-- canvas).
--
-- The dialog now filters a session the way Atelier's picker does — the
-- verdict's buckets, a star floor, ♥ only, the type (lib/handoffFilter.ts) —
-- and, when it continues a document, leaves out what that document was
-- already sent. The ids stay frozen in app_handoff_assets as before; these two
-- columns only remember WHY the others did not travel, so Atelier's landing
-- can say it ("Left in Winnow: 46 already on «Noosa edits» · 534 outside
-- Picks") instead of letting a short list read as a lost one.
--
--   filter    the session filter, as lib/handoffFilter.ts parses it; null for
--             a selection, a day, a frame, or a row written before 0064.
--   left_out  { already, of, filtered, filter }: how many were left out
--             because the continued (or named) document has them and its
--             title, how many the filter kept back and its words; null when
--             nothing stayed behind.
--
-- Additive and nullable: every existing row reads as "took what it froze".

ALTER TABLE app_handoffs ADD COLUMN IF NOT EXISTS filter JSONB;
ALTER TABLE app_handoffs ADD COLUMN IF NOT EXISTS left_out JSONB;
