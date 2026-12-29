// The JPEGs a download makes on demand, for a computer that opens neither a HIF
// nor a RAW (GET /api/assets/:id/download?format=jpeg|light, and the ZIPs).
//
//   full size — the pixels extractSourceJpeg already knows how to reach: the
//               libheif decode of a HIF (4–5 s for 33 MP on the instance), the
//               JPEG a RAW embeds, one encode for a TIFF/WebP. When that source
//               IS a JPEG its bytes are kept: the orientation is written as a
//               tag instead of rotating, so nothing is compressed twice.
//   light     — the culling proxy re-encoded: no read of the original at all.
//
// Nothing is cached: it is a one-off, and a full-size copy of a library would
// weigh as much as the library. The original is only ever READ — every tag is
// written on a file of our own in a temp folder.
import sharp from "sharp";
import { copyFile, mkdtemp, open, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { exiftool } from "exiftool-vendored";
import { config } from "./config";
import { extractSourceJpeg, sniffDirectRaster } from "./extract";
import { localWallMs } from "./captureCorrectionTypes";
import { getStorage } from "./storage";

export type JpegSource = {
  abs_path: string;
  ext: string;
  proxy_key: string | null;
  /** Epoch ms of the capture, and how it reads (migrations 0046, 0061). */
  captured_ms: number | null;
  captured_at_source: string | null;
  capture_offset_min: number | null;
  capture_shift_s: number | null;
};

/** The columns above, for a query over `assets a`. */
export const JPEG_SOURCE_COLUMNS = `a.abs_path, a.ext, a.proxy_key,
  (extract(epoch FROM a.captured_at) * 1000)::float8 AS captured_ms,
  a.captured_at_source, a.capture_offset_min, a.capture_shift_s`;

// One at a time in the web process: a decoded 33 MP frame is ~130 MB, and a
// session's ZIP must not take the cores a grid needs. A single photo asked for
// while a ZIP converts waits for one frame, not for the archive. Held on
// globalThis: Next may give each route its own copy of a module.
const held = globalThis as { __winnowJpegGate?: Promise<unknown> };
function oneAtATime<T>(work: () => Promise<T>): Promise<T> {
  const run = (held.__winnowJpegGate ?? Promise.resolve()).then(work);
  held.__winnowJpegGate = run.then(
    () => undefined,
    () => undefined,
  );
  return run;
}

export function fullJpeg(src: JpegSource): Promise<Buffer> {
  return oneAtATime(() => convert(src));
}

async function convert(src: JpegSource): Promise<Buffer> {
  const source = await extractSourceJpeg(src.abs_path, src.ext);
  const dir = await mkdtemp(path.join(tmpdir(), "winnow-jpeg-"));
  try {
    const out = path.join(dir, "out.jpg");
    let orientation = 1;
    if (await isJpeg(source.jpegPath)) {
      const own = (await sharp(source.jpegPath).metadata()).orientation;
      orientation = own ?? source.orientation ?? 1;
      await copyFile(source.jpegPath, out);
    } else {
      sharp.concurrency(config.sharpConcurrency);
      await sharp(source.jpegPath, { failOn: "none" })
        .rotate()
        .flatten({ background: "#ffffff" })
        .keepIccProfile()
        .jpeg({ quality: 92, chromaSubsampling: "4:4:4" })
        .toFile(out);
    }
    await copyTags(src, out, orientation);
    return await readFile(out);
  } finally {
    await rm(dir, { recursive: true, force: true });
    if (source.cleanupDir) await rm(source.cleanupDir, { recursive: true, force: true });
  }
}

export async function lightJpeg(src: JpegSource): Promise<Buffer> {
  const proxy = src.proxy_key ? await (await getStorage()).get(src.proxy_key) : null;
  // No proxy yet (still in the queue, or failed): made from the file itself.
  const input = proxy ?? (await fullJpeg(src));
  const wall = wallClock(src);
  let img = sharp(input, { failOn: "none" })
    .rotate()
    .resize(config.proxySize, config.proxySize, { fit: "inside", withoutEnlargement: true })
    .flatten({ background: "#ffffff" })
    .jpeg({ quality: 85 });
  // The date is what files a photo on the other side; the proxy carries none.
  if (wall) img = img.withExif({ IFD2: { DateTimeOriginal: wall } });
  return img.toBuffer();
}

async function isJpeg(file: string): Promise<boolean> {
  const fh = await open(file, "r");
  try {
    const head = Buffer.alloc(12);
    const { bytesRead } = await fh.read(head, 0, 12, 0);
    return sniffDirectRaster(head.subarray(0, bytesRead)) === "jpeg";
  } finally {
    await fh.close();
  }
}

/** The capture's local wall clock in EXIF's spelling, null when Winnow only has
 *  the file's modification time to go by. */
function wallClock(src: JpegSource): string | null {
  if (src.captured_ms == null || !src.captured_at_source || src.captured_at_source === "file") return null;
  const iso = new Date(localWallMs(src.captured_ms, src.captured_at_source, src.capture_offset_min)).toISOString();
  return `${iso.slice(0, 10).replaceAll("-", ":")} ${iso.slice(11, 19)}`;
}

// Camera, lens, exposure, date, position and the colour profile, from the
// original — the decoders hand back bare pixels, and an iPhone's Display P3
// read without its profile looks dull. A clock corrected in Winnow replaces the
// camera's. A photo without its tags still beats no photo: a failure is logged.
async function copyTags(src: JpegSource, out: string, orientation: number): Promise<void> {
  const wall = src.capture_shift_s ? wallClock(src) : null;
  try {
    await exiftool.write(out, {}, {
      writeArgs: [
        "-TagsFromFile",
        src.abs_path,
        "-EXIF:all",
        "-ICC_Profile",
        "--MakerNotes",
        "--ThumbnailImage",
        "--PreviewImage",
        "-overwrite_original",
      ],
    });
    // On its own: in one call the copied Orientation would win over this one.
    await exiftool.write(
      out,
      { "Orientation#": orientation, ...(wall ? { DateTimeOriginal: wall } : {}) } as never,
      { writeArgs: ["-overwrite_original"] },
    );
  } catch (err) {
    console.warn(`JPEG download: tags not copied from ${src.abs_path}:`, (err as Error).message);
  }
}
