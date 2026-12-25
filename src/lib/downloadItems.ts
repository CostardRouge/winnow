// The server half of a many-file download (lib/downloadPlan.ts is the pure one):
// the shots of a selection or a session, and the ZIP of a plan.
import { stat } from "node:fs/promises";
import path from "node:path";
import { NextResponse } from "next/server";
import { contentDisposition } from "./attachment";
import { config } from "./config";
import { many } from "./db";
import {
  isRawExt,
  MAX_DOWNLOAD_IDS,
  planDownload,
  SET_FORMATS,
  uniqueNames,
  type DownloadSizes,
  type FileRef,
  type SetFormat,
  type Shot,
} from "./downloadPlan";
import { fullJpeg, JPEG_SOURCE_COLUMNS, lightJpeg, type JpegSource } from "./jpegDownload";
import { getStorage } from "./storage";
import { createZipStream, type ZipEntry } from "./zip";

export type DownloadScope = { ids: number[] } | { sessionId: number };

export const downloadSizes = (): DownloadSizes => ({ light: config.proxySize, video: config.video.proxyHeight });

/** `?ids=1,2,3`, or the reason it cannot be read. */
export function parseIds(sp: URLSearchParams): number[] | string {
  const ids = [
    ...new Set(
      (sp.get("ids") ?? "")
        .split(",")
        .map((s) => Number.parseInt(s, 10))
        .filter((n) => Number.isFinite(n) && n > 0),
    ),
  ];
  if (ids.length === 0) return "ids is required";
  if (ids.length > MAX_DOWNLOAD_IDS) return `too many ids (max ${MAX_DOWNLOAD_IDS})`;
  return ids;
}

/** `?format=&raw=`. Without a format: every file of the scope as it is, what
 *  these routes answered before formats existed. */
export function parseSetOptions(sp: URLSearchParams): { format: SetFormat; raw: boolean } | string {
  const format = sp.get("format");
  if (format == null) return { format: "original", raw: true };
  if (!(SET_FORMATS as readonly string[]).includes(format)) return "unknown format";
  return { format: format as SetFormat, raw: sp.get("raw") === "1" };
}

type Row = FileRef &
  JpegSource & { group_id: number | null; group_kind: string | null; in_scope: boolean };
type Sidecar = { id: number; asset_id: number; filename: string; file_size: number | null; abs_path: string };

export type LoadedShots = { shots: Shot[]; assets: Map<number, Row>; sidecars: Map<number, Sidecar> };

export async function loadShots(scope: DownloadScope): Promise<LoadedShots> {
  const picked = "ids" in scope ? "a.id = ANY($1)" : "a.session_id = $1";
  const param = "ids" in scope ? scope.ids : scope.sessionId;
  // The picked files, plus the other side of each RAW pair they belong to: the
  // grid shows one tile per pair, so a selection holds one id of the two.
  const rows = await many<Row>(
    `WITH picked AS (
       SELECT a.id, a.group_id FROM assets a WHERE ${picked} AND a.deleted_at IS NULL
     )
     SELECT a.id, a.filename, a.media_type, a.file_size::float8 AS file_size,
            a.width, a.height, a.duration_s::float8 AS duration_s,
            a.proxy_key IS NOT NULL AS has_proxy,
            ${JPEG_SOURCE_COLUMNS},
            a.group_id, g.kind AS group_kind,
            EXISTS (SELECT 1 FROM picked p WHERE p.id = a.id) AS in_scope
       FROM assets a
       LEFT JOIN asset_groups g ON g.id = a.group_id
      WHERE a.deleted_at IS NULL
        AND (a.id IN (SELECT id FROM picked)
             OR (g.kind = 'raw_jpeg' AND a.group_id IN (SELECT group_id FROM picked)))
      ORDER BY a.captured_at NULLS LAST, a.id`,
    [param],
  );
  const sidecars = await many<Sidecar>(
    `SELECT id, asset_id, filename, file_size::float8 AS file_size, abs_path
       FROM asset_sidecars WHERE asset_id = ANY($1) ORDER BY filename, id`,
    [rows.filter((r) => r.in_scope).map((r) => r.id)],
  );
  return {
    shots: buildShots(rows, sidecars, "sessionId" in scope),
    assets: new Map(rows.map((r) => [r.id, r])),
    sidecars: new Map(sidecars.map((s) => [s.id, s])),
  };
}

const ref = (r: Row): FileRef => ({
  id: r.id,
  filename: r.filename,
  ext: r.ext,
  media_type: r.media_type,
  file_size: r.file_size,
  width: r.width,
  height: r.height,
  duration_s: r.duration_s,
  has_proxy: r.has_proxy,
});

/** Rows → one shot per pair, in the order given. In a whole session a pair's
 *  RAW is the checkbox's; in a selection a RAW picked by its own id stays. */
function buildShots(rows: Row[], sidecars: Sidecar[], wholeSession: boolean): Shot[] {
  const groups = new Map<string, Row[]>();
  for (const r of rows) {
    const key = r.group_id != null && r.group_kind ? `g${r.group_id}` : `a${r.id}`;
    groups.set(key, [...(groups.get(key) ?? []), r]);
  }
  const shots: Shot[] = [];
  for (const members of groups.values()) {
    const scoped = members.filter((m) => m.in_scope);
    const pair = members[0].group_kind === "raw_jpeg";
    const raw = pair ? members.find((m) => isRawExt(m.ext)) : undefined;
    // A Live Photo's still stands for the pair; its motion goes with originals.
    const view = members.find((m) => m !== raw && m.media_type === "photo") ?? members[0];
    const rawIsExtra = raw && view !== raw && (wholeSession || !raw.in_scope);
    const mine = new Set(scoped.map((m) => m.id));
    shots.push({
      originals: scoped.filter((m) => !(rawIsExtra && m === raw)).map(ref),
      raw: rawIsExtra ? ref(raw) : null,
      view: ref(view),
      sidecars: sidecars
        .filter((s) => mine.has(s.asset_id))
        .map((s) => ({ id: s.id, filename: s.filename, file_size: s.file_size })),
    });
  }
  return shots;
}

/** The plan streamed as one ZIP. A file that cannot be had — original gone from
 *  the NAS, a frame libheif refuses — is left out and NAMED in a text file at
 *  the end of the archive: failing the stream there would cost the whole
 *  download, and leaving it out silently would pass a part for the whole. */
export async function zipResponse(
  scope: DownloadScope,
  options: { format: SetFormat; raw: boolean },
  zipName: string,
): Promise<NextResponse | null> {
  const loaded = await loadShots(scope);
  const plan = planDownload(loaded.shots, options, downloadSizes());
  const name = uniqueNames();
  const missing: string[] = [];
  const entries: ZipEntry[] = [];

  for (const f of plan) {
    const asset = f.kind === "asset" ? loaded.assets.get(f.id) : undefined;
    if (asset && f.format === "mp4") {
      const storage = await getStorage();
      const key = asset.proxy_key as string;
      const info = await storage.stat(key);
      if (!info?.size) {
        missing.push(`${f.filename} — its MP4 is not there`);
        continue;
      }
      entries.push({
        name: name(f.filename),
        open: async () => {
          const s = await storage.getRange(key, 0, info.size - 1);
          if (!s) throw new Error(`${key} disappeared while it was being archived`);
          return s as unknown as AsyncIterable<Uint8Array>;
        },
      });
      continue;
    }
    const absPath = path.resolve(asset?.abs_path ?? loaded.sidecars.get(f.id)?.abs_path ?? "");
    // The light JPEG is made from the proxy, NAS or no NAS.
    if (asset && f.format === "light" && asset.proxy_key) {
      entries.push({ name: name(f.filename), load: () => attempt(() => lightJpeg(asset), f.filename, missing) });
      continue;
    }
    let mtime: Date;
    try {
      mtime = (await stat(absPath)).mtime;
    } catch {
      missing.push(`${f.filename} — the original is not reachable`);
      continue;
    }
    if (asset && (f.format === "jpeg" || f.format === "light")) {
      const make = f.format === "jpeg" ? fullJpeg : lightJpeg;
      entries.push({ name: name(f.filename), mtime, load: () => attempt(() => make(asset), f.filename, missing) });
    } else {
      entries.push({ name: name(f.filename), absPath, mtime });
    }
  }
  if (entries.length === 0) return null;

  entries.push({
    name: "_NOT INCLUDED.txt",
    load: async () =>
      missing.length
        ? Buffer.from(`${missing.length} file(s) could not be added to this archive:\r\n\r\n${missing.join("\r\n")}\r\n`)
        : null,
  });
  return new NextResponse(createZipStream(entries) as unknown as BodyInit, {
    headers: {
      "Content-Type": "application/zip",
      "Content-Disposition": contentDisposition(zipName),
      "Cache-Control": "private, max-age=0, must-revalidate",
    },
  });
}

async function attempt(make: () => Promise<Buffer>, filename: string, missing: string[]): Promise<Buffer | null> {
  try {
    return await make();
  } catch (err) {
    console.error(`download: ${filename} not converted:`, err);
    missing.push(`${filename} — the conversion failed`);
    return null;
  }
}
