// GET /api/assets/:id/download → downloads the indexed original (abs_path) as an
// attachment. Works for any asset, including those with no derivative yet
// (Pipeline "Pending"): when an item can't be previewed, you can still pull the
// real file to inspect it locally. This (like the export copy) reads the large
// original back over the network, so it's an explicit, on-demand action only.
//
// ?format= answers another form of the same media, for a computer that opens
// neither a HIF nor a RAW: `jpeg` (full size, converted while you wait), `light`
// (a small JPEG from the culling proxy) and `mp4` (a clip's ready-made proxy).
// What each one is made of: lib/jpegDownload.ts.
import { NextResponse } from "next/server";
import { createReadStream } from "node:fs";
import { stat } from "node:fs/promises";
import { Readable } from "node:stream";
import { one } from "@/lib/db";
import { badRequest, notFound, serverError } from "@/lib/api";
import { contentDisposition } from "@/lib/attachment";
import { downloadSizes } from "@/lib/downloadItems";
import { downloadName, FILE_FORMATS, type FileFormat } from "@/lib/downloadPlan";
import { fullJpeg, JPEG_SOURCE_COLUMNS, lightJpeg, type JpegSource } from "@/lib/jpegDownload";
import { getStorage } from "@/lib/storage";

// File streamed from disk: never pre-rendered/cached at build time.
export const dynamic = "force-dynamic";

export async function GET(
  req: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  try {
    const { id } = await params;
    const assetId = Number.parseInt(id, 10);
    if (!Number.isFinite(assetId)) return badRequest("invalid id");

    const format = (new URL(req.url).searchParams.get("format") ?? "original") as FileFormat;
    if (!FILE_FORMATS.includes(format)) return badRequest("unknown format");

    const row = await one<JpegSource & { filename: string; media_type: string }>(
      `SELECT a.filename, a.media_type, ${JPEG_SOURCE_COLUMNS} FROM assets a WHERE a.id = $1`,
      [assetId],
    );
    if (!row) return notFound("Asset not found");
    const headers = {
      "Content-Disposition": contentDisposition(downloadName(row.filename, format, downloadSizes())),
      "Cache-Control": "private, max-age=0, must-revalidate",
    };

    if (format === "mp4") {
      const storage = await getStorage();
      const info = row.media_type === "video" && row.proxy_key ? await storage.stat(row.proxy_key) : null;
      const body = info?.size ? await storage.getRange(row.proxy_key!, 0, info.size - 1) : null;
      if (!body) return notFound("This clip has no MP4 yet");
      return new NextResponse(body as unknown as BodyInit, {
        headers: { ...headers, "Content-Type": "video/mp4", "Content-Length": String(info!.size) },
      });
    }
    if (format === "jpeg" || format === "light") {
      if (row.media_type !== "photo") return badRequest("a clip has no JPEG");
      if (format === "jpeg" || !row.proxy_key) {
        const there = await stat(row.abs_path).then(() => true, () => false);
        if (!there) return notFound("Original file is not reachable");
      }
      const jpeg = await (format === "jpeg" ? fullJpeg(row) : lightJpeg(row));
      return new NextResponse(jpeg as unknown as BodyInit, {
        headers: { ...headers, "Content-Type": "image/jpeg", "Content-Length": String(jpeg.length) },
      });
    }

    let size: number;
    try {
      size = (await stat(row.abs_path)).size;
    } catch {
      return notFound("Original file is not reachable");
    }

    const stream = Readable.toWeb(
      createReadStream(row.abs_path),
    ) as ReadableStream<Uint8Array>;
    return new NextResponse(stream as unknown as BodyInit, {
      headers: {
        ...headers,
        "Content-Type": "application/octet-stream",
        "Content-Length": String(size),
      },
    });
  } catch (err) {
    return serverError(err);
  }
}
