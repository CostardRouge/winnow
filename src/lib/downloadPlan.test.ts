// What a download offers and what it holds (lib/downloadPlan.ts): the one plan
// the menu, the dialog and the ZIP routes read. Pure: no database, no file.
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  assetDownloads,
  planDownload,
  rawExtras,
  uniqueNames,
  waitWords,
  type DownloadRow,
  type FileRef,
  type Shot,
} from "./downloadPlan";

const hif: DownloadRow = {
  id: 1,
  filename: "DSC1.HIF",
  ext: ".hif",
  media_type: "photo",
  width: 7008,
  height: 4672,
  proxy_key: "proxy/1.webp",
};
const paired: DownloadRow = {
  ...hif,
  group_kind: "raw_jpeg",
  companion_id: 2,
  companion_ext: ".arw",
  companion_filename: "DSC1.ARW",
};
const brief = (row: DownloadRow) => assetDownloads(row).map((e) => `${e.key} ${e.href} ${e.filename}`);

test("a HIF beside its RAW offers two JPEGs, then the files as they are", () => {
  assert.deepEqual(brief(paired), [
    "jpeg /api/assets/1/download?format=jpeg DSC1.jpg",
    "light /api/assets/1/download?format=light DSC1.jpg",
    "original /api/assets/1/download DSC1.HIF",
    "raw /api/assets/2/download DSC1.ARW",
  ]);
  const [jpeg, light, original] = assetDownloads(paired);
  assert.match(jpeg.hint, /^33 MP/);
  assert.ok(jpeg.seconds && !light.seconds, "only the full-size one is announced as a wait");
  assert.ok(original.sep);
});

test("a JPG is never converted, and a RAW alone promises no pixel count", () => {
  assert.deepEqual(
    assetDownloads({ ...hif, filename: "a.JPG", ext: ".jpg" }).map((e) => e.key),
    ["light", "original"],
  );
  const raw = assetDownloads({ ...hif, filename: "DSC1.ARW", ext: ".arw" });
  assert.deepEqual(raw.map((e) => e.key), ["jpeg", "light", "raw"]);
  assert.ok(!/MP/.test(raw[0].hint));
});

test("the RAW side of a pair still makes its JPEG from the HIF", () => {
  const fromRaw = assetDownloads({
    ...hif,
    id: 2,
    filename: "DSC1.ARW",
    ext: ".arw",
    group_kind: "raw_jpeg",
    companion_id: 1,
    companion_ext: ".hif",
    companion_filename: "DSC1.HIF",
  });
  assert.equal(fromRaw[0].href, "/api/assets/1/download?format=jpeg");
  assert.equal(fromRaw.at(-1)?.href, "/api/assets/2/download");
});

test("a clip offers its MP4 only once it exists, under a name of its own", () => {
  const clip: DownloadRow = { id: 5, filename: "C0012.MP4", ext: ".mp4", media_type: "video", proxy_key: "proxy/5.mp4" };
  assert.deepEqual(brief(clip), [
    "mp4 /api/assets/5/download?format=mp4 C0012_720p.mp4",
    "original /api/assets/5/download C0012.MP4",
  ]);
  assert.deepEqual(assetDownloads({ ...clip, proxy_key: null }).map((e) => [e.key, !!e.sep]), [["original", false]]);
});

const file = (id: number, filename: string, more: Partial<FileRef> = {}): FileRef => ({
  id,
  filename,
  ext: filename.slice(filename.lastIndexOf(".")).toLowerCase(),
  media_type: /\.(mp4|mov)$/i.test(filename) ? "video" : "photo",
  file_size: 1000,
  width: 7008,
  height: 4672,
  duration_s: 10,
  has_proxy: true,
  ...more,
});
const pair: Shot = { originals: [file(1, "DSC1.HIF")], raw: file(2, "DSC1.ARW"), view: file(1, "DSC1.HIF"), sidecars: [] };
const clip: Shot = {
  originals: [file(5, "C0012.MP4")],
  raw: null,
  view: file(5, "C0012.MP4"),
  sidecars: [{ id: 9, filename: "C0012M01.XML", file_size: 10 }],
};
const names = (shots: Shot[], o: Parameters<typeof planDownload>[1]) => planDownload(shots, o).map((f) => f.filename);

test("a set in JPEG carries one JPEG per shot, clips as MP4, no sidecar", () => {
  assert.deepEqual(names([pair, clip], { format: "jpeg", raw: false }), ["DSC1.jpg", "C0012_720p.mp4"]);
  assert.deepEqual(names([pair, clip], { format: "light", raw: true }), ["DSC1.jpg", "DSC1.ARW", "C0012_720p.mp4"]);
});

test("a clip without a proxy leaves as itself rather than going missing", () => {
  const bare = { ...clip, view: file(5, "C0012.MP4", { has_proxy: false }) };
  assert.deepEqual(names([bare], { format: "jpeg", raw: false }), ["C0012.MP4"]);
});

test("originals leave the RAW out unless it is asked for, and take the sidecars", () => {
  assert.deepEqual(names([pair, clip], { format: "original", raw: false }), ["DSC1.HIF", "C0012.MP4", "C0012M01.XML"]);
  assert.deepEqual(names([pair], { format: "original", raw: true }), ["DSC1.HIF", "DSC1.ARW"]);
});

test("a RAW picked for itself counts as an extra under JPEG, not under originals", () => {
  const lone: Shot = { originals: [file(3, "DSC3.ARW")], raw: null, view: file(3, "DSC3.ARW"), sidecars: [] };
  assert.equal(rawExtras([pair, lone], "jpeg"), 2);
  assert.equal(rawExtras([pair, lone], "original"), 1);
  assert.deepEqual(names([lone], { format: "original", raw: true }), ["DSC3.ARW"]);
});

test("the same file never goes out twice", () => {
  assert.deepEqual(names([pair, pair], { format: "jpeg", raw: true }), ["DSC1.jpg", "DSC1.ARW"]);
});

test("two files of one name are told apart, whatever their case", () => {
  const name = uniqueNames();
  assert.deepEqual([name("a.JPG"), name("a.jpg"), name("a.jpg")], ["a.JPG", "a (2).jpg", "a (3).jpg"]);
});

test("a wait is said in the unit a person counts in", () => {
  assert.equal(waitWords(4), "about 5 seconds");
  assert.equal(waitWords(70), "about 1 minute");
  assert.equal(waitWords(108), "about 2 minutes");
  assert.equal(waitWords(5400), "about 1.5 hours");
});
