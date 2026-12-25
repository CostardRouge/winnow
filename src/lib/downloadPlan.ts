// What a download holds, decided once. Pure and client-safe: the menu of one
// media, the dialog of a selection or a session, and the routes that stream the
// bytes all read their answer from here, so the count and the names the dialog
// prints are the ones the ZIP contains.
//
// Three forms of a photo and two of a clip:
//   original — what the camera wrote (HIF, ARW, JPG…);
//   jpeg     — a full-size JPEG, converted on demand (lib/jpegDownload.ts);
//   light    — a small JPEG made from the culling proxy, at once;
//   mp4      — a clip's ready-made proxy.
// A pair (RAW + HIF/JPG) is ONE shot: its JPEG comes from the HIF/JPG side, and
// the RAW is an extra that is asked for, never one that rides along unannounced.
import { HEIC_EXTS, PHOTO_RAW_EXTS } from "./mediaExts";

/** The form of ONE file, as `/api/assets/:id/download?format=` takes it. */
export type FileFormat = "original" | "jpeg" | "light" | "mp4";
/** The form asked for a whole set. Under the two JPEG forms a clip goes out as
 *  its MP4 proxy: a set is "for any computer" or it is the originals. */
export type SetFormat = "original" | "jpeg" | "light";

export const FILE_FORMATS: readonly FileFormat[] = ["original", "jpeg", "light", "mp4"];
export const SET_FORMATS: readonly SetFormat[] = ["original", "jpeg", "light"];

/** Most ids one GET takes: they travel in the URL (a ZIP has to be a plain link
 *  for the browser's tray), so the list stays below any header limit. */
export const MAX_DOWNLOAD_IDS = 1000;

/** The configured sizes the labels print (PROXY_SIZE, VIDEO_PROXY_HEIGHT). */
export type DownloadSizes = { light: number; video: number };
export const DEFAULT_SIZES: DownloadSizes = { light: 2048, video: 720 };

/** One file of the library, with what a plan needs to know about it. */
export type FileRef = {
  id: number;
  filename: string;
  ext: string;
  media_type: "photo" | "video";
  file_size: number | null;
  width: number | null;
  height: number | null;
  duration_s: number | null;
  /** A culling proxy exists: `light` / `mp4` are ready to go. */
  has_proxy: boolean;
};

export const isRawExt = (ext: string): boolean => PHOTO_RAW_EXTS.has(ext.toLowerCase());
/** Files any computer opens: handed over as they are, never re-encoded. */
const opensAnywhere = (ext: string): boolean => [".jpg", ".jpeg", ".png"].includes(ext.toLowerCase());
const upperExt = (ext: string): string => ext.replace(/^\./, "").toUpperCase();

export function baseName(filename: string): string {
  const dot = filename.lastIndexOf(".");
  return dot > 0 ? filename.slice(0, dot) : filename;
}

/** The name a file leaves under. The clip's proxy says its size: it would
 *  otherwise take the name of the original, which is an .mp4 too. */
export function downloadName(filename: string, format: FileFormat, sizes: DownloadSizes): string {
  if (format === "jpeg" || format === "light") return `${baseName(filename)}.jpg`;
  if (format === "mp4") return `${baseName(filename)}_${sizes.video}p.mp4`;
  return filename;
}

export function downloadHref(id: number, format: FileFormat): string {
  return `/api/assets/${id}/download${format === "original" ? "" : `?format=${format}`}`;
}

/** "DSC1.ARW" → "DSC1 (2).ARW" — the second of a name inside one download. */
export function numberedName(filename: string, n: number): string {
  const base = baseName(filename);
  return `${base} (${n + 1})${filename.slice(base.length)}`;
}

/** Hands out names that do not collide. Case-blind: Windows and macOS unpack
 *  `DSC1.JPG` and `DSC1.jpg` onto the same file. */
export function uniqueNames(): (filename: string) => string {
  const taken = new Set<string>();
  return (filename) => {
    let name = filename;
    for (let n = 1; taken.has(name.toLowerCase()); n++) name = numberedName(filename, n);
    taken.add(name.toLowerCase());
    return name;
  };
}

// Seconds of server work per converted file. Measured on the instance for a
// 33 MP HIF (4.4–5.0 s, docs/SCAN-PACING.md §9.4); a RAW's JPEG is copied out,
// the other rasters are one sharp encode. Conversions run one at a time.
function convertSeconds(f: FileRef): number {
  if (HEIC_EXTS.has(f.ext.toLowerCase())) return Math.max(1, 4.5 * (megapixels(f) ?? 33) / 33);
  return 1;
}
export function megapixels(f: { width: number | null; height: number | null }): number | null {
  return f.width && f.height ? (f.width * f.height) / 1e6 : null;
}

// --- One media: the entries of its Download submenu --------------------------

/** The columns of a grid row the submenu reads (GRID_SELECT, lib/assetQuery.ts). */
export type DownloadRow = {
  id: number;
  filename: string;
  ext: string;
  media_type: "photo" | "video";
  width?: number | null;
  height?: number | null;
  proxy_key?: string | null;
  group_kind?: "raw_jpeg" | "live_photo" | null;
  companion_id?: number | null;
  companion_ext?: string | null;
  companion_filename?: string | null;
};

export type DownloadEntry = {
  key: "jpeg" | "light" | "mp4" | "original" | "raw";
  label: string;
  hint: string;
  href: string;
  filename: string;
  /** Converted while you wait: fetched, with a message, instead of handed to
   *  the browser's tray as a link that answers seconds later. */
  seconds?: number;
  /** Drawn under a divider: the files as they are, after the ones to share. */
  sep?: boolean;
};

export function assetDownloads(row: DownloadRow, sizes: DownloadSizes = DEFAULT_SIZES): DownloadEntry[] {
  const entry = (
    key: DownloadEntry["key"],
    f: { id: number; filename: string },
    format: FileFormat,
    label: string,
    hint: string,
    seconds?: number,
  ): DownloadEntry => ({
    key,
    label,
    hint,
    href: downloadHref(f.id, format),
    filename: downloadName(f.filename, format, sizes),
    ...(seconds ? { seconds } : {}),
  });

  if (row.media_type === "video") {
    const out: DownloadEntry[] = [];
    if (row.proxy_key)
      out.push(entry("mp4", row, "mp4", `MP4, ${sizes.video}p`, "Opens anywhere · lighter · at once"));
    out.push(entry("original", row, "original", `Original ${upperExt(row.ext)}`, "What the camera wrote"));
    return withSeparator(out);
  }

  // The two sides of a RAW + HIF/JPG pair, whichever one is on screen.
  const self: FileRef = { ...blank, ...row, has_proxy: !!row.proxy_key, width: row.width ?? null, height: row.height ?? null };
  const other: FileRef | null =
    row.group_kind === "raw_jpeg" && row.companion_id && row.companion_ext && row.companion_filename
      ? {
          ...blank,
          id: row.companion_id,
          filename: row.companion_filename,
          ext: row.companion_ext,
        }
      : null;
  const raw = isRawExt(self.ext) ? self : other && isRawExt(other.ext) ? other : null;
  const still = raw === self ? (other ?? self) : self;

  const out: DownloadEntry[] = [];
  const mp = megapixels(still);
  const size = mp ? `${mp >= 10 ? Math.round(mp) : mp.toFixed(1)} MP · ` : "";
  if (!opensAnywhere(still.ext)) {
    const s = Math.round(convertSeconds(still));
    out.push(
      raw === still
        ? entry("jpeg", still, "jpeg", "JPEG, full size", "The JPEG the camera kept inside the RAW", s)
        : entry("jpeg", still, "jpeg", "JPEG, full size", `${size}opens anywhere · about ${s} s`, s),
    );
  }
  // Without a proxy the light one is made from the file, full decode included.
  const wait = still.has_proxy ? undefined : Math.round(convertSeconds(still));
  out.push(
    entry("light", still, "light", "JPEG, light", `${sizes.light} px · mail, WhatsApp · ${wait ? `about ${wait} s` : "at once"}`, wait),
  );
  if (still !== raw)
    out.push(
      entry(
        "original",
        still,
        "original",
        `Original ${upperExt(still.ext)}`,
        opensAnywhere(still.ext) ? `${size}opens anywhere` : "What the camera wrote",
      ),
    );
  if (raw) out.push(entry("raw", raw, "original", `RAW ${upperExt(raw.ext)}`, "For Capture One"));
  return withSeparator(out);
}

const blank = { media_type: "photo" as const, file_size: null, width: null, height: null, duration_s: null, has_proxy: false };

function withSeparator(entries: DownloadEntry[]): DownloadEntry[] {
  const first = entries.findIndex((e) => e.key === "original" || e.key === "raw");
  return first > 0 ? entries.map((e, i) => (i === first ? { ...e, sep: true } : e)) : entries;
}

// --- Many media: the plan of a selection or a session ------------------------

/** One shot of the set (lib/downloadItems.ts builds them). */
export type Shot = {
  /** What "Originals" means for it: the files asked for, the RAW side of a pair
   *  left out unless it is the very file picked. */
  originals: FileRef[];
  /** The pair's RAW when `originals` does not hold it: the checkbox's files. */
  raw: FileRef | null;
  /** The file a JPEG is made from, or the clip. */
  view: FileRef;
  /** Sony XML/THM, DJI .SRT: they go with the originals only. */
  sidecars: { id: number; filename: string; file_size: number | null }[];
};

export type PlanFile = {
  kind: "asset" | "sidecar";
  id: number;
  format: FileFormat;
  filename: string;
  /** Exact for a file as it is, an estimate for one that is made. */
  bytes: number;
  /** Server seconds this file costs, 0 when it is read as it is. */
  seconds: number;
};

export function planDownload(
  shots: Shot[],
  { format, raw }: { format: SetFormat; raw: boolean },
  sizes: DownloadSizes = DEFAULT_SIZES,
): PlanFile[] {
  const files: PlanFile[] = [];
  // One pair picked by both its files is two shots of a long selection read in
  // several requests: the same file never goes out twice.
  const seen = new Set<string>();
  const add = (f: FileRef, as: FileFormat) => {
    if (seen.has(`${f.id}:${as}`)) return;
    seen.add(`${f.id}:${as}`);
    files.push({
      kind: "asset",
      id: f.id,
      format: as,
      filename: downloadName(f.filename, as, sizes),
      bytes: estimateBytes(f, as, sizes),
      seconds: as === "jpeg" || (as === "light" && !f.has_proxy) ? convertSeconds(f) : 0,
    });
  };

  for (const shot of shots) {
    if (format === "original") {
      for (const f of shot.originals) add(f, "original");
    } else if (shot.view.media_type === "video") {
      // No proxy yet: the clip itself, rather than a clip missing from the set.
      add(shot.view, shot.view.has_proxy ? "mp4" : "original");
    } else if (format === "light") {
      add(shot.view, "light");
    } else {
      add(shot.view, opensAnywhere(shot.view.ext) ? "original" : "jpeg");
    }
    // A RAW picked for itself is in `originals`, which a JPEG download leaves
    // out: the checkbox brings it back like any other RAW.
    if (raw) for (const f of rawFiles(shot)) add(f, "original");
    if (format === "original")
      for (const s of shot.sidecars)
        files.push({ kind: "sidecar", id: s.id, format: "original", filename: s.filename, bytes: s.file_size ?? 0, seconds: 0 });
  }
  return files;
}

const rawFiles = (shot: Shot): FileRef[] => [
  ...shot.originals.filter((f) => isRawExt(f.ext)),
  ...(shot.raw ? [shot.raw] : []),
];

/** How many RAW files the checkbox would add under this format. */
export function rawExtras(shots: Shot[], format: SetFormat): number {
  return shots.reduce((n, s) => n + (format === "original" ? (s.raw ? 1 : 0) : rawFiles(s).length), 0);
}

// Rough on purpose, and printed with "about": what a JPEG weighs depends on the
// picture. ~0.4 byte a pixel at quality 92, ~0.35 at the light one's 85; a 720p
// proxy at CRF 24 runs around 3 Mbit/s.
function estimateBytes(f: FileRef, as: FileFormat, sizes: DownloadSizes): number {
  if (as === "original") return f.file_size ?? 0;
  if (as === "mp4") return Math.round((f.duration_s ?? 0) * 375_000);
  const w = f.width ?? 7008;
  const h = f.height ?? 4672;
  if (as === "jpeg") return Math.round(w * h * 0.4);
  const scale = Math.min(1, sizes.light / Math.max(w, h));
  return Math.round(w * h * scale * scale * 0.35);
}

/** "about 2 minutes", for a wait the server cannot shorten. */
export function waitWords(seconds: number): string {
  if (seconds < 50) return `about ${Math.max(1, Math.round(seconds / 5) * 5)} seconds`;
  const min = Math.round(seconds / 60);
  if (min < 60) return `about ${Math.max(1, min)} minute${min > 1 ? "s" : ""}`;
  const h = Math.round(min / 6) / 10;
  return `about ${h} hour${h > 1 ? "s" : ""}`;
}
