"use client";

// "Open in Atelier…" — the one dialog behind the viewer's ⋯ and both bulk bars
// (docs/ATELIER-HANDOFF.md §4.3, the "Winnow — Open in Atelier" canvas).
//
//   1. What — the count drawn once, by kind, and what will not travel.
//   2. Where in Atelier — a SUGGESTED tool. Atelier's landing is the authority
//      and asks the person to confirm; a tool that cannot take these media is
//      greyed with its reason, never hidden.
//   3. Checks — only what Winnow can know: Atelier may call back (CORS), the
//      role (can a finished edit come back?), derivatives not ready, media
//      gone. Whether THIS browser's Atelier is connected lives in Atelier's
//      storage; the dialog says so and the landing checks it.
//
// Opening: the tab is reserved IN the click (`about:blank`), because a
// `window.open` after the POST answers is no longer a user gesture and the
// popup blocker eats it; the hand-off is written, then the tab is sent to the
// link. The link names this instance by host and the hand-off by id, nothing
// else (lib/handoffRules.ts `handoffUrl`).
import { useEffect, useRef, useState } from "react";
import { Spinner } from "./ui";
import { OptionPicker } from "./OptionPicker";
import { useOverlayDismiss } from "./useOverlayDismiss";
import { fetchJson } from "@/lib/fetchJson";
import {
  HANDOFF_TOOLS,
  type HandoffScope,
  type HandoffTarget,
  type HandoffTool,
  type SessionScope,
  handoffUrl,
  isHandoffTool,
  toolFit,
} from "@/lib/handoffRules";
import { formatRelativeTime } from "@/lib/format";

export type AtelierStatus = {
  enabled: boolean;
  atelier_url: string | null;
  atelier_origin: string | null;
  cors_allowed: boolean;
  role: string;
  can_send_back: boolean;
};

type Preview = {
  count: number;
  photos: number;
  videos: number;
  not_ready: number;
  skipped: number;
  session: { id: number; name: string } | null;
  last_claimed_at: string | null;
  asked: number;
  max: number;
  /** For a session: how many media each scope would send. */
  scopes: Record<SessionScope, number> | null;
  /** Documents this account already started from this session. */
  continuable: Array<{
    handoff_id: string;
    target: HandoffTarget;
    tool_hint: HandoffTool | null;
    claimed_at: string;
    frames: number;
    new: number;
  }>;
};

/** What the dialog was opened on: ids the page holds, or a whole session
 * (resolved by the server, so a paged grid need not hold every id). */
export type HandoffSource =
  | { kind: "ids"; ids: number[]; scope: HandoffScope; /** What the lede calls it ("14 March 2025"). */ label?: string }
  | { kind: "session"; sessionId: number };

const SCOPE_LABEL: Record<SessionScope, string> = { session: "All", picks: "Picks", favourites: "♥" };
const shortTitle = (t: string) => (t.length > 28 ? `${t.slice(0, 27)}…` : t);

const TOOLS: Record<HandoffTool, { label: string; blurb: string; button: string }> = {
  develop: { label: "Develop", blurb: "Photos, RAW and clips, developed one by one.", button: "Open in Develop" },
  studio: { label: "Studio", blurb: "Video and photos, cut into a piece.", button: "Open in Studio" },
  roadtrip: { label: "Trips", blurb: "A day or a span, told as a trip.", button: "Open in Trips" },
  ask: { label: "Let Atelier ask", blurb: "Pick the tool when it opens.", button: "Open in Atelier" },
};

const TOOL_KEY = "winnow.atelier.tool";
const n = (v: number) => v.toLocaleString("en-GB");
const plural = (v: number, one: string, many: string) => `${n(v)} ${v === 1 ? one : many}`;

function rememberedTool(): HandoffTool {
  try {
    const v = localStorage.getItem(TOOL_KEY);
    if (isHandoffTool(v)) return v;
  } catch {
    /* private window: the default */
  }
  return "develop";
}

function OkIcon() {
  return (
    <svg className="handoff-ic is-ok" viewBox="0 0 18 18" role="img" aria-label="OK">
      <path d="M4 9.5l3.2 3L14 5.5" />
    </svg>
  );
}
function NoteIcon() {
  return (
    <svg className="handoff-ic is-note" viewBox="0 0 18 18" role="img" aria-label="Note">
      <circle cx="9" cy="9" r="6.5" />
      <path d="M9 5.5v4M9 12.4v.1" />
    </svg>
  );
}
function BlockIcon() {
  return (
    <svg className="handoff-ic is-block" viewBox="0 0 18 18" role="img" aria-label="Blocked">
      <circle cx="9" cy="9" r="6.5" />
      <path d="M6.5 6.5l5 5M11.5 6.5l-5 5" />
    </svg>
  );
}
function UnknownIcon() {
  return (
    <svg className="handoff-ic is-unknown" viewBox="0 0 18 18" role="img" aria-label="Unknown">
      <circle cx="9" cy="9" r="6.5" strokeDasharray="2.5 2.5" />
    </svg>
  );
}

export default function AtelierHandoffModal({
  source,
  status,
  onClose,
  onSent,
}: {
  source: HandoffSource;
  status: AtelierStatus;
  onClose: () => void;
  /** After a hand-off was written (the host's band re-reads). */
  onSent?: () => void;
}) {
  const [sessionScope, setSessionScope] = useState<SessionScope>("session");
  // "new", or the hand-off whose document this one continues.
  const [continueId, setContinueId] = useState<string>("new");
  const [preview, setPreview] = useState<Preview | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [tool, setTool] = useState<HandoffTool>(rememberedTool);
  const [busy, setBusy] = useState(false);
  // Set when the browser refused the reserved tab: the link is offered instead.
  const [fallback, setFallback] = useState<string | null>(null);
  const dialog = useRef<HTMLDivElement>(null);
  const dismiss = useOverlayDismiss<HTMLDivElement>(() => {
    if (!busy) onClose();
  });

  useEffect(() => {
    dialog.current?.focus();
  }, []);

  // What the body names: the ids the page holds, or a session's scope.
  const named =
    source.kind === "ids"
      ? { asset_ids: source.ids, scope: source.scope }
      : { session_id: source.sessionId, scope: sessionScope };
  const namedKey = JSON.stringify(named);

  useEffect(() => {
    let live = true;
    setError(null);
    fetchJson<Preview>("/api/handoffs/preview", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: namedKey,
    })
      .then((p) => {
        if (!live) return;
        setPreview(p);
        const fits = (t: HandoffTool) => toolFit(t, p.photos, p.videos).ok;
        // The latest document started from here is the likely target
        // ("Add to «…»"); its tool comes with it when it fits these media.
        const latest = p.continuable[0];
        if (latest && latest.tool_hint && fits(latest.tool_hint)) {
          setContinueId(latest.handoff_id);
          setTool(latest.tool_hint);
          return;
        }
        setContinueId("new");
        // The remembered tool may not take these media (whatever `toolFit` refuses):
        // fall to the first one that does, without forgetting the choice.
        setTool((cur) => (fits(cur) ? cur : (HANDOFF_TOOLS.find(fits) ?? cur)));
      })
      .catch((e: Error) => {
        if (live) setError(e.message);
      });
    return () => {
      live = false;
    };
  }, [namedKey]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !busy) {
        e.stopPropagation();
        onClose();
      }
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [busy, onClose]);

  const fit = preview ? toolFit(tool, preview.photos, preview.videos) : null;
  const tooMany = preview ? preview.asked > preview.max : false;
  const blocked = !status.cors_allowed || tooMany || (preview != null && preview.count === 0);
  const canOpen = preview != null && !blocked && fit?.ok === true && !busy && status.atelier_url != null;

  const continuing = preview?.continuable.find((c) => c.handoff_id === continueId) ?? null;

  const pick = (t: HandoffTool) => {
    setTool(t);
    // Another tool is another document: a roll is not continued in Studio.
    if (continuing && continuing.tool_hint !== t) setContinueId("new");
    try {
      localStorage.setItem(TOOL_KEY, t);
    } catch {
      /* a convenience only */
    }
  };

  async function openInAtelier() {
    if (!canOpen || !status.atelier_url) return;
    setBusy(true);
    setError(null);
    // Reserved in the click, sent once the row exists. `opener` is cut so the
    // other site never holds a handle on this window.
    const tab = window.open("about:blank", "_blank");
    if (tab) tab.opener = null;
    try {
      const r = await fetchJson<{ id: string; count: number; skipped: number }>("/api/handoffs", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ...named, tool_hint: tool, continues: continuing?.handoff_id ?? null }),
      });
      onSent?.();
      const url = handoffUrl(status.atelier_url, window.location.host, r.id);
      if (tab) {
        tab.location.href = url;
        onClose();
      } else {
        setFallback(url);
        setBusy(false);
      }
    } catch (e) {
      tab?.close();
      setError((e as Error).message);
      setBusy(false);
    }
  }

  // The count is drawn once, under What (docs/UI-REVIEW.md): the lede says
  // where the media come from, not how many.
  const what =
    source.kind === "session"
      ? "The session"
      : source.label
        ? source.label
        : source.scope === "asset"
          ? preview?.videos
            ? "A video from the viewer"
            : "A frame from the viewer"
          : "The selection";

  return (
    <div className="modal-backdrop" {...dismiss}>
      <div
        ref={dialog}
        className="modal handoff"
        role="dialog"
        aria-modal="true"
        aria-labelledby="handoff-title"
        tabIndex={-1}
        onKeyDown={(e) => {
          if (e.key !== "Escape") e.stopPropagation();
        }}
      >
        <h3 id="handoff-title" className="modal-title">
          Open in Atelier
        </h3>
        <p className="handoff-lede">
          {source.kind === "session" ? (
            <>
              The session <b>{preview?.session?.name ?? ""}</b>
            </>
          ) : (
            <>
              {what}
              {preview?.session && (
                <>
                  {" "}
                  · from the session <b>{preview.session.name}</b>
                </>
              )}
            </>
          )}
        </p>

        {!preview && !error && (
          <div className="handoff-loading">
            <Spinner sm /> Reading {source.kind === "session" ? "the session" : "the selection"}…
          </div>
        )}

        {preview && (
          <>
            <section className="handoff-section">
              <span className="handoff-label">What</span>
              {preview.scopes && (
                <OptionPicker
                  ariaLabel="Which media of the session"
                  value={sessionScope}
                  onChange={setSessionScope}
                  options={(Object.keys(SCOPE_LABEL) as SessionScope[]).map((k) => ({
                    key: k,
                    label: SCOPE_LABEL[k],
                    count: preview.scopes?.[k] ?? 0,
                  }))}
                />
              )}
              <p className="handoff-text">
                {preview.photos > 0 && preview.videos > 0 ? (
                  <>
                    <b>{plural(preview.count, "medium", "media")}</b> —{" "}
                    {plural(preview.photos, "photo", "photos")} · {plural(preview.videos, "video", "videos")}
                  </>
                ) : preview.videos > 0 ? (
                  <b>{plural(preview.videos, "video", "videos")}</b>
                ) : (
                  <b>{plural(preview.photos, "photo", "photos")}</b>
                )}
              </p>
            </section>

            <fieldset className="handoff-section">
              <legend className="handoff-label">Where in Atelier</legend>
              <div className="handoff-tools">
                {HANDOFF_TOOLS.map((t) => {
                  const f = toolFit(t, preview.photos, preview.videos);
                  const on = t === tool;
                  return (
                    <label
                      key={t}
                      className={`handoff-tool${on ? " is-on" : ""}${f.ok ? "" : " is-off"}`}
                      title={f.ok ? undefined : f.why}
                    >
                      <input
                        type="radio"
                        name="handoff-tool"
                        checked={on}
                        disabled={!f.ok}
                        onChange={() => pick(t)}
                      />
                      <span className="handoff-tool-name">{TOOLS[t].label}</span>
                      <span className="handoff-tool-blurb">{f.ok ? (f.note ?? TOOLS[t].blurb) : f.why}</span>
                    </label>
                  );
                })}
              </div>
            </fieldset>

            {preview.continuable.length > 0 && (
              <fieldset className="handoff-section">
                <legend className="handoff-label">Continue or start</legend>
                <div className="handoff-into">
                  {preview.continuable.map((c) => {
                    const fits = c.tool_hint == null || toolFit(c.tool_hint, preview.photos, preview.videos).ok;
                    return (
                      <label key={c.handoff_id} className={`handoff-into-row${fits ? "" : " is-off"}`}>
                        <input
                          type="radio"
                          name="handoff-into"
                          checked={continueId === c.handoff_id}
                          disabled={!fits}
                          onChange={() => {
                            setContinueId(c.handoff_id);
                            if (c.tool_hint) setTool(c.tool_hint);
                          }}
                        />
                        <span className="handoff-into-text">
                          <span className="handoff-into-title">Add to «{c.target.title}»</span>
                          <span className="handoff-into-meta">
                            {c.tool_hint ? TOOLS[c.tool_hint].label : c.target.kind} · last opened{" "}
                            {formatRelativeTime(c.claimed_at)} · {plural(c.frames, "medium", "media")} sent
                          </span>
                        </span>
                        <span className="handoff-into-new">
                          {c.new > 0 ? `+${n(c.new)} new` : "nothing new"}
                        </span>
                      </label>
                    );
                  })}
                  <label className="handoff-into-row">
                    <input
                      type="radio"
                      name="handoff-into"
                      checked={continueId === "new"}
                      onChange={() => setContinueId("new")}
                    />
                    <span className="handoff-into-title">Start a new one</span>
                  </label>
                </div>
              </fieldset>
            )}

            <section className="handoff-section">
              <span className="handoff-label">Checks</span>
              <ul className="handoff-checks">
                {status.cors_allowed ? (
                  <li>
                    <OkIcon />
                    <span>
                      Atelier is at <code>{status.atelier_origin}</code>, and that origin may call this instance
                      back.
                    </span>
                  </li>
                ) : (
                  <li className="is-block">
                    <BlockIcon />
                    <span>
                      <b>Atelier could not call this instance back.</b> <code>{status.atelier_origin}</code> is not
                      in <code>CORS_ALLOWED_ORIGINS</code>. Add it to the instance's environment and restart it
                      (Settings › Instance shows both).
                    </span>
                  </li>
                )}
                {tooMany && (
                  <li className="is-block">
                    <BlockIcon />
                    <span>
                      A hand-off takes at most {n(preview.max)} media; this selection has {n(preview.asked)}.
                      Narrow it first.
                    </span>
                  </li>
                )}
                {preview.count === 0 && (
                  <li className="is-block">
                    <BlockIcon />
                    <span>None of these media is still in the library.</span>
                  </li>
                )}
                <li>
                  {status.can_send_back ? <OkIcon /> : <NoteIcon />}
                  <span>
                    {status.can_send_back
                      ? "You are an editor: a finished edit can come back and stay linked to its frame."
                      : "You are a viewer. Atelier can open these, but a finished edit cannot come back from your account."}
                  </span>
                </li>
                {preview.not_ready > 0 && (
                  <li>
                    <NoteIcon />
                    <span>
                      {plural(preview.not_ready, "medium has", "media have")} no proxy yet. Atelier shows{" "}
                      {preview.not_ready === 1 ? "it" : "them"} when ready.
                    </span>
                  </li>
                )}
                {preview.skipped > 0 && (
                  <li>
                    <NoteIcon />
                    <span>
                      {plural(preview.skipped, "medium is", "media are")} in the Trash or gone, and stay
                      behind.
                    </span>
                  </li>
                )}
                <li className="is-unknown">
                  <UnknownIcon />
                  <span>
                    {preview.last_claimed_at
                      ? `Atelier last answered for your account ${formatRelativeTime(preview.last_claimed_at)}.`
                      : "Atelier has never answered for your account; the first time, it asks you to allow this instance."}{" "}
                    Whether <i>this browser</i> is connected, Atelier checks when it opens.
                  </span>
                </li>
              </ul>
            </section>
          </>
        )}

        {error && <p className="handoff-error">{error}</p>}
        {fallback && (
          <p className="handoff-text">
            The browser kept the new tab closed.{" "}
            <a href={fallback} target="_blank" rel="noopener noreferrer" onClick={onClose}>
              Open the hand-off in Atelier
            </a>
          </p>
        )}

        <div className="modal-actions">
          <span className="handoff-foot">
            {blocked && preview
              ? "Fix the blocked check first: Atelier would open on an error."
              : "Opens a new tab. The link names this instance and a hand-off, nothing else."}
          </span>
          <button type="button" className="btn" onClick={onClose} disabled={busy}>
            Cancel
          </button>
          <button type="button" className="btn btn-primary" onClick={openInAtelier} disabled={!canOpen}>
            {busy ? <Spinner sm /> : null}
            {continuing
              ? `Add to «${shortTitle(continuing.target.title)}» in ${TOOLS[tool].label}`
              : TOOLS[tool].button}{" "}
            ↗
          </button>
        </div>
      </div>
    </div>
  );
}
