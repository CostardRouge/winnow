"use client";

import { useEffect, useLayoutEffect, useRef, useState } from "react";
import type { DownloadRow } from "@/lib/downloadPlan";
import { useCanEdit } from "../AppContext";
import { Icons } from "../ui";
import DownloadSubmenu, { DownloadEntries } from "../DownloadSubmenu";

// Reusable right-click action menu for a single asset, shared by the gallery
// grid and the session grid. The host handles each emitted action (it owns the
// optimistic state + the network call), so this stays purely presentational.
//
// `readOnly` is the Gallery's form (finalized masters, curation off): only the
// maintenance entries — download, regenerate, resolve location, ML — none of
// which writes a verdict, a tag, an export or a delete, nor touches an original.
// A viewer account gets the download formats and nothing else, laid out flat: a
// submenu under a menu of one would be a click for nothing.
//
// Download is the one action the host does not handle: it reads the row and
// writes nothing (DownloadSubmenu).

export type AssetMenuAction =
  | { kind: "verdict"; verdict: "pick" | "reject" | "unrated" }
  | { kind: "star"; star: number }
  | { kind: "tag"; name: string }
  | { kind: "export" }
  | { kind: "regenerate" }
  | { kind: "geocode" }
  | { kind: "ml" }
  // "Correct capture time…" (CaptureTimeModal, migration 0061): a shift
  // stored beside the file's own time, never written into the original.
  | { kind: "capture_time" }
  | { kind: "delete" }
  // Burst-pile actions (cf. lib/bursts.ts) — only emitted when the host passes
  // `pile`. `pile_verdict` culls the WHOLE stack in one gesture; `pile_keep`
  // picks this frame and rejects every other frame of its pile;
  // `pile_keep_sharpest` does the same but lets the sharpness analysis pick the
  // keeper; `pile_export` exports the whole pile.
  | { kind: "pile_verdict"; verdict: "pick" | "reject" | "unrated" }
  | { kind: "pile_keep" }
  | { kind: "pile_keep_sharpest" }
  | { kind: "pile_export" };

// What the `readOnly` menu offers, and all a read-only host acts on: none of
// these writes curation (verdict, star, tag, export, trash) or an original.
// "Set location…" is deliberately absent: a manual pin is written back INTO the
// original's EXIF (lib/exifWrite.ts). A clock correction is in: a Capture One
// export carries its source's wrong date too, and the correction lives in the
// database alone.
export const MAINTENANCE_ACTIONS: ReadonlySet<AssetMenuAction["kind"]> = new Set([
  "regenerate",
  "geocode",
  "ml",
  "capture_time",
]);

export default function AssetActionMenu({
  x,
  y,
  label,
  asset,
  pile,
  readOnly = false,
  onAction,
  onClose,
}: {
  x: number;
  y: number;
  label?: string;
  /** The row the download formats are read from; none while it is unknown. */
  asset?: DownloadRow | null;
  /** When the asset belongs to a burst pile: its live frame count. Shows the
      pile section (pick/reject/keep-one/export the whole stack). */
  pile?: { count: number } | null;
  /** Maintenance entries only: no verdict, star, pile, tag, export or delete. */
  readOnly?: boolean;
  onAction: (a: AssetMenuAction) => void;
  onClose: () => void;
}) {
  const canEdit = useCanEdit();
  const ref = useRef<HTMLDivElement>(null);
  const [tagging, setTagging] = useState(false);
  const [tag, setTag] = useState("");
  const [pos, setPos] = useState({ x, y });

  // Clamp into the viewport once the menu has been measured, and again when it
  // grows (the tag field, the download formats unfolded in place on a phone).
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const clamp = () => {
      const { offsetWidth: w, offsetHeight: h } = el;
      setPos({
        x: Math.max(8, Math.min(x, window.innerWidth - w - 8)),
        y: Math.max(8, Math.min(y, window.innerHeight - h - 8)),
      });
    };
    clamp();
    const grown = new ResizeObserver(clamp);
    grown.observe(el);
    return () => grown.disconnect();
  }, [x, y]);

  // Dismiss on outside click, Escape, scroll or resize.
  useEffect(() => {
    const onDown = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) onClose();
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("mousedown", onDown);
    window.addEventListener("keydown", onKey);
    window.addEventListener("resize", onClose);
    return () => {
      window.removeEventListener("mousedown", onDown);
      window.removeEventListener("keydown", onKey);
      window.removeEventListener("resize", onClose);
    };
  }, [onClose]);

  const fire = (a: AssetMenuAction) => {
    onAction(a);
    onClose();
  };

  if (!canEdit)
    return (
      <div
        ref={ref}
        className="ctx-menu"
        role="menu"
        style={{ left: pos.x, top: pos.y }}
        onContextMenu={(e) => e.preventDefault()}
      >
        <div className="ctx-label">Download {label}</div>
        {asset && <DownloadEntries asset={asset} skin="ctx" onDone={onClose} />}
      </div>
    );

  return (
    <div
      ref={ref}
      className="ctx-menu"
      style={{ left: pos.x, top: pos.y }}
      onContextMenu={(e) => e.preventDefault()}
    >
      {label && <div className="ctx-label">{label}</div>}

      {!readOnly && (
        <>
          <button className="ctx-item" onClick={() => fire({ kind: "verdict", verdict: "pick" })}>
            <span className="ctx-ic" style={{ color: "var(--color-pick)" }}>✓</span> Pick
          </button>
          <button className="ctx-item" onClick={() => fire({ kind: "verdict", verdict: "reject" })}>
            <span className="ctx-ic" style={{ color: "var(--color-reject)" }}>✕</span> Reject
          </button>
          <button className="ctx-item" onClick={() => fire({ kind: "verdict", verdict: "unrated" })}>
            <span className="ctx-ic">↺</span> Clear verdict
          </button>

          <div className="ctx-stars" role="group" aria-label="Rate">
            {[1, 2, 3, 4, 5].map((n) => (
              <button
                key={n}
                className="ctx-star"
                title={`${n} star${n > 1 ? "s" : ""}`}
                onClick={() => fire({ kind: "star", star: n })}
              >
                ★
              </button>
            ))}
            <button
              className="ctx-star ctx-star-off"
              title="Clear stars"
              onClick={() => fire({ kind: "star", star: 0 })}
            >
              ✕
            </button>
          </div>

          {pile && pile.count > 1 && (
            <>
              <div className="ctx-sep" />
              <div className="ctx-label">Pile · {pile.count} frames</div>
              <button
                className="ctx-item"
                onClick={() => fire({ kind: "pile_keep" })}
              >
                <span className="ctx-ic" style={{ color: "var(--color-pick)" }}>◉</span>
                Keep this one, reject the rest
              </button>
              <button
                className="ctx-item"
                onClick={() => fire({ kind: "pile_keep_sharpest" })}
                title="Let the sharpness analysis pick the keeper"
              >
                <span className="ctx-ic" style={{ color: "var(--color-pick)" }}>◆</span>
                Keep sharpest, reject the rest
              </button>
              <button
                className="ctx-item"
                onClick={() => fire({ kind: "pile_verdict", verdict: "pick" })}
              >
                <span className="ctx-ic" style={{ color: "var(--color-pick)" }}>✓</span>
                Pick whole pile
              </button>
              <button
                className="ctx-item"
                onClick={() => fire({ kind: "pile_verdict", verdict: "reject" })}
              >
                <span className="ctx-ic" style={{ color: "var(--color-reject)" }}>✕</span>
                Reject whole pile
              </button>
              <button
                className="ctx-item"
                onClick={() => fire({ kind: "pile_verdict", verdict: "unrated" })}
              >
                <span className="ctx-ic">↺</span> Clear pile verdicts
              </button>
              <button
                className="ctx-item"
                onClick={() => fire({ kind: "pile_export" })}
              >
                <span className="ctx-ic">{Icons.folder}</span> Export pile…
              </button>
            </>
          )}

          <div className="ctx-sep" />

          {tagging ? (
            <form
              className="ctx-tag"
              onSubmit={(e) => {
                e.preventDefault();
                if (tag.trim()) fire({ kind: "tag", name: tag });
              }}
            >
              <input
                autoFocus
                className="input"
                placeholder="tag name…"
                value={tag}
                onChange={(e) => setTag(e.target.value)}
                style={{ width: "100%", padding: "4px 8px" }}
              />
            </form>
          ) : (
            <button className="ctx-item" onClick={() => setTagging(true)}>
              <span className="ctx-ic">#</span> Tag…
            </button>
          )}

          <button className="ctx-item" onClick={() => fire({ kind: "export" })}>
            <span className="ctx-ic">{Icons.folder}</span> Export to Capture One / Immich…
          </button>
        </>
      )}

      {asset && <DownloadSubmenu asset={asset} skin="ctx" onDone={onClose} />}

      <button className="ctx-item" onClick={() => fire({ kind: "regenerate" })}>
        <span className="ctx-ic">↻</span> Regenerate derivatives
      </button>

      <button className="ctx-item" onClick={() => fire({ kind: "geocode" })}>
        <span className="ctx-ic">📍</span> Resolve location
      </button>

      <button className="ctx-item" onClick={() => fire({ kind: "capture_time" })}>
        <span className="ctx-ic">◷</span> Correct capture time…
      </button>

      <button className="ctx-item" onClick={() => fire({ kind: "ml" })}>
        <span className="ctx-ic">☻</span> Detect faces &amp; text
      </button>

      {!readOnly && (
        <>
          <div className="ctx-sep" />
          <button className="ctx-item ctx-danger" onClick={() => fire({ kind: "delete" })}>
            <span className="ctx-ic">🗑</span> Delete
          </button>
        </>
      )}
    </div>
  );
}
