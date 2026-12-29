// Which extensions are what. Apart from lib/config.ts (server-only: it holds the
// credentials) so a client component can tell a RAW from a HIF too — the download
// menu names its formats from the row it already has (lib/downloadPlan.ts).

// Recognized extensions. Culling is always done on lightweight proxies.
export const PHOTO_RAW_EXTS = new Set([
  ".arw", // Sony A7C II
  ".dng", // drone DJI / iPhone ProRAW
  ".cr2",
  ".cr3",
  ".nef",
  ".raf",
  ".rw2",
  ".orf",
]);

// HEIF/HEVC stills: iPhone (.heic/.heif), Sony A7C II / Canon (.hif).
// sharp's prebuilt libvips ships the AVIF decoder but NOT the HEVC one, so these
// are decoded via libheif (heic-decode, src/scripts/heicDecode.ts) before sharp
// builds the derivatives.
export const HEIC_EXTS = new Set([".heic", ".heif", ".hif"]);

export const PHOTO_DIRECT_EXTS = new Set([
  ".jpg",
  ".jpeg",
  ".png",
  ".tif",
  ".tiff",
  ".webp",
  ".avif", // AV1-in-HEIF: decoded natively by sharp's libvips
  ".heic", // iPhone
  ".heif",
  ".hif", // Sony A7C II / Canon HEIF
]);

export const VIDEO_EXTS = new Set([
  ".mp4",
  ".mov",
  ".m4v",
  ".avi",
  ".mkv",
]);
