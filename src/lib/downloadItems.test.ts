// The JPEG a computer without HIF or RAW gets, and the ZIPs that carry it, on
// real files: the original is only read, the date, camera and orientation
// survive, a file that cannot be had is named in the archive.
import { after, before, test } from "node:test";
import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { copyFile, mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";
import sharp from "sharp";
import { skipWithoutDb, testDatabaseUrl, useTestDatabase } from "../test/db";

const run = promisify(execFile);
const fixtures = path.join(path.dirname(fileURLToPath(import.meta.url)), "../test/fixtures");
const dir = await mkdtemp(path.join(os.tmpdir(), "winnow-download-test-"));
const derivatives = path.join(dir, "derivatives");
process.env.STORAGE_DISK_PATH = derivatives;
useTestDatabase({ STORAGE_DISK_PATH: derivatives });

const { fullJpeg, lightJpeg } = await import("./jpegDownload");
const { exiftool } = await import("exiftool-vendored");
const { zipResponse, loadShots } = await import("./downloadItems");
const { planDownload } = await import("./downloadPlan");
const { one, pool, q } = await import("./db");

const source = (abs_path: string, more = {}) => ({
  abs_path,
  ext: path.extname(abs_path).toLowerCase(),
  proxy_key: null,
  captured_ms: null,
  captured_at_source: null,
  capture_offset_min: null,
  capture_shift_s: null,
  ...more,
});

let sessionId = 0;
let rootId = 0;
const ids: Record<string, number> = {};

before(async () => {
  await mkdir(path.join(derivatives, "proxy"), { recursive: true });
  await copyFile(path.join(fixtures, "sony-like-10bit-422.hif"), path.join(dir, "DSC1.HIF"));
  if (!testDatabaseUrl) return;
  await writeFile(path.join(dir, "DSC1.ARW"), "raw bytes");
  await writeFile(path.join(dir, "C1.MP4"), "clip bytes");
  await writeFile(path.join(derivatives, "proxy/clip.mp4"), "proxy bytes");
  const root = await one<{ id: number }>(
    "INSERT INTO roots (path, kind) VALUES ($1, 'source') RETURNING id",
    [dir],
  );
  rootId = root!.id;
  const s = await one<{ id: number }>(
    "INSERT INTO sessions (name, source_path, root_id) VALUES ('download test', $1, $2) RETURNING id",
    [dir, rootId],
  );
  sessionId = s!.id;
  const g = await one<{ id: number }>("INSERT INTO asset_groups (session_id, kind) VALUES ($1, 'raw_jpeg') RETURNING id", [sessionId]);
  const add = async (name: string, more: { group?: number; role?: string; proxy?: string; type?: string } = {}) => {
    const r = await one<{ id: number }>(
      `INSERT INTO assets (session_id, abs_path, rel_path, filename, ext, media_type, file_size, group_id, group_role, proxy_key)
       VALUES ($1, $2, $3, $3, $4, $5, 9, $6, $7, $8) RETURNING id`,
      [sessionId, path.join(dir, name), name, path.extname(name).toLowerCase(), more.type ?? "photo", more.group ?? null, more.role ?? null, more.proxy ?? null],
    );
    ids[name] = r!.id;
  };
  await add("DSC1.HIF", { group: g!.id, role: "primary" });
  await add("DSC1.ARW", { group: g!.id, role: "companion" });
  await add("C1.MP4", { type: "video", proxy: "proxy/clip.mp4" });
  await add("GONE.HIF");
});

after(async () => {
  if (testDatabaseUrl) {
    await q("DELETE FROM sessions WHERE id = $1", [sessionId]);
    await q("DELETE FROM roots WHERE id = $1", [rootId]);
    await pool.end();
  }
  await exiftool.end();
  await rm(dir, { recursive: true, force: true });
});

test("a HIF becomes a full-size JPEG and is left untouched", async () => {
  const file = path.join(dir, "DSC1.HIF");
  const bytes = await readFile(file);
  const meta = await sharp(await fullJpeg(source(file))).metadata();
  assert.deepEqual([meta.format, meta.width, meta.height], ["jpeg", 96, 64]);
  assert.ok((await readFile(file)).equals(bytes));
});

test("a JPEG source keeps its pixels and says its own orientation and date", async () => {
  // A phone's edit: JPEG bytes under a .HEIC name, turned by its EXIF tag.
  const file = path.join(dir, "IMG_E1.HEIC");
  const made = path.join(dir, "made.jpg");
  await sharp({ create: { width: 60, height: 40, channels: 3, background: "#a33" } }).jpeg().toFile(made);
  await exiftool.write(
    made,
    { Make: "Apple", DateTimeOriginal: "2026:12:20 10:11:12", "Orientation#": 6 } as never,
    { writeArgs: ["-overwrite_original"] },
  );
  await copyFile(made, file);
  const bytes = await readFile(file);

  const read = async (jpeg: Buffer) => {
    const out = path.join(dir, "read.jpg");
    await writeFile(out, jpeg);
    const t = await exiftool.read(out, ["-n"]);
    return { make: t.Make, date: String(t.DateTimeOriginal), orientation: t.Orientation, width: t.ImageWidth };
  };
  assert.deepEqual(await read(await fullJpeg(source(file))), {
    make: "Apple",
    date: "2026-12-20T10:11:12",
    orientation: 6,
    width: 60,
  });
  assert.ok((await readFile(file)).equals(bytes), "no tag is ever written on the original");

  // A clock corrected in Winnow is the date the JPEG leaves with.
  const shifted = source(file, {
    captured_ms: Date.UTC(2026, 11, 20, 12, 11, 12),
    captured_at_source: "exif",
    capture_offset_min: 60,
    capture_shift_s: 7200,
  });
  assert.equal((await read(await fullJpeg(shifted))).date, "2026-12-20T13:11:12");
});

test("the light JPEG is made from the proxy, the original being out of reach", async () => {
  await sharp({ create: { width: 300, height: 200, channels: 3, background: "#3a3" } })
    .webp()
    .toFile(path.join(derivatives, "proxy/p.webp"));
  const meta = await sharp(await lightJpeg(source("/nowhere/DSC9.HIF", { proxy_key: "proxy/p.webp" }))).metadata();
  assert.deepEqual([meta.format, meta.width], ["jpeg", 300]);
});

const unzip = await run("unzip", ["-v"]).then(() => true, () => false);
const skipZip = skipWithoutDb || (unzip ? false : "unzip not installed");

async function archive(options: Parameters<typeof zipResponse>[1], scope: Parameters<typeof zipResponse>[0]) {
  const res = await zipResponse(scope, options, "t.zip");
  assert.ok(res);
  const zip = path.join(dir, "t.zip");
  await writeFile(zip, Buffer.from(await res.arrayBuffer()));
  assert.match((await run("unzip", ["-t", zip])).stdout, /No errors detected/);
  const list = (await run("unzip", ["-Z1", zip])).stdout.trim().split("\n");
  return { zip, list };
}

test("a session in JPEG: the RAW stays behind, a missing file is named", { skip: skipZip }, async () => {
  const { zip, list } = await archive({ format: "jpeg", raw: false }, { sessionId });
  assert.deepEqual(list.sort(), ["C1_720p.mp4", "DSC1.jpg", "_NOT INCLUDED.txt"].sort());
  assert.match((await run("unzip", ["-p", zip, "_NOT INCLUDED.txt"])).stdout, /GONE\.jpg — the original is not reachable/);
  assert.equal((await run("unzip", ["-p", zip, "C1_720p.mp4"])).stdout, "proxy bytes");
});

test("a selected tile brings its RAW only when asked", { skip: skipZip }, async () => {
  const scope = { ids: [ids["DSC1.HIF"], ids["C1.MP4"]] };
  assert.deepEqual((await archive({ format: "original", raw: false }, scope)).list.sort(), ["C1.MP4", "DSC1.HIF"]);
  assert.deepEqual((await archive({ format: "original", raw: true }, scope)).list.sort(), ["C1.MP4", "DSC1.ARW", "DSC1.HIF"]);
});

test("a RAW picked by its own id is an original of the selection", { skip: skipWithoutDb }, async () => {
  const { shots } = await loadShots({ ids: [ids["DSC1.ARW"]] });
  assert.deepEqual(planDownload(shots, { format: "original", raw: false }).map((f) => f.filename), ["DSC1.ARW"]);
  assert.deepEqual(planDownload(shots, { format: "jpeg", raw: false }).map((f) => f.id), [ids["DSC1.HIF"]]);
});
