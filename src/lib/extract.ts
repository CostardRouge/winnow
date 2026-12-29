// EXIF reading + extraction of the embedded preview (cf. §4 - THE critical point).
// We do not decode the RAW sensor: we extract the embedded JPEG preview. The one
// exception is a RAW that embeds none at all (see extractSourceJpeg).
import { exiftool, type Tags } from "exiftool-vendored";
import sharp from "sharp";
import { spawn } from "node:child_process";
import { existsSync } from "node:fs";
import { tmpdir } from "node:os";
import { mkdtemp, open, rm, stat } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { config, HEIC_EXTS, PHOTO_DIRECT_EXTS } from "./config";
import { readHeicOrientation, readOrientation } from "./orientation";
import {
  classifyCaptureTime,
  type CapturedAtSource,
  type ExifTimeLike,
} from "./captureZone";

export type Metadata = {
  captured_at: string | null;
  // How captured_at was read (migration 0046, lib/captureZone.ts): a zoned
  // instant ('exif'), a wall clock with no zone ('exif-wall', serialised with a
  // trailing Z so Postgres stores the wall clock as UTC regardless of the
  // session's TimeZone), or null when the file carries no usable date (the
  // indexer then falls back to the mtime and records 'file').
  captured_at_source: CapturedAtSource | null;
  // The offset the camera itself WROTE (OffsetTimeOriginal & co.), minutes
  // east of UTC — weak evidence: a camera left on its home zone abroad states
  // a wrong one, so any position-derived offset outranks it.
  exif_offset_min: number | null;
  camera_model: string | null;
  device: string | null;
  lens: string | null;
  iso: number | null;
  shutter: string | null;
  aperture: number | null;
  focal_length: number | null;
  // Mechanical shutter actuations at capture — Sony (and a few other makers)
  // stamp every frame with the body's counter in the MakerNotes. exiftool's
  // composite ShutterCount tag absorbs the per-model tag variants
  // (ShutterCount2/3…), so no per-brand handling here. Null wherever the maker
  // writes no such counter (phones, drones, video files).
  shutter_count: number | null;
  // Exposure bias in EV units (e.g. -0.67, +1.0) — exiftool's composite
  // ExposureCompensation, present on virtually every maker (Sony, iPhone, DJI
  // included). Read for every photo; used by lib/bursts.ts as the fallback
  // signal for telling an exposure-bracketed pile from a plain continuous run
  // when no explicit bracket tag is present.
  exposure_compensation: number | null;
  // Explicit "this frame is shot N of an AEB/bracket sequence" MakerNotes tag.
  // exiftool's composite BracketShotNumber absorbs the per-brand variants, the
  // same way ShutterCount does above. IMPORTANT: 0 is the maker's "not
  // bracketing" value, not "shot #0" — a plain photo from a body that stamps
  // this tag at all still reads 0, so a consumer must test `> 0`, never
  // `!= null` (cf. lib/bursts.ts). Null on any maker/mode that doesn't stamp
  // it (most phones, drones) — lib/bursts.ts then falls back to the
  // exposure_compensation spread.
  bracket_shot_number: number | null;
  gps: { lat: number; lon: number } | null;
  width: number | null;
  height: number | null;
  duration_s: number | null;
  // iPhone Live Photo link: Apple's Content Identifier (a UUID written on BOTH
  // the still and its companion .mov). Null for everything that isn't a Live
  // Photo member. Used by lib/pairing.ts to tie the pair at scan time.
  content_id: string | null;
  // DJI drone telemetry embedded in the still's own EXIF/XMP (drone-dji:*
  // tags) — no sidecar file involved, unlike the video .SRT flight log (cf.
  // lib/srt.ts). Null on every non-DJI photo. Gimbal orientation is the
  // camera's aim; altitude is relative to takeoff.
  gimbal_pitch: number | null;
  gimbal_yaw: number | null;
  gimbal_roll: number | null;
  relative_altitude: number | null;
  absolute_altitude: number | null;
};

function toIso(v: unknown): string | null {
  if (!v) return null;
  // ExifDateTime / ExifDate from exiftool-vendored expose toISOString(). When the
  // tag holds an unparseable value (e.g. a device with no real-time clock writes
  // the placeholder "0000:00:00 00:00:00"), the library hands back the raw string
  // instead, so we normalize/validate every candidate below.
  const anyV = v as { toISOString?: () => string; toString?: () => string };
  if (typeof anyV.toISOString === "function") {
    try {
      const iso = normalizeTimestamp(anyV.toISOString());
      if (iso) return iso;
    } catch {
      /* missing tz → fall back to the raw string form */
    }
  }
  return normalizeTimestamp(typeof v === "string" ? v : anyV.toString?.());
}

// Coerce an EXIF/ISO date candidate into a Postgres-acceptable timestamp, or
// null when it isn't a real instant. EXIF stores dates as "YYYY:MM:DD HH:MM:SS";
// Postgres rejects the colon date separators, and devices without a clock emit
// an all-zero placeholder that must never reach a TIMESTAMPTZ column.
function normalizeTimestamp(raw: string | null | undefined): string | null {
  if (!raw) return null;
  const s = raw.trim();
  if (!s) return null;
  // Reject zero/placeholder dates (year 0000, month 00 or day 00) up front.
  const m = s.match(/^(\d{4})[:-](\d{2})[:-](\d{2})/);
  if (m && (m[1] === "0000" || m[2] === "00" || m[3] === "00")) return null;
  // Rewrite EXIF colon date separators to ISO hyphens; already-ISO strings (with
  // hyphens, "T", or a zone offset) are left untouched.
  const iso = s.replace(/^(\d{4}):(\d{2}):(\d{2})([ T])/, "$1-$2-$3$4");
  // Final guard: drop anything that isn't a parseable instant.
  return Number.isFinite(Date.parse(iso)) ? iso : null;
}

function num(v: unknown): number | null {
  if (v == null) return null;
  if (typeof v === "number") return Number.isFinite(v) ? v : null;
  const m = String(v).match(/-?\d+(\.\d+)?/);
  return m ? Number.parseFloat(m[0]) : null;
}

// Counter tags are whole numbers by nature; a fractional or negative candidate
// is garbage, and Postgres would reject a float on an INTEGER column anyway.
function int(v: unknown): number | null {
  const n = num(v);
  return n != null && n >= 0 && Number.isInteger(n) ? n : null;
}

// Coerce an EXIF tag value into a clean display string, or null. exiftool-vendored
// normally hands back strings/numbers, but some tags arrive as a plain object —
// notably certain Sony lens fields on video files, which carry no usable
// LensModel. A bare `.toString()` on such a value yields the literal
// "[object Object]", and that placeholder was being stored as the lens and then
// surfaced as a junk chip in the filter sidebar. We accept strings and finite
// numbers, trust a *meaningful* custom toString() (e.g. an ExifDateTime), and
// otherwise drop the value rather than persist a placeholder.
function str(v: unknown): string | null {
  if (v == null) return null;
  if (typeof v === "string") return v.trim() || null;
  if (typeof v === "number") return Number.isFinite(v) ? String(v) : null;
  if (typeof v === "boolean") return null;
  // Object/array: String() uses any overridden toString (ExifDateTime, arrays…)
  // but falls back to "[object Object]" for plain objects — never store that.
  const s = String(v).trim();
  return !s || s.startsWith("[object ") ? null : s;
}

// The capture time and how it reads, from the first date tag that holds a
// real instant — the same precedence readMetadata has always used. Exported
// for lib/captureDays.ts, whose backfill re-reads only these tags.
export function readCaptureTime(t: Tags): {
  captured_at: string | null;
  captured_at_source: CapturedAtSource | null;
  exif_offset_min: number | null;
} {
  const candidates: unknown[] = [
    t.DateTimeOriginal,
    t.SubSecDateTimeOriginal,
    t.CreateDate,
    (t as any).MediaCreateDate,
  ];
  for (const v of candidates) {
    const iso = toIso(v);
    if (!iso) continue;
    if (v && typeof v === "object" && "hasZone" in (v as object)) {
      const c = classifyCaptureTime(v as ExifTimeLike, (t as any).tzSource);
      return {
        // A wall clock is pinned to UTC explicitly: its date IS the local date.
        captured_at:
          c.source === "exif-wall" && !/[zZ]|[+-]\d{2}:?\d{2}$/.test(iso) ? `${iso}Z` : iso,
        captured_at_source: c.source,
        exif_offset_min: c.exifOffsetMin,
      };
    }
    // An unparsed string that normalizeTimestamp still accepted: zoned only if
    // it spells an offset itself.
    const zoned = /[zZ]|[+-]\d{2}:?\d{2}$/.test(iso);
    return {
      captured_at: zoned ? iso : `${iso.replace(" ", "T")}Z`,
      captured_at_source: zoned ? "exif" : "exif-wall",
      exif_offset_min: null,
    };
  }
  return { captured_at: null, captured_at_source: null, exif_offset_min: null };
}

/**
 * Re-read only a file's capture time (the Dates & places backfill). `-fast`
 * skips the trailers exiftool would scan for, nothing else. Never `-fast2`:
 * it also stops at a QuickTime file's `mdat` atom, and a camera writes its
 * MP4/MOV with the `moov` — where CreateDate lives — AFTER the media data,
 * so every Sony, DJI and iPhone clip read as "no date in the file".
 */
export async function readCaptureTimeFromFile(absPath: string) {
  const fast = readCaptureTime(await exiftool.read(absPath, { readArgs: ["-fast"] }));
  if (fast.captured_at) return fast;
  // No date where -fast looks: read the whole file, as the indexer does,
  // before calling it dateless — a file is rarely without a date, so this
  // second read costs little.
  return readCaptureTime(await exiftool.read(absPath));
}

export async function readMetadata(absPath: string): Promise<Metadata> {
  const t: Tags = await exiftool.read(absPath);
  const make = str(t.Make) ?? "";
  const model = str(t.Model) ?? "";
  const device = [make, model].filter(Boolean).join(" ") || null;

  let gps: { lat: number; lon: number } | null = null;
  const lat = num(t.GPSLatitude);
  const lon = num(t.GPSLongitude);
  if (lat != null && lon != null) gps = { lat, lon };

  const capture = readCaptureTime(t);

  return {
    captured_at: capture.captured_at,
    captured_at_source: capture.captured_at_source,
    exif_offset_min: capture.exif_offset_min,
    camera_model: model || null,
    device,
    // Try each lens tag in turn, coercing every candidate to a clean string so an
    // empty/object-valued LensModel falls through to LensID / Lens instead of
    // winning the `??` and poisoning the value.
    lens:
      str(t.LensModel) ?? str((t as any).LensID) ?? str((t as any).Lens),
    iso: num(t.ISO),
    shutter: str(t.ShutterSpeed) ?? str(t.ExposureTime),
    aperture: num(t.FNumber ?? (t as any).Aperture),
    focal_length: num(t.FocalLength),
    shutter_count: int((t as any).ShutterCount),
    exposure_compensation: num(t.ExposureCompensation),
    bracket_shot_number: int((t as any).BracketShotNumber),
    gps,
    width: num(t.ImageWidth ?? (t as any).ExifImageWidth),
    height: num(t.ImageHeight ?? (t as any).ExifImageHeight),
    duration_s: num((t as any).Duration ?? (t as any).MediaDuration),
    // Apple writes the Live-Photo UUID as `ContentIdentifier` on the still
    // (MakerNotes) and the .mov (QuickTime); `MediaGroupUUID` is the legacy
    // spelling seen on some stills. Either side of the pair carries the same
    // value, which is exactly what lets lib/pairing.ts match them.
    content_id:
      str((t as any).ContentIdentifier) ?? str((t as any).MediaGroupUUID),
    // DJI writes these under its drone-dji XMP namespace; exiftool-vendored
    // flattens the group away, so they read as plain tag names. Undefined
    // (→ null) on every non-DJI file.
    gimbal_pitch: num((t as any).GimbalPitchDegree),
    gimbal_yaw: num((t as any).GimbalYawDegree),
    gimbal_roll: num((t as any).GimbalRollDegree),
    relative_altitude: num((t as any).RelativeAltitude),
    absolute_altitude: num((t as any).AbsoluteAltitude),
  };
}

// Just the shutter odometer of one file — the shutter-backfill script re-reads
// a handful of recent frames per body without paying for full re-indexing.
export async function readShutterCount(absPath: string): Promise<number | null> {
  const t: Tags = await exiftool.read(absPath);
  return int((t as any).ShutterCount);
}

/**
 * Returns the path of a JPEG usable by sharp to generate the derivatives,
 * a possible temporary directory to clean up, and the EXIF orientation (1-8) of
 * the original.
 *
 *  - Directly readable formats (JPEG/PNG/TIFF/WebP/AVIF): we return
 *    the original (sharp handles it, `orientation` not needed).
 *  - HEIF/HEVC stills (.heic/.heif/.hif): sharp's prebuilt libvips ships the
 *    AVIF decoder but NOT the HEVC one. We prefer the embedded JPEG preview when
 *    the file carries a full-size one, and otherwise decode the real pixels with
 *    libheif (heic-decode, out of process + serialized) to a temp JPEG. A Sony
 *    A7C II .hif carries none — an 8 KB EXIF thumbnail only, measured on the
 *    instance 2026-10-14 — so every one takes the decode: 4.4 s there, of which
 *    1.4 s was heic-convert's pure-JS JPEG encoder, now sharp's.
 *    libheif applies the container transform (irot/imir) on its own, so for that
 *    decode path we only carry the EXIF orientation when the file has no such
 *    transform (cf. readHeicOrientation) - re-applying it otherwise rotates twice.
 *  - RAW: we extract the embedded JPEG preview (JpgFromRaw, otherwise PreviewImage,
 *    otherwise ThumbnailImage) - near-instant extraction, zero demosaicing.
 *    This preview often does NOT carry the Orientation tag: so we return
 *    the orientation read on the RAW so the worker can reapply it. A RAW with
 *    no embedded image at all is demosaiced at half size by LibRaw's
 *    `dcraw_emu`, out-of-process and serialized — the last resort, not a path.
 *  - Whatever the extension says, a file whose bytes are a JPEG/PNG/WebP goes
 *    straight to sharp (an edit exported as JPEG under a `.HEIC` name).
 */
export async function extractSourceJpeg(
  absPath: string,
  ext: string,
): Promise<{
  jpegPath: string;
  cleanupDir: string | null;
  orientation?: number;
}> {
  const e = ext.toLowerCase();

  // Raster formats sharp decodes natively (JPEG/PNG/TIFF/WebP/AVIF): pass through.
  if (PHOTO_DIRECT_EXTS.has(e) && !HEIC_EXTS.has(e)) {
    return { jpegPath: absPath, cleanupDir: null };
  }

  // An extension that lies: Apple Photos / Photomator write an edit's rendition
  // (`IMG_E….HEIC`) as a plain JPEG under the original's extension, and libheif
  // then refuses it as "not a HEIC image". The bytes decide, not the name.
  if (await isDirectRaster(absPath)) {
    return { jpegPath: absPath, cleanupDir: null };
  }

  // HEIF/HEVC stills. Two-tier strategy, both isolated from the rest of the
  // worker. The embedded preview is its own JPEG (untouched by libheif), so it
  // carries the EXIF orientation as RAW previews do; the libheif decode path,
  // however, gets pixels libheif already oriented from the container transform.
  if (HEIC_EXTS.has(e)) {
    const { exif, containerRotated } = await readHeicOrientation(absPath);
    const dir = await mkdtemp(path.join(tmpdir(), "winnow-"));
    try {
      // 1) A full-size embedded preview is ideal: instant, no pixel decode at
      //    all. A Sony A7C II .hif does NOT ship one (measured): an 8 KB EXIF
      //    thumbnail is all exiftool finds, so step 2 is its normal path.
      const preview = await extractEmbeddedPreview(absPath, dir);
      if (preview && (await longestEdge(preview)) >= config.proxySize) {
        return { jpegPath: preview, cleanupDir: dir, orientation: exif };
      }
      // 2) Otherwise decode the real pixels with libheif. libheif applies the
      //    container transform (irot/imir) itself and ignores EXIF, so we only
      //    re-apply the EXIF orientation when the file carries no container
      //    transform — otherwise the worker would rotate the pixels a 2nd time.
      try {
        const dest = path.join(dir, "decoded.jpg");
        await decodeHeicToJpegFile(absPath, dest);
        const orientation = containerRotated ? undefined : exif;
        return { jpegPath: dest, cleanupDir: dir, orientation };
      } catch (decodeErr) {
        // …and if even that fails, a smaller embedded preview still beats no
        // thumbnail at all.
        if (preview)
          return { jpegPath: preview, cleanupDir: dir, orientation: exif };
        throw decodeErr;
      }
    } catch (err) {
      await rm(dir, { recursive: true, force: true });
      throw new Error(
        `HEIF decode failed for ${absPath}: ${(err as Error).message}`,
      );
    }
  }

  // RAW: the embedded preview usually loses the Orientation tag, so we read it
  // on the RAW and let the worker re-apply it.
  const orientation = await readOrientation(absPath);
  const dir = await mkdtemp(path.join(tmpdir(), "winnow-"));
  const preview = await extractEmbeddedPreview(absPath, dir);
  if (preview) return { jpegPath: preview, cleanupDir: dir, orientation };

  // No embedded image at all — the one case where we do decode the sensor.
  // Adobe's iOS camera SDK (Project Indigo, Lightroom's camera: XMP says
  // `cr_sdk (iOS)`) writes iPhone DNGs whose only IFDs are the raw CFA and a
  // semantic mask, so the cheap path above has nothing to copy. LibRaw already
  // applies the orientation, hence none is handed back to the worker.
  try {
    const dest = path.join(dir, "demosaic.tiff");
    await demosaicRaw(absPath, dest);
    return { jpegPath: dest, cleanupDir: dir };
  } catch (err) {
    await rm(dir, { recursive: true, force: true });
    throw new Error(
      `No extractable preview from ${absPath}, and the RAW decode failed: ${(err as Error).message}`,
    );
  }
}

// Leading bytes of the rasters sharp decodes natively. TIFF is left out on
// purpose: DNG, ARW, NEF… are TIFF containers too, and must take the RAW path.
// Exported for the tests.
export function sniffDirectRaster(head: Buffer): "jpeg" | "png" | "webp" | null {
  if (head.length >= 3 && head[0] === 0xff && head[1] === 0xd8 && head[2] === 0xff)
    return "jpeg";
  if (head.length >= 8 && head.subarray(0, 8).equals(PNG_MAGIC)) return "png";
  if (
    head.length >= 12 &&
    head.toString("latin1", 0, 4) === "RIFF" &&
    head.toString("latin1", 8, 12) === "WEBP"
  )
    return "webp";
  return null;
}
const PNG_MAGIC = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

// Twelve bytes of a file the worker is about to read in full anyway.
async function isDirectRaster(absPath: string): Promise<boolean> {
  const fh = await open(absPath, "r");
  try {
    const head = Buffer.alloc(12);
    const { bytesRead } = await fh.read(head, 0, 12, 0);
    return sniffDirectRaster(head.subarray(0, bytesRead)) != null;
  } finally {
    await fh.close();
  }
}

// dcraw_emu arguments for a preview-sized render: half-size (a 2×2 bin, no
// interpolation, so it costs ~0.5 s on a 12 MP iPhone DNG and the result still
// covers PROXY_SIZE), the camera's white balance, sRGB, an 8-bit TIFF sharp
// reads. `baselineEv` is the DNG's BaselineExposure (+ BaselineExposureOffset):
// the brightening the file asks every renderer to apply and that LibRaw
// ignores — without it an iPhone DNG lands about 1¼ stop darker than macOS
// shows it. Exported for the tests.
export function demosaicArgs(src: string, dest: string, baselineEv: number): string[] {
  const args = ["-w", "-h", "-o", "1", "-T"];
  if (Math.abs(baselineEv) >= 0.05) {
    // LibRaw's exposure shift is linear and bounded to [0.25, 8] (−2…+3 EV);
    // 0.8 keeps most of the highlights a positive shift would clip.
    const shift = Math.min(8, Math.max(0.25, 2 ** baselineEv));
    args.push("-aexpo", shift.toFixed(3), "0.8");
  }
  return [...args, "-Z", dest, src];
}

const DEMOSAIC_TIMEOUT_MS = 120_000;

// Serialized like the HEIF decode: a 60 MP sensor at half size is still a few
// hundred MB in the child, and it counts against the worker's memory limit.
let rawGate: Promise<unknown> = Promise.resolve();
function demosaicRaw(absPath: string, destPath: string): Promise<void> {
  const run = rawGate.then(() => demosaicChild(absPath, destPath));
  rawGate = run.then(
    () => undefined,
    () => undefined,
  );
  return run;
}

async function demosaicChild(absPath: string, destPath: string): Promise<void> {
  const tags = await exiftool.read(absPath, ["-n"]).catch(() => ({}) as Tags);
  const ev =
    (num((tags as any).BaselineExposure) ?? 0) +
    (num((tags as any).BaselineExposureOffset) ?? 0);
  await new Promise<void>((resolve, reject) => {
    const child = spawn("dcraw_emu", demosaicArgs(absPath, destPath, ev), {
      stdio: ["ignore", "ignore", "pipe"],
    });
    let stderr = "";
    child.stderr.on("data", (d) => {
      stderr = (stderr + d.toString()).slice(-2000);
    });
    const timer = setTimeout(() => child.kill("SIGKILL"), DEMOSAIC_TIMEOUT_MS);
    timer.unref();
    child.on("error", (err: NodeJS.ErrnoException) => {
      clearTimeout(timer);
      reject(
        err.code === "ENOENT"
          ? new Error("dcraw_emu not found - rebuild the worker image (libraw-bin, see Dockerfile)")
          : err,
      );
    });
    child.on("close", (code, signal) => {
      clearTimeout(timer);
      if (code === 0) resolve();
      else if (signal === "SIGKILL")
        reject(new Error(`dcraw_emu timed out after ${DEMOSAIC_TIMEOUT_MS} ms`));
      else reject(new Error(`dcraw_emu code ${code}: ${stderr.trim()}`));
    });
  });
}

// Extract the largest embedded JPEG preview an asset carries (RAW JpgFromRaw,
// otherwise PreviewImage, otherwise ThumbnailImage) into `dir`. Returns the
// written path, or null when the file embeds no usable preview. Near-instant:
// exiftool copies the already-encoded JPEG bytes out — it never demosaics or
// re-decodes the image.
async function extractEmbeddedPreview(
  absPath: string,
  dir: string,
): Promise<string | null> {
  const dest = path.join(dir, "preview.jpg");
  const attempts: Array<() => Promise<void>> = [
    () => exiftool.extractJpgFromRaw(absPath, dest),
    () => exiftool.extractPreview(absPath, dest),
    () => exiftool.extractThumbnail(absPath, dest),
  ];
  for (const attempt of attempts) {
    try {
      await attempt();
      const s = await stat(dest);
      if (s.size > 0) return dest;
    } catch {
      /* try the next tag */
    }
  }
  return null;
}

// Longest edge (px) of a JPEG on disk, or 0 when it can't be read. Used to
// decide whether an embedded HEIF preview is big enough to skip the full decode.
async function longestEdge(jpegPath: string): Promise<number> {
  try {
    const { width = 0, height = 0 } = await sharp(jpegPath).metadata();
    return Math.max(width ?? 0, height ?? 0);
  } catch {
    return 0;
  }
}

// The decoder script, run by the worker (tsx, from the sources) and by the web
// process (a JPEG download, lib/jpegDownload.ts), whose copy of this module is
// bundled under .next/ where nothing sits beside it. The image ships the
// sources either way, and both processes start at the project root. No
// `new URL("…", import.meta.url)`: the bundler takes that exact form for a
// static asset and the build crashes collecting it.
function heicDecoder(): string {
  const beside = path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "scripts", "heicDecode.ts");
  return existsSync(beside) ? beside : path.join(process.cwd(), "src", "scripts", "heicDecode.ts");
}

// Full libheif decode of a HEIF/HEVC still to a JPEG file on disk. The decoder is:
//   - out-of-process: heic-decode pulls in a libheif WASM bundle whose linear
//     heap only ever GROWS (never returned to the OS), and libheif-js leaks
//     decoder handles across conversions — so decoding it in the long-lived
//     worker walks RSS up into multiple GB and never releases it. We run each
//     decode in a throwaway child (src/scripts/heicDecode.ts) whose whole
//     address space — WASM heap included — the OS reclaims the moment it exits.
//     This also keeps any load hiccup or hard crash inside libheif a per-asset
//     error instead of taking down extract.ts and the whole worker.
//   - serialized: a 33–61 MP HEIF decodes to a full width*height*4 RGBA bitmap
//     (130–245 MB) before sharp encodes it, so several at once can exhaust
//     memory even across processes. We cap it to one in-flight decode regardless
//     of DERIVATIVE_CONCURRENCY; the cheap preview path is never gated.
//   - file-out: the child writes the JPEG directly to `destPath`, so the decoded
//     bytes never transit the worker's heap.
let heicGate: Promise<unknown> = Promise.resolve();
function decodeHeicToJpegFile(absPath: string, destPath: string): Promise<void> {
  const run = heicGate.then(() => decodeHeicChild(absPath, destPath));
  // Keep the gate chained even when a decode throws, without leaking rejections.
  // decodeHeicChild ALWAYS settles (the child's `close` event always fires, and a
  // hung child is killed by the timeout below), so this chain can never stall —
  // one bad file can't jam the gate for every later HEIF.
  heicGate = run.then(
    () => undefined,
    () => undefined,
  );
  return run;
}

// One decode, run strictly one-at-a-time (serialized by heicGate) in a throwaway
// child process. Running it out-of-process is what subsumes libheif's two real
// failure modes that previously needed in-process guard rails:
//   1. a normal heic-decode rejection, and
//   2. an ASYNCHRONOUS throw from inside the WASM ("RangeError: offset is out of
//      bounds" on a malformed HEIF) that escapes the await — in-process this left
//      the decode dangling and jammed the serialized gate for every later HEIF.
// Both now just fail (or crash) the child, whose `close` event ALWAYS fires, so
// the gate is freed and the asset falls back to its embedded preview. The only
// remaining hang mode is a child that neither throws nor exits (libheif spinning):
// HEIC_DECODE_TIMEOUT_MS backstops it — we SIGKILL the child and the OS reclaims
// its whole wedged address space, WASM heap included. 0 disables the time cap.
function decodeHeicChild(absPath: string, destPath: string): Promise<void> {
  return new Promise<void>((resolve, reject) => {
    // `node --import tsx` registers the tsx loader in the child (ESM loaders
    // aren't inherited across spawns); tsx is a runtime dependency, present both
    // in dev and in the production image.
    const child = spawn(
      process.execPath,
      [
        "--import",
        "tsx",
        heicDecoder(),
        absPath,
        destPath,
        // The child encodes with sharp: the same libvips thread budget as the
        // worker's own sharp (derivatives.ts), not one thread per core.
        String(config.sharpConcurrency),
      ],
      { stdio: ["ignore", "ignore", "pipe"] },
    );
    let stderr = "";
    let settled = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const finish = (action: () => void): void => {
      if (settled) return;
      settled = true;
      if (timer) clearTimeout(timer);
      action();
    };
    child.stderr.on("data", (d) => {
      stderr += d.toString();
      if (stderr.length > 4000) stderr = stderr.slice(-4000);
    });
    child.on("error", (err) => finish(() => reject(err)));
    child.on("close", (code) =>
      finish(() =>
        code === 0
          ? resolve()
          : reject(
              new Error(`heic decode failed (code ${code}): ${stderr.trim()}`),
            ),
      ),
    );
    const timeoutMs = config.heicDecodeTimeoutMs;
    if (timeoutMs > 0) {
      timer = setTimeout(() => {
        child.kill("SIGKILL");
        finish(() =>
          reject(new Error(`HEIF decode timed out after ${timeoutMs} ms`)),
        );
      }, timeoutMs);
      timer.unref();
    }
  });
}

export async function closeExiftool(): Promise<void> {
  await exiftool.end();
}
