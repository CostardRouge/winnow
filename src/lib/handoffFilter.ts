// What of a SESSION travels to Atelier — the pure half of the hand-off filter
// (docs/ATELIER-HANDOFF.md §14, the "Winnow — Open in Atelier: what travels"
// canvas, the maintainer's « go with A and your recommendations »).
//
// The dialog used to offer All · Picks · ♥ with All the default, and a folder
// already culled and sent went to Atelier whole (582 media where 48 were
// picks). The filter is Atelier's own picker's (its `pick-filter.ts`): the
// verdict in five BUCKETS, a star floor, ♥ only, the type. Facets combine with
// AND; inside the buckets and the types, OR. Counts are the SESSION's, so a
// chip never moves another chip's number.
//
// The default (`defaultFilter`): Picks when the folder has any, else
// everything. A filter the person chose is remembered on the device and used
// again — unless it selects nothing in the folder at hand, where the default
// takes over (the dialog's rule, not this module's).
//
// Pure, no import of the database: the SQL is lib/handoffs.ts', which reads
// the bucket with the same rule as `bucketOf` here.

export const BUCKETS = ["pick", "star", "unrated", "skip", "reject"] as const;
export type Bucket = (typeof BUCKETS)[number];

export const BUCKET_LABEL: Record<Bucket, string> = {
  pick: "Picks",
  star: "Starred",
  unrated: "Unrated",
  skip: "Skipped",
  reject: "Rejected",
};

export const KINDS = ["photo", "video"] as const;
export type Kind = (typeof KINDS)[number];

export type HandoffFilter = {
  /** Winnow's verdict, any of these (never empty). */
  buckets: Bucket[];
  /** Stars, at least: 0 = any. */
  minStar: number;
  /** Only the ♥. */
  fav: boolean;
  /** Photos, clips, or both (never empty). */
  kinds: Kind[];
};

export const EVERYTHING: HandoffFilter = { buckets: [...BUCKETS], minStar: 0, fav: false, kinds: [...KINDS] };
export const PICKS: HandoffFilter = { ...EVERYTHING, buckets: ["pick"] };

/** What a session holds, facet by facet — each count the session's own. */
export type SessionFacets = {
  total: number;
  buckets: Record<Bucket, number>;
  /** Index k = how many have at least k stars (index 0 = total). */
  starsAtLeast: number[];
  fav: number;
  kinds: Record<Kind, number>;
};

/** Where a rating puts a media — a flag beats a star, as in Atelier's picker. */
export function bucketOf(verdict: string | null | undefined, star: number | null | undefined): Bucket {
  if (verdict === "pick") return "pick";
  if (verdict === "reject") return "reject";
  if (verdict === "skip") return "skip";
  return (star ?? 0) > 0 ? "star" : "unrated";
}

/** Each listed value once, in the canonical order; null when one is unknown. */
function ordered<T extends string>(raw: unknown, all: readonly T[]): T[] | null {
  if (!Array.isArray(raw)) return null;
  if (raw.some((v) => !(all as readonly unknown[]).includes(v))) return null;
  return all.filter((v) => raw.includes(v));
}

/** A filter from a request body, or null when it is malformed. */
export function parseFilter(raw: unknown): HandoffFilter | null {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
  const r = raw as Record<string, unknown>;
  const buckets = ordered(r.buckets, BUCKETS);
  const kinds = ordered(r.kinds, KINDS);
  const minStar = r.minStar ?? 0;
  const fav = r.fav ?? false;
  if (!buckets?.length || !kinds?.length) return null;
  if (typeof minStar !== "number" || !Number.isInteger(minStar) || minStar < 0 || minStar > 5) return null;
  if (typeof fav !== "boolean") return null;
  return { buckets, minStar, fav, kinds };
}

/** The filter a folder opens on when nothing was remembered: its picks, else all of it. */
export function defaultFilter(facets: Pick<SessionFacets, "buckets">): HandoffFilter {
  return facets.buckets.pick > 0 ? PICKS : EVERYTHING;
}

export function sameFilter(a: HandoffFilter, b: HandoffFilter): boolean {
  return (
    a.minStar === b.minStar &&
    a.fav === b.fav &&
    a.buckets.join() === b.buckets.join() &&
    a.kinds.join() === b.kinds.join()
  );
}

/** How many facets narrow the folder (the dialog's "What · N filters"). */
export function activeCount(f: HandoffFilter): number {
  return (
    (f.buckets.length < BUCKETS.length ? 1 : 0) +
    (f.minStar > 0 ? 1 : 0) +
    (f.fav ? 1 : 0) +
    (f.kinds.length < KINDS.length ? 1 : 0)
  );
}

/**
 * The filter in a few words — "Picks", "Picks · ★3+ · ♥", "Photos" — for
 * Atelier's "outside Picks" line and the hand-off row. Empty for everything.
 */
export function filterLabel(f: HandoffFilter): string {
  const parts: string[] = [];
  if (f.buckets.length < BUCKETS.length) parts.push(f.buckets.map((b) => BUCKET_LABEL[b]).join(" + "));
  if (f.minStar > 0) parts.push(`★${f.minStar}+`);
  if (f.fav) parts.push("♥");
  if (f.kinds.length < KINDS.length) parts.push(f.kinds[0] === "photo" ? "Photos" : "Clips");
  return parts.join(" · ");
}

/**
 * The hand-off row's `scope` for a session filter: the two the table always
 * named ('picks', 'favourites') when the filter is exactly one of them, so
 * Atelier still titles it "The picks of …"; any other filter is 'session',
 * its words kept beside it.
 */
export function scopeFor(f: HandoffFilter): "session" | "picks" | "favourites" {
  if (sameFilter(f, PICKS)) return "picks";
  if (sameFilter(f, { ...EVERYTHING, fav: true })) return "favourites";
  return "session";
}
