"use client";

import ActionMenu, { type MenuItem } from "@/app/ActionMenu";
import { Icons } from "@/app/ui";
import { useCanEdit } from "@/app/AppContext";

/**
 * The ⋯ menu of a session: everything that is not THE action of the moment.
 * A session card shows one primary verb (Sift what is left, or Export the
 * picks once sorting is done) and keeps the rest here — Ignore, Export picks,
 * Geotag, Restack, Download — with Delete last and set
 * apart (UI review H2). The session page's header wears the same menu beside
 * its own primary verb (H5), so the two surfaces offer the same verbs in the
 * same order; it replaced the segmented strip (`SessionActions`, six equal
 * buttons with the trash beside the download) on both.
 *
 * There is no "complete" entry: whether a session is done is computed from its
 * verdict coverage, not hand-set. "Ignore" is the lone manual flag — "skip this
 * whole session" — which cascades the assets to ignored.
 */
export default function SessionMenu({
  ignored,
  canExport,
  onIgnore,
  onExportPicks,
  onGeotag,
  onCorrectTime,
  onOpenInAtelier,
  onRestack,
  onDelete,
  onDownload,
  deleteHint = "Remove the session; its files can go with it",
}: {
  ignored: boolean;
  /** Whether the session has any picks to export (disables that entry). */
  canExport: boolean;
  onIgnore: () => void;
  onExportPicks: () => void;
  /** When provided, adds Geotag: set the capture location of the whole
   * session (location picker + per-media before/after recap). */
  onGeotag?: () => void;
  /** When provided, adds "Correct capture time…" over the whole session —
   * a camera clock that was wrong (CaptureTimeModal, migration 0061). */
  onCorrectTime?: () => void;
  /** When provided, adds "Open in Atelier…" over the whole session — All,
   * its picks or its ♥ (AtelierHandoffModal, migration 0063). Omitted when
   * the instance has no ATELIER_URL. */
  onOpenInAtelier?: () => void;
  /** When provided, adds Restack: re-cluster the session's burst piles from
   * scratch with the current thresholds (cf. lib/bursts.ts). Non-destructive —
   * ratings are per-frame and survive. */
  onRestack?: () => void;
  onDelete: () => void;
  /** Open the Download dialog on the whole session (DownloadModal). */
  onDownload: () => void;
  /** Context-specific second line under Delete. */
  deleteHint?: string;
}) {
  const canEdit = useCanEdit();

  const items: MenuItem[] = [
    {
      key: "ignore",
      label: ignored ? "Reactivate" : "Ignore",
      hint: ignored ? "Back into the queue" : "Skip this whole session",
      icon: ignored ? Icons.reset : Icons.skip,
      onSelect: onIgnore,
    },
    {
      key: "export",
      label: "Export picks…",
      hint: canExport
        ? "To the Capture One folder or Immich"
        : "No picks to export yet",
      icon: Icons.folder,
      disabled: !canExport,
      onSelect: onExportPicks,
    },
    ...(onGeotag
      ? [
          {
            key: "geotag",
            label: "Geotag…",
            hint: "One location for every frame, with a recap",
            icon: Icons.mapPin,
            onSelect: onGeotag,
          } as MenuItem,
        ]
      : []),
    ...(onCorrectTime
      ? [
          {
            key: "capture-time",
            label: "Correct capture time…",
            hint: "A camera clock that was wrong, body by body",
            icon: "◷",
            onSelect: onCorrectTime,
          } as MenuItem,
        ]
      : []),
    ...(onOpenInAtelier
      ? [
          {
            key: "atelier",
            label: "Open in Atelier…",
            hint: "All, the picks or the ♥, in a new tab",
            icon: "↗",
            onSelect: onOpenInAtelier,
          } as MenuItem,
        ]
      : []),
    ...(onRestack
      ? [
          {
            key: "restack",
            label: "Restack bursts",
            hint: "Re-cluster the piles; ratings are kept",
            icon: Icons.regenerate,
            onSelect: onRestack,
          } as MenuItem,
        ]
      : []),
    {
      key: "download",
      label: "Download…",
      hint: "JPEG or originals, to this computer",
      icon: Icons.download,
      onSelect: onDownload,
    },
    {
      key: "delete",
      label: "Delete…",
      hint: deleteHint,
      icon: Icons.trash,
      danger: true,
      sep: true,
      onSelect: onDelete,
    },
  ];

  return (
    <ActionMenu
      ariaLabel="Session actions"
      // A viewer account is offered what it may do (lib/authz.ts).
      items={canEdit ? items : items.filter((it) => it.key === "download" || it.key === "atelier")}
      trigger={{ className: "btn btn-icon card-more" }}
    />
  );
}
