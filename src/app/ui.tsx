/** Small shared presentational helpers: skeleton loaders + composed empty states. */
"use client";

import {
  useEffect,
  useRef,
  useState,
  type CSSProperties,
  type ReactNode,
} from "react";

// One IntersectionObserver shared by every LazyImage with the same rootMargin,
// instead of one observer per image. A long list (hundreds of session/export
// thumbnails) then costs a single observer rather than hundreds — a large win
// on mobile, where many live observers are the main source of jank. Each
// element registers a one-shot callback fired the first time it intersects.
const lazyCallbacks = new WeakMap<Element, () => void>();
const lazyObservers = new Map<string, IntersectionObserver>();

function lazyObserverFor(rootMargin: string): IntersectionObserver {
  let obs = lazyObservers.get(rootMargin);
  if (!obs) {
    obs = new IntersectionObserver(
      (entries) => {
        for (const e of entries) {
          if (!e.isIntersecting) continue;
          const cb = lazyCallbacks.get(e.target);
          obs!.unobserve(e.target);
          lazyCallbacks.delete(e.target);
          cb?.();
        }
      },
      { rootMargin },
    );
    lazyObservers.set(rootMargin, obs);
  }
  return obs;
}

/**
 * `<img>` that only fetches once it scrolls into view. A shared
 * IntersectionObserver watches the element and swaps in the real `src` on sight
 * (with a small rootMargin so the image is ready just before it's revealed).
 * Falls back to an eager load where IntersectionObserver is unavailable. Fades
 * in on decode.
 */
export function LazyImage({
  src,
  alt = "",
  className,
  style,
  rootMargin = "300px",
}: {
  src: string;
  alt?: string;
  className?: string;
  style?: CSSProperties;
  rootMargin?: string;
}) {
  const ref = useRef<HTMLImageElement | null>(null);
  const [visible, setVisible] = useState(false);
  const [loaded, setLoaded] = useState(false);

  useEffect(() => {
    if (visible) return;
    const el = ref.current;
    if (!el) return;
    if (typeof IntersectionObserver === "undefined") {
      setVisible(true);
      return;
    }
    const obs = lazyObserverFor(rootMargin);
    lazyCallbacks.set(el, () => setVisible(true));
    obs.observe(el);
    return () => {
      obs.unobserve(el);
      lazyCallbacks.delete(el);
    };
  }, [visible, rootMargin]);

  return (
    // eslint-disable-next-line @next/next/no-img-element
    <img
      ref={ref}
      src={visible ? src : undefined}
      alt={alt}
      className={["lazy-img", loaded && "is-loaded", className]
        .filter(Boolean)
        .join(" ")}
      style={style}
      onLoad={() => setLoaded(true)}
    />
  );
}

/** Card-shaped skeleton rows — used while session/export lists load. */
export function SkeletonCards({ rows = 4 }: { rows?: number }) {
  return (
    <div className="session-list" aria-busy="true" aria-label="Loading">
      {Array.from({ length: rows }).map((_, i) => (
        <div
          key={i}
          className="session-card"
          style={{ pointerEvents: "none" }}
        >
          <div style={{ flex: 1, minWidth: 200, display: "grid", gap: 10 }}>
            <div className="skeleton" style={{ height: 16, width: "45%" }} />
            <div className="skeleton" style={{ height: 12, width: "70%" }} />
            <div style={{ display: "flex", gap: 8 }}>
              <div className="skeleton" style={{ height: 22, width: 64, borderRadius: 999 }} />
              <div className="skeleton" style={{ height: 22, width: 80, borderRadius: 999 }} />
              <div className="skeleton" style={{ height: 22, width: 56, borderRadius: 999 }} />
            </div>
          </div>
          <div className="skeleton" style={{ height: 34, width: 90 }} />
        </div>
      ))}
    </div>
  );
}

/** Composed empty state: glyph + headline + supporting line (+ optional action). */
export function EmptyState({
  icon,
  title,
  hint,
  children,
}: {
  icon?: ReactNode;
  title: string;
  hint?: string;
  children?: ReactNode;
}) {
  return (
    <div
      className="empty"
      style={{
        display: "flex",
        flexDirection: "column",
        alignItems: "center",
        gap: 10,
      }}
    >
      {icon && (
        <div
          aria-hidden
          style={{ color: "var(--color-faint)", lineHeight: 0 }}
        >
          {icon}
        </div>
      )}
      <div style={{ fontSize: 15, fontWeight: 600, color: "var(--color-text)" }}>
        {title}
      </div>
      {hint && <div style={{ maxWidth: 360, fontSize: 13 }}>{hint}</div>}
      {children && <div style={{ marginTop: 6 }}>{children}</div>}
    </div>
  );
}

/** CSS-animated spinner ring (no asset). Pass `sm` for the compact variant used
 *  inside pills/buttons. */
export function Spinner({ sm = false }: { sm?: boolean }) {
  return <span className={`spinner-ring${sm ? " sm" : ""}`} aria-hidden />;
}

/**
 * In-zone loading state: a centered spinner + label that fills its flex parent,
 * mirroring EmptyState's footprint so the zone doesn't jump when it resolves.
 * Used while a fetch is in flight and there's nothing to show yet (e.g. the
 * gallery grid right after a filter change).
 */
export function LoadingState({ label = "Loading…" }: { label?: string }) {
  return (
    <div className="zone-loading" role="status" aria-live="polite">
      <Spinner />
      <span>{label}</span>
    </div>
  );
}

/**
 * Blocking in-zone loader: the same spinner + label as `LoadingState`, drawn as
 * a card floated over the zone it belongs to, blurring whatever is still
 * displayed underneath. Used when a whole view is being re-derived (a filter or
 * a source change) rather than extended: what is on screen answers the previous
 * question, so it must read as stale and stop taking clicks — and the *first*
 * load wears the exact same card over an empty zone, so nothing changes shape
 * between "nothing yet" and "re-reading".
 *
 * The parent must be positioned (`position: relative`).
 */
export function LoadingOverlay({ label = "Loading…" }: { label?: string }) {
  return (
    <div className="zone-loading-overlay" role="status" aria-live="polite">
      <div className="zone-loading">
        <Spinner />
        <span>{label}</span>
      </div>
    </div>
  );
}

/**
 * Brand lockup: the sieve mark drawn as an SVG (no emoji), beside the "Winnow"
 * wordmark. Six grains press against the screen on the left, two make it through
 * on the right — a lot goes in, little comes out. Used in the home topbar and
 * the rail.
 *
 * The mark is `currentColor` throughout because `.brand-mark` inverts it: the
 * pill is filled with the accent and the glyph is drawn in `--color-accent-fg`,
 * the reverse of the favicon. The mass is a filled disc at reduced opacity
 * rather than an outlined ring — a hairline ring closes up at favicon size,
 * which is what retired the previous feather mark. The sieve is a solid hairline
 * for the same reason: a dashed one disappears below ~24 px.
 *
 * The mass and sieve opacities are HIGHER here (0.68 / 0.45) than in the paper
 * icons (0.5 / 0.32) on purpose: fading white toward a saturated vermillion
 * loses far more perceived contrast than fading vermillion toward near-white
 * paper, so the same value that reads well on the favicon goes murky in the
 * pill. `public/icons/icon-maskable.svg`, the other inverted copy, carries the
 * same raised values.
 */
export function Brand({ compact = false }: { compact?: boolean }) {
  return (
    <span className="brand">
      <span className="brand-mark" aria-hidden>
        <SieveGlyph />
      </span>
      {!compact && <span className="brand-word">Winnow</span>}
    </span>
  );
}

/**
 * The sieve alone, for `Brand`'s pill (`tone="pill"`: everything in
 * `currentColor`, at the pill's raised opacities — see `Brand` above) or drawn
 * straight on the paper (`tone="paper"`: the mass and the screen in ink at the
 * paper icons' opacities, the two grains that make it through in vermillion —
 * the sign-in page's lockup, the one place the mark stands without its pill).
 */
export function SieveGlyph({ size = 22, tone = "pill" }: { size?: number; tone?: "pill" | "paper" }) {
  const paper = tone === "paper";
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" aria-hidden>
      <path
        d="M12.9 3.6V20.4"
        stroke="currentColor"
        strokeWidth={paper ? 1.4 : 1.2}
        strokeLinecap="round"
        opacity={paper ? 0.32 : 0.45}
      />
      <g fill="currentColor" opacity={paper ? 0.5 : 0.68}>
        <circle cx="4.2" cy="6.3" r="1.5" />
        <circle cx="9" cy="6.3" r="1.5" />
        <circle cx="4.2" cy="12" r="1.5" />
        <circle cx="9" cy="12" r="1.5" />
        <circle cx="4.2" cy="17.7" r="1.5" />
        <circle cx="9" cy="17.7" r="1.5" />
      </g>
      <g fill={paper ? "var(--color-accent)" : "currentColor"}>
        <circle cx="18.7" cy="8.5" r="2.5" />
        <circle cx="18.7" cy="15.5" r="2.5" />
      </g>
    </svg>
  );
}

/**
 * Confirmation modal for irreversible actions (notably emptying the trash /
 * purging the NAS). `danger` paints the confirm button red; when `requireAck`
 * is set the confirm button stays disabled until the user ticks the
 * acknowledgement box — a deliberate gate for actions that can't be undone.
 */
export function ConfirmDialog({
  open,
  title,
  message,
  confirmLabel = "Confirm",
  cancelLabel = "Cancel",
  danger = false,
  busy = false,
  requireAck,
  onConfirm,
  onCancel,
}: {
  open: boolean;
  title: string;
  message: ReactNode;
  confirmLabel?: string;
  cancelLabel?: string;
  danger?: boolean;
  busy?: boolean;
  requireAck?: string;
  onConfirm: () => void;
  onCancel: () => void;
}) {
  const [ack, setAck] = useState(false);

  // Reset the acknowledgement whenever the dialog (re)opens.
  useEffect(() => {
    if (open) setAck(false);
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !busy) onCancel();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, busy, onCancel]);

  if (!open) return null;
  const blocked = busy || (requireAck != null && !ack);

  return (
    <div className="modal-backdrop" onMouseDown={() => !busy && onCancel()}>
      <div
        className="modal"
        role="dialog"
        aria-modal="true"
        aria-label={title}
        onMouseDown={(e) => e.stopPropagation()}
      >
        <h3 className="modal-title">{title}</h3>
        <div className="modal-body">{message}</div>
        {requireAck != null && (
          <label className="modal-ack">
            <input
              type="checkbox"
              checked={ack}
              onChange={(e) => setAck(e.target.checked)}
            />
            <span>{requireAck}</span>
          </label>
        )}
        <div className="modal-actions">
          <button className="btn" onClick={onCancel} disabled={busy}>
            {cancelLabel}
          </button>
          <button
            className={`btn ${danger ? "btn-reject" : "btn-primary"}`}
            onClick={onConfirm}
            disabled={blocked}
          >
            {busy ? <Spinner sm /> : confirmLabel}
          </button>
        </div>
      </div>
    </div>
  );
}

/** A few line-icons (Phosphor-style, 1.5 stroke) so empty states aren't bare text. */
export const Icons = {
  back: (
    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round">
      <path d="M15 6l-6 6 6 6" />
    </svg>
  ),
  sun: (
    <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round">
      <circle cx="12" cy="12" r="4" />
      <path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4" />
    </svg>
  ),
  moon: (
    <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round">
      <path d="M21 12.8A9 9 0 1 1 11.2 3a7 7 0 0 0 9.8 9.8Z" />
    </svg>
  ),
  library: (
    <svg width="40" height="40" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">
      <rect x="3" y="3" width="7" height="7" rx="1.5" />
      <rect x="14" y="3" width="7" height="7" rx="1.5" />
      <rect x="3" y="14" width="7" height="7" rx="1.5" />
      <rect x="14" y="14" width="7" height="7" rx="1.5" />
    </svg>
  ),
  users: (
    <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">
      <circle cx="9" cy="8" r="3.5" />
      <path d="M2.5 20a6.5 6.5 0 0 1 13 0" />
      <path d="M16 5.1a3.5 3.5 0 0 1 0 5.9" />
      <path d="M17.5 13.9a6.5 6.5 0 0 1 4 6.1" />
    </svg>
  ),
  // A pencil — inline rename (person cards, cf. people/PeoplePanel).
  pencil: (
    <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round">
      <path d="M17 3.5a2.1 2.1 0 0 1 3 3L8.5 18l-4 1 1-4L17 3.5Z" />
    </svg>
  ),
  // A face in a frame — the People section (faces clustered into persons,
  // cf. lib/people.ts). Distinct from `users` above (account management).
  people: (
    <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">
      <circle cx="12" cy="10" r="3.2" />
      <path d="M6.2 19a6.5 6.5 0 0 1 11.6 0" />
      <path d="M3 7V5a2 2 0 0 1 2-2h2M17 3h2a2 2 0 0 1 2 2v2M21 17v2a2 2 0 0 1-2 2h-2M7 21H5a2 2 0 0 1-2-2v-2" />
    </svg>
  ),
  signout: (
    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round">
      <path d="M14 4h-8a1 1 0 0 0-1 1v14a1 1 0 0 0 1 1h8" />
      <path d="M10 12h10" />
      <path d="M17 8.5 20.5 12 17 15.5" />
    </svg>
  ),
  // Sésame's arch and its dot — the portfolio's sign-in door. Its own image
  // so the account menu never shows the password's key for it.
  sesame: (
    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round">
      <path d="M7 20v-8a5 5 0 0 1 10 0v8" />
      <circle cx="12" cy="15" r="1.2" fill="currentColor" />
    </svg>
  ),
  key: (
    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round">
      <circle cx="8" cy="14" r="4.5" />
      <path d="M11.5 10.5 20 2" />
      <path d="M16 6l3 3" />
    </svg>
  ),
  alert: (
    <svg width="40" height="40" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">
      <path d="M10.3 3.9 1.8 18a2 2 0 0 0 1.7 3h17a2 2 0 0 0 1.7-3L13.7 3.9a2 2 0 0 0-3.4 0Z" />
      <path d="M12 9v4" />
      <path d="M12 17h.01" />
    </svg>
  ),
  inbox: (
    <svg width="40" height="40" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">
      <path d="M3 13h4l2 3h6l2-3h4" />
      <path d="M5 5h14l2 8v5a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1v-5l2-8Z" />
    </svg>
  ),
  export: (
    <svg width="40" height="40" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">
      <path d="M12 15V3" />
      <path d="m8 7 4-4 4 4" />
      <path d="M5 13v6a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1v-6" />
    </svg>
  ),
  photos: (
    <svg width="40" height="40" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">
      <rect x="3" y="4" width="18" height="16" rx="2" />
      <circle cx="8.5" cy="9" r="1.5" />
      <path d="m4 17 5-5 4 4 3-3 4 4" />
    </svg>
  ),
  // Photo frame + magnifier — the Search page's empty states. Distinct from
  // `search` above, which is the 16px glyph that rides inside an input.
  photoSearch: (
    <svg width="40" height="40" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">
      <path d="M21 12.5V6a2 2 0 0 0-2-2H5a2 2 0 0 0-2 2v10a2 2 0 0 0 2 2h6.5" />
      <circle cx="8.5" cy="9" r="1.4" />
      <path d="m3.5 16.5 4.5-4.5 3.2 3.2" />
      <circle cx="16.6" cy="16.6" r="3.4" />
      <path d="m19.2 19.2 2.3 2.3" />
    </svg>
  ),
  pipeline: (
    <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">
      <path d="M4 7h10" />
      <path d="M20 7h-3" />
      <circle cx="15.5" cy="7" r="1.8" />
      <path d="M20 17H10" />
      <path d="M4 17h3" />
      <circle cx="8.5" cy="17" r="1.8" />
    </svg>
  ),
  // Camera body seen from the front — the Gear shelf (bodies + lenses).
  gear: (
    <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">
      <path d="M3 8.5a2 2 0 0 1 2-2h2.2l1.2-1.8a1 1 0 0 1 .84-.45h5.12a1 1 0 0 1 .83.45l1.2 1.8H19a2 2 0 0 1 2 2V17a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8.5Z" />
      <circle cx="12" cy="12.8" r="3.4" />
      <path d="M6 9.6h.01" />
    </svg>
  ),
  // A cog — app configuration (the Settings section). Deliberately distinct from
  // `gear` above, which is a camera body (the Gear shelf of bodies + lenses).
  settings: (
    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round">
      <circle cx="12" cy="12" r="3.1" />
      <path d="M12 2.6h0a1.9 1.9 0 0 1 1.9 1.9v.3a1.6 1.6 0 0 0 2.7 1.1l.2-.2a1.9 1.9 0 1 1 2.7 2.7l-.2.2a1.6 1.6 0 0 0 1.1 2.7h.3a1.9 1.9 0 1 1 0 3.8h-.3a1.6 1.6 0 0 0-1.1 2.7l.2.2a1.9 1.9 0 1 1-2.7 2.7l-.2-.2a1.6 1.6 0 0 0-2.7 1.1v.3a1.9 1.9 0 1 1-3.8 0v-.3a1.6 1.6 0 0 0-2.7-1.1l-.2.2a1.9 1.9 0 1 1-2.7-2.7l.2-.2a1.6 1.6 0 0 0-1.1-2.7h-.3a1.9 1.9 0 1 1 0-3.8h.3a1.6 1.6 0 0 0 1.1-2.7l-.2-.2a1.9 1.9 0 1 1 2.7-2.7l.2.2a1.6 1.6 0 0 0 2.7-1.1v-.3A1.9 1.9 0 0 1 12 2.6Z" />
    </svg>
  ),
  // Stacked drives — the Volumes section (registered directories/mounts).
  volumes: (
    <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">
      <rect x="3" y="4" width="18" height="6" rx="1.8" />
      <rect x="3" y="14" width="18" height="6" rx="1.8" />
      <path d="M7 7h.01" />
      <path d="M7 17h.01" />
    </svg>
  ),
  // Inline button glyphs (16px) — real icons instead of a literal "+".
  folderPlus: (
    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round">
      <path d="M3 7a2 2 0 0 1 2-2h3.6a2 2 0 0 1 1.4.6L11.8 7H19a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V7Z" />
      <path d="M12 11.5v4" />
      <path d="M10 13.5h4" />
    </svg>
  ),
  upload: (
    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round">
      <path d="M12 15V4" />
      <path d="m7.5 8.5 4.5-4.5 4.5 4.5" />
      <path d="M5 14v3a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2v-3" />
    </svg>
  ),
  folder: (
    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round">
      <path d="M3 7a2 2 0 0 1 2-2h3.6a2 2 0 0 1 1.4.6L11.8 7H19a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V7Z" />
    </svg>
  ),
  chevronRight: (
    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round">
      <path d="M9 6l6 6-6 6" />
    </svg>
  ),
  viewList: (
    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round">
      <path d="M8 6h13M8 12h13M8 18h13" />
      <path d="M3 6h.01M3 12h.01M3 18h.01" />
    </svg>
  ),
  viewCard: (
    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round">
      <rect x="3" y="3" width="7" height="7" rx="1.5" />
      <rect x="14" y="3" width="7" height="7" rx="1.5" />
      <rect x="3" y="14" width="7" height="7" rx="1.5" />
      <rect x="14" y="14" width="7" height="7" rx="1.5" />
    </svg>
  ),
  // Photo frame — the "Media" half of the Media/Jobs panel switch on the ML
  // pipeline pages. 18px like its `view-toggle` siblings above (the 40px
  // `photos` below is the empty-state illustration, far too big for a control).
  viewMedia: (
    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round">
      <rect x="3" y="4" width="18" height="16" rx="2" />
      <circle cx="8.5" cy="9" r="1.4" />
      <path d="m4 17 5-5 4 4 3-3 4 4" />
    </svg>
  ),
  // Queue/run history — the "Jobs" half of that same switch.
  viewJobs: (
    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round">
      <path d="M4 7h10" />
      <path d="M20 7h-3" />
      <circle cx="15.5" cy="7" r="1.8" />
      <path d="M20 17H10" />
      <path d="M4 17h3" />
      <circle cx="8.5" cy="17" r="1.8" />
    </svg>
  ),
  // Density / thumbnail-size control on the grid toolbar.
  gridSize: (
    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round">
      <rect x="3" y="3" width="7.5" height="7.5" rx="1.3" />
      <rect x="13.5" y="3" width="7.5" height="7.5" rx="1.3" />
      <rect x="3" y="13.5" width="7.5" height="7.5" rx="1.3" />
      <rect x="13.5" y="13.5" width="7.5" height="7.5" rx="1.3" />
    </svg>
  ),
  panelLeft: (
    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round">
      <rect x="3" y="4" width="18" height="16" rx="2" />
      <path d="M9 4v16" />
    </svg>
  ),
  // Ticked checkbox — toggle the grid's multi-select mode.
  select: (
    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round">
      <rect x="3" y="3" width="18" height="18" rx="3.5" />
      <path d="m8 12 3 3 5-6" />
    </svg>
  ),
  // Magnifier — the filename/folder text search field.
  search: (
    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round">
      <circle cx="11" cy="11" r="7" />
      <path d="m20 20-3.2-3.2" />
    </svg>
  ),
  reset: (
    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round">
      <path d="M3 12a9 9 0 1 0 2.6-6.4L3 8" />
      <path d="M3 3v5h5" />
    </svg>
  ),
  // Funnel — "filters are narrowing this view" (the toolbar's active-filters pill).
  filter: (
    <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round">
      <path d="M4 5h16l-6.2 7.3v5.2L10.2 20v-7.7L4 5Z" />
    </svg>
  ),
  arrowDown: (
    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round">
      <path d="M12 5v14" />
      <path d="m19 12-7 7-7-7" />
    </svg>
  ),
  arrowUp: (
    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round">
      <path d="M12 19V5" />
      <path d="m5 12 7-7 7 7" />
    </svg>
  ),
  // Download (arrow into a tray) — export cards + the viewer's per-file action.
  download: (
    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round">
      <path d="M12 4v10" />
      <path d="m7.5 9.5 4.5 4.5 4.5-4.5" />
      <path d="M5 19h14" />
    </svg>
  ),
  // External link (arrow leaving a frame) — "this lives on another server":
  // an export pushed to Immich, opened in the Immich library.
  external: (
    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round">
      <path d="M14 5h5v5" />
      <path d="M19 5 11 13" />
      <path d="M18 14v4a1 1 0 0 1-1 1H6a1 1 0 0 1-1-1V7a1 1 0 0 1 1-1h4" />
    </svg>
  ),
  // Archive (zip) — "download everything as one .zip".
  archive: (
    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round">
      <rect x="3" y="4" width="18" height="4" rx="1" />
      <path d="M5 8v11a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1V8" />
      <path d="M10 12h4" />
    </svg>
  ),
  // Eye — open the full-size media viewer.
  view: (
    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round">
      <path d="M2.5 12S6 5.5 12 5.5 21.5 12 21.5 12 18 18.5 12 18.5 2.5 12 2.5 12Z" />
      <circle cx="12" cy="12" r="3" />
    </svg>
  ),
  // Overflow (kebab) — the row's secondary/destructive actions menu.
  more: (
    <svg width="18" height="18" viewBox="0 0 24 24" fill="currentColor" stroke="none">
      <circle cx="12" cy="5" r="1.7" />
      <circle cx="12" cy="12" r="1.7" />
      <circle cx="12" cy="19" r="1.7" />
    </svg>
  ),
  // Refresh (circular arrows) — re-queue derivative generation (Regenerate).
  regenerate: (
    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round">
      <path d="M21 12a9 9 0 0 1-15 6.7L3 16" />
      <path d="M3 21v-5h5" />
      <path d="M3 12a9 9 0 0 1 15-6.7L21 8" />
      <path d="M21 3v5h-5" />
    </svg>
  ),
  // Sparkle + magnifier — run the ML analysis on this item (faces · text ·
  // search embedding). The 16px row-action sibling of `photoSearch`, which is
  // the 40px empty-state illustration: same idea, action weight.
  analyze: (
    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round">
      <path d="M20 11.5V6a2 2 0 0 0-2-2H5a2 2 0 0 0-2 2v9a2 2 0 0 0 2 2h5.5" />
      <path d="m3.5 14.5 4-4 2.8 2.8" />
      <circle cx="16.5" cy="16.5" r="3.5" />
      <path d="m19.4 19.4 2.1 2.1" />
    </svg>
  ),
  // Prohibit (circle + slash) — take an item out of the analyze pipeline (Skip).
  skip: (
    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round">
      <circle cx="12" cy="12" r="9" />
      <path d="m5.6 5.6 12.8 12.8" />
    </svg>
  ),
  // Trash — soft-delete the item (the original file on disk is never touched).
  trash: (
    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round">
      <path d="M4 7h16" />
      <path d="M9 7V5a1 1 0 0 1 1-1h4a1 1 0 0 1 1 1v2" />
      <path d="M6 7l1 12a2 2 0 0 0 2 2h6a2 2 0 0 0 2-2l1-12" />
      <path d="M10 11v6M14 11v6" />
    </svg>
  ),
  keep: (
    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round">
      <path d="M20 6 9 17l-5-5" />
    </svg>
  ),
  // Plain X — clear a selection / dismiss (the map zone "Clear", etc.).
  close: (
    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round">
      <path d="M6 6l12 12M18 6 6 18" />
    </svg>
  ),
  // Sift — a fanned deck of cards: one upright in front, two behind splaying
  // toward the bottom. The fast, mobile triage page.
  sift: (
    <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round">
      {/* Back left */}
      <rect x="7" y="5.5" width="8" height="13" rx="1.8" transform="rotate(-12 11 18)" />
      {/* Back right */}
      <rect x="9" y="5.5" width="8" height="13" rx="1.8" transform="rotate(12 13 18)" />
      {/* Front */}
      <rect x="8" y="5" width="8" height="13" rx="1.8" fill="white" />
    </svg>
  ),
  // Check / X / forward — the swipe-deck verdict buttons (pick / reject / skip).
  pick: (
    <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <path d="M20 6 9 17l-5-5" />
    </svg>
  ),
  reject: (
    <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <path d="M6 6l12 12M18 6 6 18" />
    </svg>
  ),
  // Skip — a forward double-chevron (move on without a verdict).
  skipFwd: (
    <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round">
      <path d="m6 5 7 7-7 7" />
      <path d="m13 5 7 7-7 7" />
    </svg>
  ),
  // Undo — a curved back-arrow (revert the last swipe).
  undo: (
    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round">
      <path d="M9 14 4 9l5-5" />
      <path d="M4 9h11a5 5 0 0 1 0 10h-3" />
    </svg>
  ),
  // Cloud + up-arrow — the Import drop zone hero glyph.
  uploadCloud: (
    <svg width="40" height="40" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">
      <path d="M6.5 19a4.5 4.5 0 0 1-.42-8.98 6 6 0 0 1 11.65-1.06A4 4 0 0 1 17.5 19" />
      <path d="M12 13v6" />
      <path d="m9 15.5 3-3 3 3" />
    </svg>
  ),
  // Phone — "from this device" upload source.
  device: (
    <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round">
      <rect x="6.5" y="3" width="11" height="18" rx="2.5" />
      <path d="M10.5 18h3" />
    </svg>
  ),
  // SD card — the "import a folder / card" source.
  sdCard: (
    <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round">
      <path d="M8 3h6.2L18 6.8V19a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2Z" />
      <path d="M10 6.5v2M12.5 6.5v2M15 7.5v1" />
    </svg>
  ),
  // Disk platter — a card/drive mounted on the server.
  hardDrive: (
    <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round">
      <rect x="3" y="6" width="18" height="12" rx="2.5" />
      <circle cx="8" cy="12" r="2.2" />
      <path d="M13.5 11h4.5M13.5 14h4.5" />
    </svg>
  ),
  // Network nodes — the watched SMB / FTP share.
  share: (
    <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round">
      <circle cx="6" cy="12" r="2.5" />
      <circle cx="18" cy="6" r="2.5" />
      <circle cx="18" cy="18" r="2.5" />
      <path d="m8.2 10.9 7.4-3.6M8.2 13.1l7.4 3.6" />
    </svg>
  ),
  // Map pin — the session-level Geotag action. Sized 16 like the other
  // seg-actions icons (skip / upload / trash) so the segments line up.
  mapPin: (
    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round">
      <path d="M20 10c0 6-8 12-8 12S4 16 4 10a8 8 0 0 1 16 0Z" />
      <circle cx="12" cy="10" r="3" />
    </svg>
  ),
  // Timeline — a spine with chapters pinned along it (the /timeline rail entry).
  // A grid of cells at three weights — the heatmap's own ramp, drawn small.
  heatmap: (
    <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round">
      <rect x="3" y="3" width="18" height="18" rx="2.5" />
      <rect x="6.2" y="6.2" width="3.6" height="3.6" rx="1" fill="currentColor" stroke="none" opacity="0.35" />
      <rect x="10.2" y="6.2" width="3.6" height="3.6" rx="1" fill="currentColor" stroke="none" opacity="0.9" />
      <rect x="14.2" y="10.2" width="3.6" height="3.6" rx="1" fill="currentColor" stroke="none" opacity="0.55" />
      <rect x="6.2" y="14.2" width="3.6" height="3.6" rx="1" fill="currentColor" stroke="none" opacity="0.9" />
      <rect x="10.2" y="10.2" width="3.6" height="3.6" rx="1" fill="currentColor" stroke="none" opacity="0.2" />
    </svg>
  ),
  timeline: (
    <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round">
      <path d="M4 4v16" />
      <path d="M8 7h11M8 12h7M8 17h9" />
      <circle cx="4" cy="7" r="1.4" fill="currentColor" stroke="none" />
      <circle cx="4" cy="17" r="1.4" fill="currentColor" stroke="none" />
    </svg>
  ),
};
