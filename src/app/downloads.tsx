"use client";

// Getting files out of the browser: one link, one file made while you wait, a
// set one by one, a set straight into a folder. Shared by the Download submenu,
// the Download dialog and the exports' menu.
//
// What is going on is said in ONE pill mounted by the root layout
// (DownloadStatus): a download outlives the menu, the viewer or the dialog that
// started it, so none of those can carry its message.
import { useSyncExternalStore } from "react";
import { uniqueNames } from "@/lib/downloadPlan";
import type { DownloadFile } from "@/lib/assetActions";

/** `slow`: made on the server while you wait. It is fetched, so the wait can be
 *  announced and a failure said, instead of a link that answers seconds later. */
export type OutFile = DownloadFile & { slow?: boolean };

// --- The pill ---------------------------------------------------------------

type Status = { text: string; tone: "busy" | "done" | "error" };
let status: Status | null = null;
let leave: ReturnType<typeof setTimeout> | null = null;
const listeners = new Set<() => void>();

export function sayDownload(text: string | null, tone: Status["tone"] = "busy") {
  if (leave) clearTimeout(leave);
  leave = null;
  status = text ? { text, tone } : null;
  // An error stays long enough to be read by someone who looked away.
  if (text && tone !== "busy") leave = setTimeout(() => sayDownload(null), tone === "error" ? 12_000 : 4_000);
  for (const l of listeners) l();
}

const subscribe = (l: () => void) => {
  listeners.add(l);
  return () => void listeners.delete(l);
};

export function DownloadStatus() {
  const s = useSyncExternalStore(subscribe, () => status, () => null);
  return (
    <div className="dl-status-live" role="status">
      {s && (
        <div className={`dl-status is-${s.tone}`}>
          <span className="dl-status-dot" aria-hidden />
          {s.text}
        </div>
      )}
    </div>
  );
}

// --- The ways out -------------------------------------------------------------

export function openLink(href: string, filename?: string) {
  const a = document.createElement("a");
  a.href = href;
  a.download = filename ?? "";
  document.body.appendChild(a);
  a.click();
  a.remove();
}

async function answer(href: string): Promise<Response> {
  const res = await fetch(href);
  if (res.ok) return res;
  const body = (await res.json().catch(() => ({}))) as { error?: string };
  throw new Error(body.error ?? `the server answered ${res.status}`);
}

async function saveFetched(f: OutFile) {
  const url = URL.createObjectURL(await (await answer(f.href)).blob());
  openLink(url, f.filename);
  // The browser reads the blob after the click returns.
  setTimeout(() => URL.revokeObjectURL(url), 60_000);
}

/** One file, from a menu. */
export async function downloadOne(f: OutFile & { seconds?: number }) {
  if (!f.seconds) return openLink(f.href, f.filename);
  sayDownload(`Making ${f.filename}, about ${f.seconds} s…`);
  try {
    await saveFetched(f);
    sayDownload(`${f.filename} downloaded`, "done");
  } catch (e) {
    sayDownload(`Couldn’t download ${f.filename}: ${(e as Error).message}`, "error");
  }
}

const count = (n: number) => `${n.toLocaleString("en-GB")} file${n === 1 ? "" : "s"}`;

/** Each file as its own download (the browser asks once to allow several). */
export async function downloadEach(files: OutFile[]) {
  const failed: string[] = [];
  for (let i = 0; i < files.length; i++) {
    const f = files[i];
    sayDownload(`Downloading ${i + 1} of ${count(files.length)}…`);
    if (f.slow) await saveFetched(f).catch(() => failed.push(f.filename));
    else {
      openLink(f.href, f.filename);
      // Stagger so the browser doesn't drop rapid-fire downloads.
      if (i < files.length - 1) await new Promise((r) => setTimeout(r, 350));
    }
  }
  report("Downloaded", files.length, failed);
}

// Minimal typing for the File System Access API (Chromium). Lets us save files
// straight into a folder the user picks instead of the browser's download tray.
type FsFileHandle = { createWritable: () => Promise<WritableStream<Uint8Array>> };
export type FsDirHandle = {
  getFileHandle: (name: string, opts?: { create?: boolean }) => Promise<FsFileHandle>;
};
type DirPickerWindow = Window & {
  showDirectoryPicker?: (opts?: { mode?: "read" | "readwrite"; id?: string }) => Promise<FsDirHandle>;
};

export const canSaveToFolder = () => typeof window !== "undefined" && "showDirectoryPicker" in window;

/** Must run inside the click: the browser refuses the picker otherwise. */
export async function pickFolder(): Promise<FsDirHandle | null> {
  try {
    return (await (window as DirPickerWindow).showDirectoryPicker?.({ mode: "readwrite", id: "winnow-download" })) ?? null;
  } catch {
    return null; // dismissed
  }
}

export async function saveToFolder(dir: FsDirHandle, files: OutFile[]) {
  const name = uniqueNames();
  const failed: string[] = [];
  for (let i = 0; i < files.length; i++) {
    const f = files[i];
    sayDownload(`Saving ${i + 1} of ${count(files.length)}…`);
    try {
      const res = await answer(f.href);
      const handle = await dir.getFileHandle(name(f.filename), { create: true });
      // Streamed: a clip of several GB never sits in the tab's memory.
      await (res.body as ReadableStream<Uint8Array>).pipeTo(await handle.createWritable());
    } catch {
      failed.push(f.filename);
    }
  }
  report("Saved", files.length, failed);
}

function report(verb: string, total: number, failed: string[]) {
  if (failed.length === 0) return sayDownload(`${verb} ${count(total)}`, "done");
  const names = failed.slice(0, 3).join(", ") + (failed.length > 3 ? ` and ${failed.length - 3} more` : "");
  sayDownload(`${verb} ${total - failed.length} of ${count(total)}. Failed: ${names}`, "error");
}
