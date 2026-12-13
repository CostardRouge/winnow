// Central configuration, validated from the environment at startup.
// All state and computation live on the Optiplex; the NAS is only a read-only source.
//
// The whole environment is parsed ONCE, here, through a Zod schema that
// fail-fasts: a missing/garbled/incoherent variable (a typo'd STORAGE_DRIVER,
// a non-numeric concurrency, s3 selected without credentials…) crashes the
// process at boot with a precise message, instead of silently degrading in
// production. Every consumer keeps reading the same `config` object below.

import { z } from "zod";

// --- Env coercion helpers -------------------------------------------------
// Each returns a Zod schema that reads ONE raw env string (or undefined) and
// produces a typed value. Unlike a bare `process.env.X ?? default`, a value
// that is present but invalid is a hard error, not a silent fallback.

const blankToUndefined = (v: unknown) =>
  typeof v === "string" && v.trim() === "" ? undefined : v;

// Non-empty string, trimmed; falls back to `def` when unset/blank.
function strEnv(def: string) {
  return z
    .string()
    .optional()
    .transform((raw) => {
      const v = raw?.trim();
      return v ? v : def;
    });
}

// Integer within an optional [min, max] range; a non-integer or out-of-range
// value fails instead of silently reverting to `def`.
function intEnv(def: number, range: { min?: number; max?: number } = {}) {
  const { min, max } = range;
  return z
    .string()
    .optional()
    .transform((raw, ctx) => {
      const v = raw?.trim();
      if (!v) return def;
      const n = Number(v);
      if (!Number.isInteger(n)) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          message: `must be an integer (got "${raw}")`,
        });
        return z.NEVER;
      }
      if (min !== undefined && n < min) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          message: `must be >= ${min} (got ${n})`,
        });
        return z.NEVER;
      }
      if (max !== undefined && n > max) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          message: `must be <= ${max} (got ${n})`,
        });
        return z.NEVER;
      }
      return n;
    });
}

// Like intEnv but accepts a real number (e.g. a 1.5 s gap); a non-numeric or
// out-of-range value fails instead of silently reverting to `def`.
function numEnv(def: number, range: { min?: number; max?: number } = {}) {
  const { min, max } = range;
  return z
    .string()
    .optional()
    .transform((raw, ctx) => {
      const v = raw?.trim();
      if (!v) return def;
      const n = Number(v);
      if (!Number.isFinite(n)) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          message: `must be a number (got "${raw}")`,
        });
        return z.NEVER;
      }
      if (min !== undefined && n < min) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          message: `must be >= ${min} (got ${n})`,
        });
        return z.NEVER;
      }
      if (max !== undefined && n > max) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          message: `must be <= ${max} (got ${n})`,
        });
        return z.NEVER;
      }
      return n;
    });
}

// Boolean from the usual truthy/falsy spellings; anything else fails (whereas
// the old `=== "true"` quietly turned every typo into `false`).
function boolEnv(def: boolean) {
  return z
    .string()
    .optional()
    .transform((raw, ctx) => {
      const v = raw?.trim().toLowerCase();
      if (!v) return def;
      if (["true", "1", "yes", "on"].includes(v)) return true;
      if (["false", "0", "no", "off"].includes(v)) return false;
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: `must be a boolean (true/false), got "${raw}"`,
      });
      return z.NEVER;
    });
}

// Paths separated by comma or colon → cleaned array. Allows multiple folders
// (e.g. several final zones). Falls back to `def` when unset/blank/empty.
function listEnv(def: string[]) {
  return z
    .string()
    .optional()
    .transform((raw) => {
      if (raw === undefined) return def;
      const items = raw
        .split(/[,:]/)
        .map((s) => s.trim())
        .filter(Boolean);
      return items.length ? items : def;
    });
}

// One enum value (blank → default); a value outside the set is reported with
// the list of accepted values.
function enumEnv<const T extends readonly [string, ...string[]]>(
  values: T,
  def: T[number],
) {
  return z.preprocess(blankToUndefined, z.enum(values).default(def));
}

// Absolute http(s) base URL, trailing slashes stripped; falls back to `def`
// when unset/blank. Consumers build requests as fetch(`${base}/path`), and a
// scheme-less value only explodes at JOB time ("Failed to parse URL from
// host/predict", one error per asset) — this catches it at boot instead.
// `forbid` rejects a base whose path already ends in the segment the client
// appends itself (e.g. /predict), which would otherwise double up and surface
// only as a per-asset HTTP 404.
function urlEnv(def: string, forbid?: { suffix: string; hint: string }) {
  return z
    .string()
    .optional()
    .transform((raw, ctx) => {
      const v = (raw?.trim() || def).replace(/\/+$/, "");
      let url: URL;
      try {
        url = new URL(v);
      } catch {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          message: `must be an absolute URL including the scheme, e.g. "http://host:3003" (got "${raw}")`,
        });
        return z.NEVER;
      }
      // new URL("host:3003") "succeeds" with protocol "host:" — so an explicit
      // scheme allowlist, not just parseability.
      if (url.protocol !== "http:" && url.protocol !== "https:") {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          message: `must start with http:// or https:// (got "${raw}")`,
        });
        return z.NEVER;
      }
      if (forbid && url.pathname.replace(/\/+$/, "").endsWith(forbid.suffix)) {
        ctx.addIssue({ code: z.ZodIssueCode.custom, message: forbid.hint });
        return z.NEVER;
      }
      return v;
    });
}

// Comma/whitespace-separated list of exact origins (`https://host[:port]`).
// NOT listEnv: that one also splits on ":", which every origin contains. A
// value that is present but not an origin fails at boot — a typo here would
// otherwise silently leave a trusted client app locked out.
function originListEnv() {
  return z
    .string()
    .optional()
    .transform((raw, ctx) => {
      const items = (raw ?? "")
        .split(/[,\s]+/)
        .map((s) => s.trim().toLowerCase().replace(/\/+$/, ""))
        .filter(Boolean);
      for (const item of items) {
        if (!/^https?:\/\/[a-z0-9.-]+(?::\d+)?$/.test(item)) {
          ctx.addIssue({
            code: z.ZodIssueCode.custom,
            message: `"${item}" is not an origin (expected scheme://host[:port], no path)`,
          });
          return z.NEVER;
        }
      }
      return items;
    });
}

// An OPTIONAL absolute http(s) URL: empty means "not configured" (""), anything
// else must parse, or boot fails — a typo would otherwise hide a feature with
// no word said. urlEnv cannot do this: it always falls back to a default.
// A path is allowed (a client app may be served under a deploy base); a query
// or a fragment is not, since the caller appends its own `#…`.
function optionalUrlEnv() {
  return z
    .string()
    .optional()
    .transform((raw, ctx) => {
      const v = (raw ?? "").trim().replace(/\/+$/, "");
      if (!v) return "";
      let url: URL;
      try {
        url = new URL(v);
      } catch {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          message: `must be an absolute URL including the scheme, e.g. "https://atelier.example.org" (got "${raw}")`,
        });
        return z.NEVER;
      }
      if ((url.protocol !== "http:" && url.protocol !== "https:") || url.search || url.hash) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          message: `must be an http(s) address with no query and no fragment (got "${raw}")`,
        });
        return z.NEVER;
      }
      return v;
    });
}

// --- The schema: one entry per recognized environment variable ------------

// Exported for its tests (config.test.ts); everything else reads `config`.
export const EnvSchema = z
  .object({
    DATABASE_URL: strEnv("postgres://winnow:winnow@localhost:5432/winnow"),
    // Per-PROCESS connection cap: the app and the worker each open their own
    // pool, so Postgres sees up to 2× this. Size it against the sum of the
    // worker concurrencies (each active job may hold a connection).
    DB_POOL_MAX: intEnv(10, { min: 1, max: 100 }),
    REDIS_URL: strEnv("redis://localhost:6379"),

    // Where the `backup` sidecar's pg_dump files land, as seen from THIS
    // container (compose mounts the host dir read-only into the app). The
    // Settings › Database page lists/serves them from here; when the dir isn't
    // mounted the page just says so — nothing else depends on it.
    BACKUPS_DIR: strEnv("/backups"),

    // --- Derivative storage -----------------------------------------------
    // "disk" driver (MVP) or "s3" (MinIO later). The interface is identical
    // on the code side: we manipulate keys, read/write bytes, sign URLs.
    STORAGE_DRIVER: enumEnv(["disk", "s3"], "disk"),
    STORAGE_DISK_PATH: strEnv("/data/derivatives"),
    S3_ENDPOINT: strEnv("http://localhost:9000"),
    S3_REGION: strEnv("us-east-1"),
    S3_BUCKET: strEnv("winnow"),
    S3_ACCESS_KEY: strEnv("minioadmin"),
    S3_SECRET_KEY: strEnv("minioadmin"),
    S3_FORCE_PATH_STYLE: boolEnv(true),

    // Directory where the "RAW copy for Capture One" export drops the originals.
    EXPORT_DIR: strEnv("/data/exports"),

    // --- Immich push (export target `immich`) -----------------------------
    // The other end of the winnowing: once a session is culled, the keepers are
    // pushed to the Immich library that already serves the phone/browsing side
    // (the NAS "final" folders above are its output). Winnow stays the darkroom,
    // Immich stays the archive — so this uploads COPIES through Immich's public
    // REST API and never writes into its storage or its database.
    //
    // Disabled by default: it needs a server and an API key (Immich → Account
    // Settings → API Keys). Unlike ML_BASE_URL (an internal, unversioned
    // endpoint), this is the documented, versioned API — upgrades are safe.
    IMMICH_ENABLED: boolEnv(false),
    // Server root, WITHOUT the /api suffix (the client appends it).
    IMMICH_BASE_URL: urlEnv("http://immich-server:2283", {
      suffix: "/api",
      hint: "must be the Immich server root WITHOUT the /api suffix (the client appends it)",
    }),
    // Sent as `x-api-key`. Required when IMMICH_ENABLED (cf. superRefine).
    IMMICH_API_KEY: strEnv(""),
    // Where the pushed media land:
    //   job   — one album per export, named after the export job (default);
    //   fixed — always the same album (IMMICH_ALBUM_NAME);
    //   none  — upload to the timeline only, no album.
    // An album is reused when one of that name already exists.
    IMMICH_ALBUM_MODE: enumEnv(["job", "fixed", "none"], "job"),
    IMMICH_ALBUM_NAME: strEnv("Winnow"),
    // SHA-1 pre-check (POST /assets/bulk-upload-check) before uploading: Immich
    // dedups by checksum anyway, but asking first means a re-pushed export sends
    // no bytes at all. Costs one full read of each file, so it pays off over the
    // network and can be turned off when Winnow and Immich share a disk.
    IMMICH_PRECHECK: boolEnv(true),
    // Generous: a 60 MB RAW over a slow uplink. Applies per HTTP call.
    IMMICH_TIMEOUT_MS: intEnv(300000, { min: 1000 }),

    // --- Trusted client apps (CORS) ---------------------------------------
    // Browser apps allowed to call the API cross-origin WITH the session cookie
    // — today Atelier (`https://atelier.steeve.website`), the editing half of
    // the stack, served from a sibling subdomain. Exact origins only, never a
    // pattern: with credentials the browser refuses a wildcard, and a subdomain
    // wildcard would hand the cookie to anything under the site. Empty (the
    // default) = no cross-origin access at all. See lib/cors.ts.
    CORS_ALLOWED_ORIGINS: originListEnv(),

    // --- Open in Atelier (hand-offs, docs/ATELIER-HANDOFF.md) -------------
    // Where "Open in Atelier…" sends people: Atelier's address, e.g.
    // `https://atelier.steeve.website`. Empty (the default) hides the verb
    // everywhere. Not the same fact as CORS_ALLOWED_ORIGINS — this says where
    // to SEND a person, that one who may CALL back — and the dialog says so
    // when this origin is missing from that list.
    ATELIER_URL: optionalUrlEnv(),
    // Whether a hand-off tells Atelier the session's full folder path on the
    // NAS (`session.path`), for its local-files mode. Off by default: the
    // folder's NAME always travels; the path is the one argument that
    // describes the box (the brief's H5).
    ATELIER_SHARE_PATH: boolEnv(false),

    // --- Sésame (the portfolio's sign-in, OpenID Connect) ------------------
    // A second door beside the password: "Sign in with Sésame" on /login,
    // once an account has linked its Sésame identity (account menu → Link
    // Sésame). The three together or none (cf. superRefine); empty = the
    // button is not shown. Sésame says WHO; the role stays Winnow's.
    // SESAME_ISSUER: https://auth.steeve.website — SESAME_CLIENT_ID: winnow.
    SESAME_ISSUER: strEnv(""),
    SESAME_CLIENT_ID: strEnv(""),
    SESAME_CLIENT_SECRET: strEnv(""),
    // This instance as an API of Sésame's: its own origin, exactly as Sésame's
    // RESOURCES declares it (`winnow=https://winnow.steeve.website`). Set, a
    // client app signed in with Sésame (Atelier) trades the access token Sésame
    // made for this origin for an ordinary session (lib/sesameToken.ts,
    // api/auth/sesame/exchange). Empty = that door does not exist (404).
    SESAME_RESOURCE: strEnv(""),
    // The password door: the form on /login and POST /api/auth/login. false =
    // Sésame is the only way in (the house's pattern A, Sésame's
    // docs/sign-in-button.md): /login goes straight to Sésame, the form is gone
    // and the route answers 403. Accounts keep their passwords, so true again
    // (the day Sésame is down) restores the door as it was. Refused at boot
    // without Sésame (cf. superRefine): nobody could sign in. Not this door, so
    // they stay: the first-run setup form, the invitation and reset links.
    PASSWORD_LOGIN_ENABLED: boolEnv(true),

    // --- Folder picker (Volumes "Add folder") -----------------------------
    // Base directories the server-side folder picker is allowed to browse. The
    // configured volume dirs (incoming/finals/export) are always added on top,
    // so this is really "where else can I browse" — defaults to the NAS mount.
    // Containment to these roots is what stops the picker from ever exposing
    // the OS (/etc, /usr, …) or letting "/" be registered by hand.
    BROWSE_ROOTS: listEnv(["/nas"]),

    // --- Ingest / import --------------------------------------------------
    // All feeders (web upload, SMB drop, device FTP, card offload) converge to
    // the inbox; the import worker verifies (hash), deduplicates, files into
    // the incoming (NAS archive) per a template, then the indexer takes over.
    INBOX_DIR: strEnv("/data/inbox"),
    // Permanent destination of the imported originals (NAS "incoming" zone).
    INCOMING_DIR: strEnv("/nas/incoming"),
    // NAS "final" folders (Immich output): indexed for viewing (thumbnails)
    // but never culled/exported. List → multi-folder possible.
    FINALS_DIRS: listEnv([]),
    IMPORT_CONCURRENCY: intEnv(1, { min: 1 }),
    // Watches the inbox and enqueues an import when files arrive (SMB/FTP).
    WATCH_INBOX: boolEnv(true),

    // --- Video (derivatives via ffmpeg) -----------------------------------
    // Poster (thumbnail) + playable H.264 mp4 proxy for culling. Hardware
    // acceleration is OPTIONAL: by default "none" (software libx264, works
    // everywhere); set VIDEO_HWACCEL=vaapi once /dev/dri is shared with the
    // container (automatic software fallback if hardware encoding fails).
    VIDEO_PROXY_HEIGHT: intEnv(720, { min: 1 }),
    VIDEO_PROXY_CRF: intEnv(24, { min: 0, max: 63 }),
    VIDEO_HWACCEL: enumEnv(["none", "vaapi"], "none"),
    VIDEO_VAAPI_DEVICE: strEnv("/dev/dri/renderD128"),

    // --- Bounded concurrency to spare the full HDD of the NAS -------------
    SCAN_CONCURRENCY: intEnv(1, { min: 1 }),
    DERIVATIVE_CONCURRENCY: intEnv(3, { min: 1 }),
    EXPORT_CONCURRENCY: intEnv(2, { min: 1 }),
    PURGE_CONCURRENCY: intEnv(1, { min: 1 }),

    // libvips threads PER sharp operation. Defaults to the CPU count, which —
    // multiplied by DERIVATIVE_CONCURRENCY jobs each decoding a large RAW
    // preview — spins up dozens of native threads, and under glibc each carries
    // its own malloc arena that fragments and pins RSS. We already bound
    // parallelism at the job level, so 1 thread per op keeps memory flat without
    // hurting throughput. Raise it only if derivative latency matters more than RAM.
    SHARP_CONCURRENCY: intEnv(1, { min: 1 }),

    // --- Purge (reclaim space) -------------------------------------------
    // The end of the "winnowing": soft-delete is the recycle bin (recoverable),
    // purge physically removes the trashed originals + their derivatives to free
    // the NAS. Irreversible → always gated by a UI confirmation. Set
    // PURGE_ENABLED=false to disable the action entirely (the route returns 403).
    // Note: only paths mounted read/write can actually be freed; rejects living
    // on a read-only mount surface a per-file error and stay in the trash.
    PURGE_ENABLED: boolEnv(true),

    // --- Burst / bracket stacks (culling grid) ---------------------------
    // Group N distinct frames shot in one quick run (rafale / AEB bracket) into
    // one collapsible "pile" the grid can cull as a unit (cf. lib/bursts.ts).
    // A new pile starts when the gap to the previous frame exceeds
    // BURST_GAP_SECONDS or the device changes; a run of >= BURST_MIN_FRAMES
    // becomes a stack (shorter runs stay standalone).
    BURST_GAP_SECONDS: numEnv(1.5, { min: 0 }),
    BURST_MIN_FRAMES: intEnv(3, { min: 2 }),
    // A pile is classified 'bracket' (vs plain 'action' continuous shooting)
    // when either an explicit maker bracket tag is present on a member frame,
    // or — the fallback that also catches iPhone/DJI bracket sequences, which
    // don't stamp that tag — its frames' exposure compensation (EV) spreads by
    // more than this. Keeps metering/rounding noise from flipping an ordinary
    // action burst (cf. lib/bursts.ts).
    BURST_BRACKET_EV_EPSILON: numEnv(0.05, { min: 0 }),

    // Derivative sizes (cf. §4: grid thumbnail + cull proxy).
    THUMB_SIZE: intEnv(400, { min: 1 }),
    PROXY_SIZE: intEnv(2048, { min: 1 }),
    THUMB_QUALITY: intEnv(70, { min: 1, max: 100 }),
    PROXY_QUALITY: intEnv(80, { min: 1, max: 100 }),

    // --- Reverse geocoding (GPS → place names) ---------------------------
    // Resolves the place names (country / région / département / city, plus a
    // tourist POI on demand) behind the coordinates we already index. Off its own
    // BullMQ queue + worker (cf. lib/geocode.ts). The runtime knobs — precision
    // (cell size) and hourly rate — live in app_settings so they're tunable
    // without a redeploy; only the provider endpoint/identity is env-level.
    //
    // Default provider is the OpenStreetMap Nominatim PUBLIC instance: free and
    // rich, but ~1 req/s and no bulk. Point GEOCODE_BASE_URL at a self-hosted
    // Nominatim or a compatible service (LocationIQ, Photon) for heavier use — no
    // code change. GEOCODE_USER_AGENT is REQUIRED by Nominatim's usage policy.
    GEOCODE_ENABLED: boolEnv(true),
    GEOCODE_PROVIDER: enumEnv(["nominatim"], "nominatim"),
    GEOCODE_BASE_URL: urlEnv("https://nominatim.openstreetmap.org"),
    GEOCODE_USER_AGENT: strEnv("winnow/0.1 (self-hosted media manager)"),
    // Optional Nominatim etiquette: an email appended to each request so the
    // operator can reach you before rate-limiting. Blank → omitted.
    GEOCODE_EMAIL: strEnv(""),
    // accept-language for the returned names. Blank → the provider's default
    // (local/native names, e.g. "France", "Bretagne"). Set "en"/"fr"/… to force one.
    GEOCODE_LANGUAGE: strEnv(""),
    // Serialized by default (the public Nominatim is single-flight anyway). The
    // per-hour rate (app_settings) is what actually paces it.
    GEOCODE_CONCURRENCY: intEnv(1, { min: 1 }),
    GEOCODE_TIMEOUT_MS: intEnv(15000, { min: 1000 }),

    // --- ML analysis (faces + OCR via a self-hosted container) -----------
    // Sends each media's existing derivative (photo proxy / video poster) to an
    // immich-machine-learning container over HTTP and stores the detected faces
    // + the text read in the image (cf. lib/ml.ts). Off its own BullMQ queue +
    // worker; the hourly rate lives in app_settings (mlPerHour) so the 80k-media
    // backfill can be paced live from the Pipeline page without a redeploy.
    //
    // Disabled by default: there is no public endpoint to fall back to — point
    // ML_BASE_URL at the container you already run (Immich's ML sidecar) and
    // flip ML_ENABLED=true. The API is Immich-internal and unversioned: pin the
    // container image tag and re-check after upgrading it.
    ML_ENABLED: boolEnv(false),
    ML_PROVIDER: enumEnv(["immich"], "immich"),
    // The container's BASE URL, scheme included — the client appends /predict
    // itself, so a value already ending in /predict would call
    // /predict/predict and 404 on every asset (both rejected at boot here).
    ML_BASE_URL: urlEnv("http://immich-machine-learning:3003", {
      suffix: "/predict",
      hint: "must be the machine-learning container's base URL, WITHOUT the /predict suffix (the client appends it)",
    }),
    // Face detection/recognition (InsightFace). buffalo_l is Immich's default;
    // the container downloads the model on first use.
    ML_FACES_ENABLED: boolEnv(true),
    ML_FACE_MODEL: strEnv("buffalo_l"),
    ML_FACE_MIN_SCORE: numEnv(0.7, { min: 0, max: 1 }),
    // People clustering (cf. lib/people.ts): a face joins the person whose
    // running-mean embedding it is most cosine-similar to, when that similarity
    // reaches this threshold — otherwise it founds a new person. 0.5 mirrors
    // Immich's default recognition distance. MIN_FACES is a pure display
    // threshold: unnamed persons with fewer faces hide behind "Show all".
    ML_PERSON_MIN_SIMILARITY: numEnv(0.5, { min: 0, max: 1 }),
    ML_PERSON_MIN_FACES: intEnv(3, { min: 1 }),
    // OCR (text in images) needs immich-machine-learning >= v2.2.0 (RapidOCR /
    // PP-OCRv5). Set false against an older container so the whole job doesn't fail.
    ML_OCR_ENABLED: boolEnv(true),
    ML_OCR_MODEL: strEnv("PP-OCRv5_mobile"),
    ML_OCR_MIN_SCORE: numEnv(0.8, { min: 0, max: 1 }),
    // CLIP semantic search (natural-language queries, cf. lib/ml.ts + /api/search).
    // The SAME /predict call also returns a CLIP *visual* embedding of the
    // derivative (stored in asset_clip); at search time the query text is
    // embedded by the same model's textual head and ranked by cosine distance.
    // The visual and textual heads must be the SAME model, so this one name drives
    // both. ViT-B-32__openai = 512-dim, CPU-friendly, a valid Immich model; a
    // SigLIP model is more accurate but larger. Needs pgvector (see migration 0030).
    ML_CLIP_ENABLED: boolEnv(true),
    ML_CLIP_MODEL: strEnv("ViT-B-32__openai"),
    // Serialized by default: the container queues requests without backpressure,
    // so a small in-flight count is what protects a CPU-only box. The per-hour
    // rate (app_settings) is what actually paces the backfill.
    ML_CONCURRENCY: intEnv(1, { min: 1 }),
    // Generous: the FIRST request after container start/idle pays the model
    // download+load (can take minutes on first ever use).
    ML_TIMEOUT_MS: intEnv(120000, { min: 1000 }),

    // --- HEIF/HEVC decode (libheif) --------------------------------------
    // A malformed HEIF can make libheif throw ASYNCHRONOUSLY from inside its
    // WASM (seen in the wild: "RangeError: offset is out of bounds" on a timer
    // callback) — the throw escapes the await, so heic-decode's promise never
    // settles. Decodes are serialized through a single gate, so one dangling
    // decode would jam EVERY later HEIF forever. We bound each decode: past this
    // many ms it is abandoned (the asset falls back to its embedded preview, or
    // is marked 'error') and the gate is freed. 0 disables the time cap (the
    // async-throw guard still frees the gate). Generous by default so a slow
    // 60 MP decode on a busy box is never cut short.
    HEIC_DECODE_TIMEOUT_MS: intEnv(120000, { min: 0 }),
  })
  .superRefine((env, ctx) => {
    // Coherence: selecting the s3 driver but leaving the dev defaults in place
    // (localhost endpoint, minioadmin credentials) is almost always a misconfig
    // in production — require them to be set explicitly. We look at the raw env
    // because the parsed values always carry their dev fallback.
    if (blankToUndefined(process.env.STORAGE_DRIVER) === "s3") {
      for (const key of [
        "S3_ENDPOINT",
        "S3_BUCKET",
        "S3_ACCESS_KEY",
        "S3_SECRET_KEY",
      ] as const) {
        if (!process.env[key]?.trim()) {
          ctx.addIssue({
            path: [key],
            code: z.ZodIssueCode.custom,
            message: "must be set explicitly when STORAGE_DRIVER=s3",
          });
        }
      }
    }
    // Immich push without a key would only fail later, one export job at a
    // time, with a 401 buried in the job result — fail at boot instead.
    // Sésame: the three settings travel together, and the issuer is an
    // absolute https URL (http on this machine only, for development).
    const sesame = [env.SESAME_ISSUER, env.SESAME_CLIENT_ID, env.SESAME_CLIENT_SECRET];
    if (sesame.some(Boolean) && !sesame.every(Boolean)) {
      ctx.addIssue({
        path: ["SESAME_ISSUER"],
        code: z.ZodIssueCode.custom,
        message: "SESAME_ISSUER, SESAME_CLIENT_ID and SESAME_CLIENT_SECRET are set together or not at all",
      });
    }
    if (env.SESAME_ISSUER) {
      let issuer: URL | null = null;
      try {
        issuer = new URL(env.SESAME_ISSUER);
      } catch {}
      const local = issuer && (issuer.hostname === "localhost" || issuer.hostname === "127.0.0.1");
      if (!issuer || !(issuer.protocol === "https:" || (local && issuer.protocol === "http:"))) {
        ctx.addIssue({
          path: ["SESAME_ISSUER"],
          code: z.ZodIssueCode.custom,
          message: `must be an https URL, e.g. https://auth.steeve.website (got "${env.SESAME_ISSUER}")`,
        });
      }
    }
    if (env.SESAME_RESOURCE) {
      const here = URL.canParse(env.SESAME_RESOURCE) ? new URL(env.SESAME_RESOURCE) : null;
      const local = here && (here.hostname === "localhost" || here.hostname === "127.0.0.1");
      const problem = !env.SESAME_ISSUER
        ? "needs SESAME_ISSUER, SESAME_CLIENT_ID and SESAME_CLIENT_SECRET"
        : !here || !(here.protocol === "https:" || (local && here.protocol === "http:")) || here.origin !== env.SESAME_RESOURCE
          ? `must be this instance's origin as Sésame declares it, e.g. https://winnow.steeve.website — no path, no trailing slash (got "${env.SESAME_RESOURCE}")`
          : null;
      if (problem) ctx.addIssue({ path: ["SESAME_RESOURCE"], code: z.ZodIssueCode.custom, message: problem });
    }
    // No password and no Sésame: no door left at all.
    if (!env.PASSWORD_LOGIN_ENABLED && !env.SESAME_ISSUER) {
      ctx.addIssue({
        path: ["PASSWORD_LOGIN_ENABLED"],
        code: z.ZodIssueCode.custom,
        message:
          "can be false only when Sésame is configured (SESAME_ISSUER, SESAME_CLIENT_ID, SESAME_CLIENT_SECRET): otherwise nobody could sign in",
      });
    }
    if (env.IMMICH_ENABLED && !env.IMMICH_API_KEY) {
      ctx.addIssue({
        path: ["IMMICH_API_KEY"],
        code: z.ZodIssueCode.custom,
        message: "must be set when IMMICH_ENABLED=true",
      });
    }
  });

function loadConfig() {
  const parsed = EnvSchema.safeParse(process.env);
  if (!parsed.success) {
    const lines = parsed.error.issues.map((i) => {
      const where = i.path.join(".") || "(env)";
      return `  - ${where}: ${i.message}`;
    });
    // Fail fast: a broken config must never boot into a silent, half-working
    // state. The aggregated message lists every offending variable at once.
    throw new Error(
      `Invalid Winnow configuration — fix these environment variables:\n${lines.join("\n")}`,
    );
  }
  const e = parsed.data;

  return {
    databaseUrl: e.DATABASE_URL,
    dbPoolMax: e.DB_POOL_MAX,
    redisUrl: e.REDIS_URL,
    backupsDir: e.BACKUPS_DIR,

    storage: {
      driver: e.STORAGE_DRIVER,
      diskPath: e.STORAGE_DISK_PATH,
      s3: {
        endpoint: e.S3_ENDPOINT,
        region: e.S3_REGION,
        bucket: e.S3_BUCKET,
        accessKeyId: e.S3_ACCESS_KEY,
        secretAccessKey: e.S3_SECRET_KEY,
        forcePathStyle: e.S3_FORCE_PATH_STYLE,
      },
    },

    exportDir: e.EXPORT_DIR,

    browse: {
      roots: e.BROWSE_ROOTS,
    },

    // Client apps trusted cross-origin (cf. lib/cors.ts). Empty = CORS off.
    cors: {
      allowedOrigins: e.CORS_ALLOWED_ORIGINS,
    },

    // "Open in Atelier" (lib/handoffs.ts); url "" = the verb is hidden.
    atelier: {
      url: e.ATELIER_URL,
      sharePath: e.ATELIER_SHARE_PATH,
    },

    // Sign-in through Sésame (cf. lib/sesame.ts); null = not configured.
    sesame: e.SESAME_ISSUER
      ? {
          issuer: e.SESAME_ISSUER.replace(/\/+$/, ""),
          clientId: e.SESAME_CLIENT_ID,
          clientSecret: e.SESAME_CLIENT_SECRET,
          // "" = no exchange of a Sésame access token (cf. lib/sesameToken.ts).
          resource: e.SESAME_RESOURCE,
        }
      : null,
    // false = Sésame is the only door (PASSWORD_LOGIN_ENABLED, lib/loginDoors.ts).
    passwordLogin: e.PASSWORD_LOGIN_ENABLED,

    import: {
      inboxDir: e.INBOX_DIR,
      incomingDir: e.INCOMING_DIR,
      finalsDirs: e.FINALS_DIRS,
      concurrency: e.IMPORT_CONCURRENCY,
      watchInbox: e.WATCH_INBOX,
    },

    video: {
      proxyHeight: e.VIDEO_PROXY_HEIGHT,
      proxyCrf: e.VIDEO_PROXY_CRF,
      hwaccel: e.VIDEO_HWACCEL,
      vaapiDevice: e.VIDEO_VAAPI_DEVICE,
    },

    scanConcurrency: e.SCAN_CONCURRENCY,
    derivativeConcurrency: e.DERIVATIVE_CONCURRENCY,
    exportConcurrency: e.EXPORT_CONCURRENCY,
    purgeConcurrency: e.PURGE_CONCURRENCY,
    sharpConcurrency: e.SHARP_CONCURRENCY,

    // Reclaim-space (purge) capability. `enabled=false` makes /api/purge 403.
    purge: {
      enabled: e.PURGE_ENABLED,
    },

    // Immich push target (cf. lib/immich.ts). `enabled=false` makes the
    // `immich` export target unavailable in the API and hidden in the UI.
    immich: {
      enabled: e.IMMICH_ENABLED,
      baseUrl: e.IMMICH_BASE_URL,
      apiKey: e.IMMICH_API_KEY,
      albumMode: e.IMMICH_ALBUM_MODE,
      albumName: e.IMMICH_ALBUM_NAME,
      precheck: e.IMMICH_PRECHECK,
      timeoutMs: e.IMMICH_TIMEOUT_MS,
    },

    // Burst / bracket stacking thresholds (cf. lib/bursts.ts).
    burst: {
      gapSeconds: e.BURST_GAP_SECONDS,
      minFrames: e.BURST_MIN_FRAMES,
      bracketEvEpsilon: e.BURST_BRACKET_EV_EPSILON,
    },

    thumbSize: e.THUMB_SIZE,
    proxySize: e.PROXY_SIZE,
    thumbQuality: e.THUMB_QUALITY,
    proxyQuality: e.PROXY_QUALITY,

    heicDecodeTimeoutMs: e.HEIC_DECODE_TIMEOUT_MS,

    geocode: {
      enabled: e.GEOCODE_ENABLED,
      provider: e.GEOCODE_PROVIDER,
      baseUrl: e.GEOCODE_BASE_URL,
      userAgent: e.GEOCODE_USER_AGENT,
      email: e.GEOCODE_EMAIL,
      language: e.GEOCODE_LANGUAGE,
      concurrency: e.GEOCODE_CONCURRENCY,
      timeoutMs: e.GEOCODE_TIMEOUT_MS,
    },

    ml: {
      enabled: e.ML_ENABLED,
      provider: e.ML_PROVIDER,
      baseUrl: e.ML_BASE_URL,
      faces: {
        enabled: e.ML_FACES_ENABLED,
        model: e.ML_FACE_MODEL,
        minScore: e.ML_FACE_MIN_SCORE,
      },
      person: {
        minSimilarity: e.ML_PERSON_MIN_SIMILARITY,
        minFaces: e.ML_PERSON_MIN_FACES,
      },
      ocr: {
        enabled: e.ML_OCR_ENABLED,
        model: e.ML_OCR_MODEL,
        minScore: e.ML_OCR_MIN_SCORE,
      },
      clip: {
        enabled: e.ML_CLIP_ENABLED,
        model: e.ML_CLIP_MODEL,
      },
      concurrency: e.ML_CONCURRENCY,
      timeoutMs: e.ML_TIMEOUT_MS,
    },
  };
}

export type Config = ReturnType<typeof loadConfig>;

export const config: Config = loadConfig();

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

export function classifyExt(
  ext: string,
): { mediaType: "photo" | "video"; raw: boolean } | null {
  const e = ext.toLowerCase();
  if (PHOTO_RAW_EXTS.has(e)) return { mediaType: "photo", raw: true };
  if (PHOTO_DIRECT_EXTS.has(e)) return { mediaType: "photo", raw: false };
  if (VIDEO_EXTS.has(e)) return { mediaType: "video", raw: false };
  return null;
}

// Directory/file names that are never our media and must never be walked into,
// indexed, or shown in the folder picker. Beyond the usual hidden entries
// (.DS_Store, dot-folders), a NAS litters the tree with sidecar/junk folders
// sitting right next to the real files — most notably Synology's per-file
// thumbnail trees (`@eaDir/<file>/SYNOFILE_THUMB_*.jpg`) and its recycle bin
// (`#recycle`). Skipping the *folder* prunes its whole subtree in one go, so the
// thumbnails inside an `@eaDir` are never even seen (cf. the walk in indexer.ts).
export const IGNORED_ENTRY_NAMES = new Set([
  "@eaDir", // Synology — per-file thumbnail/metadata folders
  "#recycle", // Synology — recycle bin
]);

// True for any directory entry the walk must skip (and the picker must hide):
// hidden dotfiles plus the NAS junk folders above. Centralized so the indexer,
// the import feeder and the folder picker all prune the same noise identically.
export function isIgnoredEntry(name: string): boolean {
  return name.startsWith(".") || IGNORED_ENTRY_NAMES.has(name);
}
