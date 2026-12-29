"use client";

import { useEffect, useRef, useState } from "react";
import type { Verdict } from "@/lib/types";
import type { DownloadRow } from "@/lib/downloadPlan";
import { useCanEdit } from "./AppContext";
import DownloadSubmenu, { DownloadEntries } from "./DownloadSubmenu";
import { HeartIcon } from "./FavouriteHeart";
import { Icons } from "./ui";

type ViewerActionsProps = {
  /** The ♥ (migration 0058), beside the cull. */
  favourite?: boolean;
  /** Optional: the ♥ toggle (F). Offered in the Gallery too. */
  onFavourite?: (on: boolean) => void;
  verdict?: Verdict;
  star?: number;
  /** Optional: the Pick/Reject toggle. Omitted where curation is off. */
  onVerdict?: (v: Verdict) => void;
  /** Optional: the star row. Omitted where curation is off. */
  onStar?: (n: number) => void;
  onExport?: () => void;
  /** Optional: the media on screen, whose download formats the menu offers. */
  asset?: DownloadRow;
  onRegenerate?: () => void;
  /** Optional: resolve the GPS coordinates to place names (country/city/POI). */
  onGeocode?: () => void;
  /** Optional: manually set the capture location (picker + recap flow). */
  onGeotag?: () => void;
  /** Optional: correct a wrong camera clock (CaptureTimeModal, key T). */
  onCorrectTime?: () => void;
  /** Optional: hand this media to Atelier (AtelierHandoffModal). Omitted when
   * the instance has no ATELIER_URL. */
  onOpenInAtelier?: () => void;
  /** Optional: (re)run the ML analysis (faces + OCR) on this media. */
  onMl?: () => void;
  onDelete?: () => void;
  /** Optional: when provided, the overflow menu offers a quick tag input. */
  onTag?: (name: string) => void;
};

// The viewer's action bar, grouped by intent instead of a flat row of buttons:
//   [ ♥ ]   [ ✕ Reject | ✓ Pick ]   ★★★★★   [ ⋯ More ▾ ]
//
//  - Verdict is a two-segment toggle: clicking the *active* verdict clears it
//    back to "unrated" (so a pick/reject is reversible without a separate
//    "clear" button). Stars toggle the same way — clicking the current rating
//    drops it to 0.
//  - Secondary, lower-frequency actions (tag, export, download, regenerate,
//    delete) move into an overflow menu so the bar stays calm.
//
// Shared by every full-screen viewer (the gallery lightbox and the session
// triage viewer) so the culling controls read identically everywhere.
//
// Every action is opt-in: a group or a menu entry renders only when its handler
// is passed. The Gallery (finalized masters, curation off) passes the
// maintenance entries alone — download, regenerate, resolve location, ML — so
// it gets a bare "⋯ More" with nothing that rates, tags, exports or deletes —
// and the ♥, the one mark it takes (migration 0058): a favourite judges no
// final, it says "show this one".
//
// A viewer account (useCanEdit) is offered what it may do whatever the host
// passes: the download formats and Open in Atelier.
export default function ViewerActions(props: ViewerActionsProps) {
  const canEdit = useCanEdit();
  const { asset, onOpenInAtelier } = props;
  return <ActionBar {...(canEdit ? props : { asset, onOpenInAtelier })} />;
}

function ActionBar({
  favourite,
  onFavourite,
  verdict,
  star,
  onVerdict,
  onStar,
  onExport,
  asset,
  onRegenerate,
  onGeocode,
  onGeotag,
  onCorrectTime,
  onOpenInAtelier,
  onMl,
  onDelete,
  onTag,
}: ViewerActionsProps) {
  const [open, setOpen] = useState(false);
  const [tagging, setTagging] = useState(false);
  const [tag, setTag] = useState("");
  const wrap = useRef<HTMLDivElement>(null);

  // Close the overflow menu on outside click / Escape.
  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => {
      if (wrap.current && !wrap.current.contains(e.target as Node)) close();
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.stopPropagation();
        close();
      }
    };
    window.addEventListener("mousedown", onDown);
    window.addEventListener("keydown", onKey, true);
    return () => {
      window.removeEventListener("mousedown", onDown);
      window.removeEventListener("keydown", onKey, true);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  function close() {
    setOpen(false);
    setTagging(false);
    setTag("");
  }

  // Toggle semantics: re-selecting the current verdict/star clears it.
  const toggleVerdict = (v: Verdict) => onVerdict?.(verdict === v ? "unrated" : v);
  const toggleStar = (n: number) => onStar?.(star === n ? 0 : n);
  const rating = star ?? 0;
  // Nothing in the menu but the download: it says so, and lists the formats.
  const only =
    asset && !(onTag || onExport || onRegenerate || onGeocode || onGeotag || onCorrectTime || onOpenInAtelier || onMl || onDelete);

  return (
    <div className="viewer-actions">
      {onFavourite && (
        <button
          type="button"
          className="btn btn-fav vbar-fav"
          aria-pressed={!!favourite}
          aria-label={favourite ? "Remove from favourites" : "Add to favourites"}
          title={favourite ? "Favourite (F) · click again to remove" : "Add to favourites (F)"}
          onClick={() => onFavourite(!favourite)}
        >
          <HeartIcon filled={!!favourite} />
        </button>
      )}
      {onVerdict && (
        <div className="vbar-verdict" role="group" aria-label="Verdict">
          <button
            type="button"
            className={`vbar-btn vbar-reject${verdict === "reject" ? " active" : ""}`}
            aria-pressed={verdict === "reject"}
            title="Reject (X) · click again to clear"
            onClick={() => toggleVerdict("reject")}
          >
            ✕ <span className="vbar-label">Reject</span>
          </button>
          <button
            type="button"
            className={`vbar-btn vbar-pick${verdict === "pick" ? " active" : ""}`}
            aria-pressed={verdict === "pick"}
            title="Pick (P) · click again to clear"
            onClick={() => toggleVerdict("pick")}
          >
            ✓ <span className="vbar-label">Pick</span>
          </button>
        </div>
      )}

      {onStar && (
        <div className="vbar-stars" role="group" aria-label="Rating">
          {[1, 2, 3, 4, 5].map((n) => (
            <button
              key={n}
              type="button"
              className={`vbar-star${rating >= n ? " on" : ""}`}
              aria-pressed={rating >= n}
              title={
                rating === n
                  ? "Click to clear the rating"
                  : `${n} star${n > 1 ? "s" : ""}`
              }
              onClick={() => toggleStar(n)}
            >
              ★
            </button>
          ))}
        </div>
      )}

      <div className="vbar-more" ref={wrap}>
        <button
          type="button"
          className={`vbar-btn${open ? " active" : ""}`}
          aria-haspopup="menu"
          aria-expanded={open}
          onClick={() => setOpen((o) => !o)}
        >
          {only ? "⇩ Download" : <>⋯ <span className="vbar-label">More</span></>}
        </button>
        {open && (
          <div className="vbar-menu" role="menu">
            {onTag &&
              (tagging ? (
                <form
                  className="vbar-menu-tag"
                  onSubmit={(e) => {
                    e.preventDefault();
                    if (tag.trim()) {
                      onTag(tag.trim());
                      close();
                    }
                  }}
                >
                  <input
                    autoFocus
                    className="input"
                    placeholder="tag name…"
                    value={tag}
                    onChange={(e) => setTag(e.target.value)}
                  />
                </form>
              ) : (
                <button
                  type="button"
                  role="menuitem"
                  className="vbar-menu-item"
                  onClick={() => setTagging(true)}
                >
                  <span className="vbar-menu-ic">#</span> Tag…
                </button>
              ))}
            {onExport && (
              <button
                type="button"
                role="menuitem"
                className="vbar-menu-item"
                onClick={() => {
                  onExport();
                  close();
                }}
              >
                <span className="vbar-menu-ic">{Icons.folder}</span> Export to Capture One / Immich…
              </button>
            )}
            {asset &&
              (only ? (
                <DownloadEntries asset={asset} skin="vbar-menu" onDone={close} />
              ) : (
                <DownloadSubmenu asset={asset} skin="vbar-menu" onDone={close} />
              ))}
            {onRegenerate && (
              <button
                type="button"
                role="menuitem"
                className="vbar-menu-item"
                onClick={() => {
                  onRegenerate();
                  close();
                }}
              >
                <span className="vbar-menu-ic">↻</span> Regenerate derivatives
              </button>
            )}
            {onGeocode && (
              <button
                type="button"
                role="menuitem"
                className="vbar-menu-item"
                onClick={() => {
                  onGeocode();
                  close();
                }}
              >
                <span className="vbar-menu-ic">📍</span> Resolve location
              </button>
            )}
            {onGeotag && (
              <button
                type="button"
                role="menuitem"
                className="vbar-menu-item"
                onClick={() => {
                  onGeotag();
                  close();
                }}
              >
                <span className="vbar-menu-ic">📌</span> Set location…
              </button>
            )}
            {onCorrectTime && (
              <button
                type="button"
                role="menuitem"
                className="vbar-menu-item"
                title="Correct capture time (T)"
                onClick={() => {
                  onCorrectTime();
                  close();
                }}
              >
                <span className="vbar-menu-ic">◷</span> Correct capture time…
              </button>
            )}
            {onOpenInAtelier && (
              <button
                type="button"
                role="menuitem"
                className="vbar-menu-item"
                onClick={() => {
                  onOpenInAtelier();
                  close();
                }}
              >
                <span className="vbar-menu-ic">↗</span> Open in Atelier…
              </button>
            )}
            {onMl && (
              <button
                type="button"
                role="menuitem"
                className="vbar-menu-item"
                onClick={() => {
                  onMl();
                  close();
                }}
              >
                <span className="vbar-menu-ic">☻</span> Detect faces &amp; text
              </button>
            )}
            {onDelete && (
              <>
                <div className="vbar-menu-sep" />
                <button
                  type="button"
                  role="menuitem"
                  className="vbar-menu-item danger"
                  onClick={() => {
                    onDelete();
                    close();
                  }}
                >
                  <span className="vbar-menu-ic">🗑</span> Delete
                </button>
              </>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
