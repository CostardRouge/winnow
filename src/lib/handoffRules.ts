// The pure half of "Open in Atelier" (docs/ATELIER-HANDOFF.md): what a
// hand-off may carry, what a claim may say, and the link that opens one. No
// I/O, so the client dialog and the server share it and it is tested alone
// (handoffRules.test.ts); the SQL lives in lib/handoffs.ts.

// The tools a hand-off may SUGGEST (the brief's H4). A hint, not a route:
// Atelier's landing is the authority on what it can open and asks the person
// to confirm, so this list only pre-selects. Keep it short — a tool Atelier
// renames costs nothing here, it simply stops being suggested.
export const HANDOFF_TOOLS = ["develop", "studio", "roadtrip", "ask"] as const;
export type HandoffTool = (typeof HANDOFF_TOOLS)[number];

// What was handed off. `asset`, `selection` and `day` name their ids (a day
// is the calendar's: the ids the page read for that capture day); `session`,
// `picks` and `favourites` are a whole session, resolved by the server at the
// click and frozen like the others (the brief's H6). `atelier` is never sent
// by Winnow's dialog: it marks a document Atelier REGISTERED itself.
export const HANDOFF_SCOPES = ["asset", "selection", "day", "session", "picks", "favourites", "atelier"] as const;
export type HandoffScope = (typeof HANDOFF_SCOPES)[number];
export const SESSION_SCOPES = ["session", "picks", "favourites"] as const;
/** What a body naming ids may say it is. */
export const ID_SCOPES = ["asset", "selection", "day"] as const;
export type SessionScope = (typeof SESSION_SCOPES)[number];

// The one client app today. A second one is a new value, not a new table.
export const HANDOFF_APP = "atelier";

// A hand-off is a list of ids frozen at the click. The cap is in the unit the
// work grows in (ids), and stated in words by the route when it bites: a
// whole Incoming selected by filter is not something to hand to an editor in
// one go, and 10 000 rows is a ~100 KB answer the landing can still draw.
export const MAX_HANDOFF_ASSETS = 10_000;

// An unclaimed hand-off is dropped this long after it was made.
export const UNCLAIMED_TTL_DAYS = 30;

export function isHandoffTool(v: unknown): v is HandoffTool {
  return typeof v === "string" && (HANDOFF_TOOLS as readonly string[]).includes(v);
}

export function isHandoffScope(v: unknown): v is HandoffScope {
  return typeof v === "string" && (HANDOFF_SCOPES as readonly string[]).includes(v);
}

export function isSessionScope(v: unknown): v is SessionScope {
  return typeof v === "string" && (SESSION_SCOPES as readonly string[]).includes(v);
}

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function isHandoffId(v: unknown): v is string {
  return typeof v === "string" && UUID_RE.test(v);
}

// The ids a request names, deduplicated in their order (the grid's order is
// the order Atelier lays them out in). Anything that is not a positive safe
// integer makes the whole list invalid rather than being dropped quietly.
export function parseAssetIds(raw: unknown): number[] | null {
  if (!Array.isArray(raw)) return null;
  const seen = new Set<number>();
  const out: number[] = [];
  for (const v of raw) {
    if (typeof v !== "number" || !Number.isSafeInteger(v) || v <= 0) return null;
    if (seen.has(v)) continue;
    seen.add(v);
    out.push(v);
  }
  return out;
}

// What Atelier hands back once a hand-off became one of its documents. Opaque
// to Winnow — stored and linked to, never interpreted — but bounded and
// shaped, because Winnow prints the title and builds a link from the route.
export type HandoffTarget = {
  /** Atelier's document kind ("roll", "trip", "project"…). */
  kind: string;
  /** Atelier's document id. */
  id: string;
  /** What a person reads in the "In Atelier" band. */
  title: string;
  /** The hash route that reopens it, e.g. `/develop/noosa-3b525ba1`. */
  route: string;
};

const KIND_RE = /^[a-z][a-z0-9-]{0,31}$/;
const DOC_ID_RE = /^[A-Za-z0-9._-]{1,128}$/;

// A hash path of the client's own: starts with ONE slash (never `//`, which a
// browser reads as another host), no scheme, no whitespace or control
// character — the same rule Atelier applies to its own `return=`.
export function isSafeRoute(route: string): boolean {
  if (route.length < 1 || route.length > 512) return false;
  if (!route.startsWith("/") || route.startsWith("//")) return false;
  // biome-ignore lint/suspicious/noControlCharactersInRegex: refusing them is the point
  if (/[\s\u0000-\u001f\u007f\\]/.test(route)) return false;
  return true;
}

export function parseTarget(raw: unknown): HandoffTarget | null {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
  const t = raw as Record<string, unknown>;
  if (typeof t.kind !== "string" || !KIND_RE.test(t.kind)) return null;
  if (typeof t.id !== "string" || !DOC_ID_RE.test(t.id)) return null;
  if (typeof t.route !== "string" || !isSafeRoute(t.route)) return null;
  if (typeof t.title !== "string") return null;
  const title = t.title.trim().replace(/\s+/g, " ");
  if (!title || title.length > 200) return null;
  return { kind: t.kind, id: t.id, title, route: t.route };
}

// The link that opens a hand-off in Atelier. It names the instance by HOST
// only (as Atelier's `sourceIdFor()` mints it: lowercase, port kept, no
// scheme) and the hand-off by id — never an asset, a path or a name. Atelier
// resolves the host against the connections it holds and falls through to its
// own "Allow" screen when it does not know it: the URL proposes, it never
// makes Atelier fetch from a server the person did not name.
export function handoffUrl(atelierUrl: string, instanceHost: string, id: string): string {
  const base = atelierUrl.replace(/\/+$/, "");
  const q = new URLSearchParams({ source: instanceHost.toLowerCase(), id });
  return `${base}/#/handoff?${q.toString()}`;
}

// The link that reopens a claimed hand-off's document.
export function targetUrl(atelierUrl: string, route: string): string | null {
  if (!isSafeRoute(route)) return null;
  return `${atelierUrl.replace(/\/+$/, "")}/#${route}`;
}

// The ORIGIN of Atelier's address, for the CORS check: the allowlist holds
// origins, the address may carry a deploy path.
export function originOf(url: string): string | null {
  try {
    return new URL(url).origin.toLowerCase();
  } catch {
    return null;
  }
}

// The folder's name: the last segment of a session's source path, which is
// what a person recognises and what Atelier may name a new roll after.
export function folderName(sourcePath: string): string {
  const parts = sourcePath.split(/[\\/]+/).filter(Boolean);
  return parts[parts.length - 1] ?? sourcePath;
}

// What each suggested tool can take, so the dialog greys out a tool with its
// reason instead of hiding it (the brief §4.3). Atelier decides for good; this
// is only what Winnow can see from the media's kinds.
export type ToolFit = { ok: true; note: string | null } | { ok: false; why: string };

export function toolFit(tool: HandoffTool, photos: number, videos: number): ToolFit {
  const plural = (n: number, one: string, many: string) => `${n.toLocaleString("en-GB")} ${n === 1 ? one : many}`;
  switch (tool) {
    // A Develop roll takes a video as a CLIP (Atelier's `isClipPicture`): the
    // colour, the look and one crop held still, delivered as an MP4 — never a
    // mask, a repair or a lens warp, which are passes over one still frame.
    // Said here, because "stays behind" was never true: Atelier puts every
    // medium of the hand-off on the roll.
    // With stills beside them, Atelier asks where the videos go: clips on the
    // roll (the default) or a Studio project of their own (its `landSplit`).
    case "develop":
      if (videos === 0) return { ok: true, note: null };
      if (photos === 0) return { ok: true, note: `${plural(videos, "video joins as a clip", "videos join as clips")}: colour, look and crop.` };
      return { ok: true, note: `${plural(videos, "video", "videos")}: clips on the roll, or a Studio project of their own — Atelier asks.` };
    case "studio":
    case "roadtrip":
    case "ask":
      return { ok: true, note: null };
  }
}
