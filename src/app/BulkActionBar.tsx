"use client";

import { useEffect, useRef, useState } from "react";
import ActionMenu, { type MenuItem } from "./ActionMenu";
import { useCanEdit } from "./AppContext";
import { HeartIcon } from "./FavouriteHeart";
import { Icons } from "./ui";

// Shared bulk-action toolbar shown while selecting assets in a grid (the library
// gallery + the session detail). It floats fixed at the bottom of the viewport
// so the actions stay reachable however far the grid has scrolled — selecting
// deep in the library no longer means scrolling back up to act on it. Hosts add
// .has-bulk-bar to their scroll zone while it's up so the last rows can rise
// above the bar. Frequent actions (verdicts, stars, tag, export, download) ride
// the bar itself; maintenance and destructive ones live behind the ⋯ menu. The
// bar owns only its own popovers; the selection and every action handler live
// in the host so each surface keeps its own optimistic state. This is the
// many-asset mirror of the per-asset context menu and the in-viewer
// ViewerActions, kept in one place so the three stay in step.
//
// The curation verbs (verdicts, stars, tag, export, delete) are opt-in like the
// maintenance ones: the Gallery, where curation is off, passes none of them and
// gets a bar of download + the maintenance ⋯ (regenerate, resolve location, ML)
// — plus the ♥ (migration 0058), which is not curation: it judges no final.
//
// A viewer account (useCanEdit) gets the two verbs it may use whatever the host
// passes: Download, and Open in Atelier behind ⋯.
export default function BulkActionBar(props: BulkActionBarProps) {
  const canEdit = useCanEdit();
  const { count, onSelectAll, onClear, onDownload, onOpenInAtelier } = props;
  return <Bar {...(canEdit ? props : { count, onSelectAll, onClear, onDownload, onOpenInAtelier })} />;
}

type BulkActionBarProps = {
  /** How many assets are currently selected. */
  count: number;
  /** Select every asset loaded into the grid. */
  onSelectAll: () => void;
  /** Drop the current selection (stays in select mode). */
  onClear: () => void;
  /** Set (`true`) or clear (`false`) the ♥ across the selection. Offered in
   * the Gallery too: a favourite is beside the cull, not part of it. */
  onFavourite?: (on: boolean) => void;
  /** The verdict and star group, shown when `onPick` is given. Omitted where
   * curation is off (the Gallery). */
  onPick?: () => void;
  onReject?: () => void;
  onStar?: (n: number) => void;
  /** Add (`add`) or remove a tag by name across the selection. */
  onTag?: (name: string, add: boolean) => void;
  onExport?: () => void;
  /** Open the Download dialog on the selection (DownloadModal). */
  onDownload: () => void;
  onRegenerate?: () => void;
  /** Resolve the GPS coordinates of the selection to place names. */
  onGeocode?: () => void;
  /** Manually set the GPS position of the selection (picker + recap flow).
   * Omitted when the host surface doesn't offer it. */
  onGeotag?: () => void;
  /** Give the selection a camera body (cf. DevicePickerModal) — for the media
   * whose file named none. Omitted when the host surface doesn't offer it. */
  onSetDevice?: () => void;
  /** Mark the selection as never needing a position (`true` — screenshots,
   * scans) or put it back into the geotag backlog (`false`). Cf.
   * api/assets/geo-exempt. Omitted when the host surface doesn't offer it. */
  onExempt?: (exempt: boolean) => void;
  /** Correct the capture time of the selection — a camera clock that was
   * wrong (CaptureTimeModal, migration 0061). Omitted when the host surface
   * doesn't offer it. */
  onCorrectTime?: () => void;
  /** Hand the selection to Atelier (AtelierHandoffModal, migration 0063).
   * Omitted when the instance has no ATELIER_URL. */
  onOpenInAtelier?: () => void;
  /** (Re)run the ML analysis (faces + OCR) on the selection. Omitted when the
   * host surface doesn't offer it. */
  onMl?: () => void;
  /** Soft-delete the selection (⋯ menu + the Delete key). Omitted where
   * curation is off. */
  onDelete?: () => void;
};

function Bar({
  count,
  onSelectAll,
  onClear,
  onFavourite,
  onPick,
  onReject,
  onStar,
  onTag,
  onExport,
  onDownload,
  onRegenerate,
  onGeocode,
  onGeotag,
  onSetDevice,
  onExempt,
  onCorrectTime,
  onOpenInAtelier,
  onMl,
  onDelete,
}: BulkActionBarProps) {
  const [tagInput, setTagInput] = useState("");
  const [tagOpen, setTagOpen] = useState(false);
  const tagRef = useRef<HTMLSpanElement>(null);
  const none = count === 0;
  const noTag = none || !tagInput.trim();

  // Delete key mirrors the ⋯ menu's Delete entry — same confirm-gated
  // soft-delete the host's onDelete already runs. Bound here (not per-host)
  // so it comes for free wherever this bar mounts, same as the click path.
  useEffect(() => {
    if (none || !onDelete) return;
    const onKey = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement;
      // Don't hijack while typing (e.g. the tag popover's input).
      if (target?.tagName === "INPUT" || target?.tagName === "TEXTAREA") return;
      if (e.key === "Delete") onDelete();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [none, onDelete]);

  // The tag popover dismisses like every other transient surface here:
  // click-away or Escape. The input's value survives so re-opening to tag the
  // next batch with the same name is one click.
  useEffect(() => {
    if (!tagOpen) return;
    const onDown = (e: MouseEvent) => {
      if (tagRef.current?.contains(e.target as Node)) return;
      setTagOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setTagOpen(false);
    };
    window.addEventListener("mousedown", onDown);
    window.addEventListener("keydown", onKey);
    return () => {
      window.removeEventListener("mousedown", onDown);
      window.removeEventListener("keydown", onKey);
    };
  }, [tagOpen]);

  const tag = (add: boolean) => {
    if (!tagInput.trim() || !onTag) return;
    onTag(tagInput, add);
    setTagOpen(false);
  };

  // Occasional maintenance + the destructive tail, folded behind one ⋯ so the
  // bar stays a single readable row. Glyphs mirror the per-asset context menu.
  const more: MenuItem[] = [
    ...(onFavourite
      ? [
          {
            key: "unfavourite",
            label: "Remove from favourites",
            icon: "♡",
            disabled: none,
            onSelect: () => onFavourite(false),
          } as MenuItem,
        ]
      : []),
    ...(onRegenerate
      ? [
          {
            key: "regenerate",
            label: "Regenerate derivatives",
            hint: "Rebuild thumbnail + proxy",
            icon: "↻",
            disabled: none,
            onSelect: onRegenerate,
          } as MenuItem,
        ]
      : []),
    ...(onGeocode
      ? [
          {
            key: "geocode",
            label: "Resolve location",
            hint: "GPS → place names",
            icon: "📍",
            disabled: none,
            onSelect: onGeocode,
          } as MenuItem,
        ]
      : []),
    ...(onGeotag
      ? [
          {
            key: "geotag",
            label: "Set location…",
            hint: "Search or pick on a map",
            icon: "📌",
            disabled: none,
            onSelect: onGeotag,
          } as MenuItem,
        ]
      : []),
    ...(onSetDevice
      ? [
          {
            key: "device",
            label: "Set camera body…",
            hint: "For media whose file names none",
            icon: "📷",
            disabled: none,
            onSelect: onSetDevice,
          } as MenuItem,
        ]
      : []),
    ...(onCorrectTime
      ? [
          {
            key: "capture-time",
            label: "Correct capture time…",
            hint: "A camera clock that was wrong",
            icon: "◷",
            disabled: none,
            onSelect: onCorrectTime,
          } as MenuItem,
        ]
      : []),
    ...(onOpenInAtelier
      ? [
          {
            key: "atelier",
            label: "Open in Atelier…",
            hint: "Develop, Studio or Trips, in a new tab",
            icon: "↗",
            disabled: none,
            onSelect: onOpenInAtelier,
          } as MenuItem,
        ]
      : []),
    ...(onExempt
      ? [
          {
            key: "exempt",
            label: "Never needs a position",
            hint: "Screenshots, scans — leave the geotag backlog",
            icon: "⊘",
            disabled: none,
            onSelect: () => onExempt(true),
          } as MenuItem,
          {
            key: "unexempt",
            label: "Needs a position again",
            hint: "Back into the geotag backlog",
            icon: "↩",
            disabled: none,
            onSelect: () => onExempt(false),
          } as MenuItem,
        ]
      : []),
    ...(onMl
      ? [
          {
            key: "ml",
            label: "Detect faces & text",
            icon: "☻",
            disabled: none,
            onSelect: onMl,
          } as MenuItem,
        ]
      : []),
    ...(onDelete
      ? [
          {
            key: "delete",
            label: "Delete…",
            icon: "🗑",
            danger: true,
            disabled: none,
            onSelect: onDelete,
          } as MenuItem,
        ]
      : []),
  ];

  return (
    <div className="bulk-bar" role="toolbar" aria-label="Selection actions">
      <span className="bulk-count" aria-live="polite">
        <span className={`bulk-count-num${none ? "" : " has"}`}>{count}</span>
        <span className="bulk-label">selected</span>
      </span>
      <button className="btn" onClick={onSelectAll} title="Select every loaded asset">
        All
      </button>
      <button className="btn" disabled={none} onClick={onClear} title="Drop the selection">
        None
      </button>
      {onFavourite && (
        <>
          <span className="ctx-sep-v" aria-hidden />
          <button
            className="btn btn-fav"
            disabled={none}
            onClick={() => onFavourite(true)}
            title="Add the selection to favourites (remove: ⋯)"
          >
            <HeartIcon filled />
            <span className="bulk-label">Favourite</span>
          </button>
        </>
      )}
      {onPick && onReject && onStar && (
        <>
          <span className="ctx-sep-v" aria-hidden />
          <button className="btn btn-pick" disabled={none} onClick={onPick}>
            ✓<span className="bulk-label">Pick</span>
          </button>
          <button className="btn btn-reject" disabled={none} onClick={onReject}>
            ✕<span className="bulk-label">Reject</span>
          </button>
          <span className="bulk-stars" role="group" aria-label="Rate selection">
            {[1, 2, 3, 4, 5].map((n) => (
              <button
                key={n}
                className="btn bulk-star"
                disabled={none}
                title={`${n} star${n > 1 ? "s" : ""}`}
                onClick={() => onStar(n)}
              >
                ★
              </button>
            ))}
          </span>
        </>
      )}
      <span className="ctx-sep-v" aria-hidden />
      {onTag && (
        <span className="bulk-tag-wrap" ref={tagRef}>
          <button
            className={`btn${tagOpen ? " is-open" : ""}`}
            disabled={none}
            aria-haspopup="true"
            aria-expanded={tagOpen}
            title="Add or remove a tag across the selection"
            onClick={() => setTagOpen((o) => !o)}
          >
            #<span className="bulk-label">Tag</span>
          </button>
          {tagOpen && (
            <form
              className="bulk-tag-pop"
              onSubmit={(e) => {
                e.preventDefault();
                tag(true);
              }}
            >
              <input
                autoFocus
                className="input"
                placeholder="tag name"
                value={tagInput}
                onChange={(e) => setTagInput(e.target.value)}
              />
              <button type="submit" className="btn" disabled={noTag}>
                + Add
              </button>
              <button
                type="button"
                className="btn"
                disabled={noTag}
                onClick={() => tag(false)}
              >
                − Remove
              </button>
            </form>
          )}
        </span>
      )}
      {onExport && (
        <button className="btn" disabled={none} onClick={onExport} title="Export to Capture One, Immich…">
          {Icons.folder}
          <span className="bulk-label">Export…</span>
        </button>
      )}
      <button className="btn" disabled={none} onClick={onDownload} title="Download to this computer">
        {Icons.download}
        <span className="bulk-label">Download…</span>
      </button>
      <ActionMenu ariaLabel="More selection actions" items={more} disabled={none} />
    </div>
  );
}
