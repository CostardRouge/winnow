"use client";

// An export's "Download ▾": the three ways to pull its copied files out of the
// browser (ZIP · each file · save to folder). A selection or a session, which
// also has a FORMAT to choose, goes through DownloadModal instead.
import { useState } from "react";
import ActionMenu, { type MenuItem } from "./ActionMenu";
import { canSaveToFolder, downloadEach, openLink, pickFolder, saveToFolder, sayDownload } from "./downloads";
import { Icons } from "./ui";
import type { DownloadFile } from "@/lib/assetActions";

export default function DownloadMenu({
  zipHref,
  zipName,
  listFiles,
  triggerClassName = "seg-btn",
}: {
  /** URL streaming everything as one ZIP. */
  zipHref: string;
  /** Suggested filename for the ZIP (the server sets the authoritative name). */
  zipName: string;
  /** Resolved only when an action needs the per-file list, so nothing is
   *  fetched just to render a button. */
  listFiles: () => Promise<DownloadFile[]>;
  /** Trigger button class (defaults to a segmented-control segment). */
  triggerClassName?: string;
}) {
  const [busy, setBusy] = useState(false);

  const run = async (go: (files: DownloadFile[]) => Promise<void>) => {
    setBusy(true);
    try {
      const files = await listFiles();
      if (files.length) await go(files);
      else sayDownload("No downloadable files.", "error");
    } catch (e) {
      sayDownload((e as Error).message, "error");
    } finally {
      setBusy(false);
    }
  };

  const items: MenuItem[] = [
    {
      key: "zip",
      label: "Download as ZIP",
      hint: "One .zip archive",
      icon: Icons.archive,
      onSelect: () => openLink(zipHref, zipName),
    },
    {
      key: "each",
      label: "Download each file",
      hint: "Separate downloads",
      icon: Icons.download,
      onSelect: () => void run(downloadEach),
    },
  ];
  if (canSaveToFolder())
    items.push({
      key: "folder",
      label: "Save to folder…",
      hint: "Pick a destination on disk",
      icon: Icons.folder,
      onSelect: async () => {
        const dir = await pickFolder();
        if (dir) await run((files) => saveToFolder(dir, files));
      },
    });

  return (
    <ActionMenu
      ariaLabel="Download options"
      label="Download"
      items={items}
      disabled={busy}
      trigger={{
        label: busy ? "Downloading…" : "Download",
        icon: Icons.download,
        className: triggerClassName,
      }}
    />
  );
}
