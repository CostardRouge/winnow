"use client";

// "In Atelier" — what a session, and a frame, remember of the hand-offs
// (docs/ATELIER-HANDOFF.md §4.4, the band and the viewer line on the
// "Winnow — Open in Atelier" canvas).
//
// Winnow stores the pointer Atelier handed back ({kind, id, title, route}) and
// its own lineage, and nothing that describes the edit: a row is a title, a
// tool, when, how many media were sent, how many finals came back
// (assets.original_asset_id, on the session's band — the viewer already
// shows a frame's edits), and a link. Others' documents are a count per
// person, never a link — they live in that person's own Atelier bucket (H1).
// A document Atelier started from its own picker shows once Atelier REGISTERS
// it (POST /api/handoffs/register, H2); the band says so rather than claim to
// know everything.
import { useCallback, useEffect, useState } from "react";
import { fetchJson } from "@/lib/fetchJson";
import { formatRelativeTime } from "@/lib/format";
import { type HandoffTarget, type HandoffTool, handoffUrl, targetUrl } from "@/lib/handoffRules";
import { useAtelierStatus } from "./useAtelierHandoff";

const TOOL_LABEL: Record<HandoffTool, string> = {
  develop: "Develop",
  studio: "Studio",
  roadtrip: "Trips",
  ask: "Atelier",
};
const n = (v: number) => v.toLocaleString("en-GB");
const plural = (v: number, one: string, many: string) => `${n(v)} ${v === 1 ? one : many}`;
const toolOf = (hint: HandoffTool | null, target?: HandoffTarget) =>
  hint ? TOOL_LABEL[hint] : (target?.kind ?? "Atelier");

type SessionBand = {
  docs: Array<{
    handoff_id: string;
    target: HandoffTarget;
    tool_hint: HandoffTool | null;
    first_sent_at: string;
    last_claimed_at: string;
    from_atelier: boolean;
    frames: number;
    finals: number;
  }>;
  pending: Array<{ handoff_id: string; tool_hint: HandoffTool | null; created_at: string; frames: number }>;
  others: Array<{ name: string; docs: number }>;
  finals: number;
};

function ExternalIcon() {
  return (
    <svg className="inat-ext" viewBox="0 0 14 14" aria-hidden="true">
      <path d="M5 2.5h6.5V9M11.5 2.5L3 11" />
    </svg>
  );
}

/** The band under a session's toolbar. Renders nothing until there is
 * something to say, and nothing when the instance has no ATELIER_URL. */
export function InAtelierBand({ sessionId, refreshKey = 0 }: { sessionId: number; refreshKey?: number }) {
  const status = useAtelierStatus();
  const [band, setBand] = useState<SessionBand | null>(null);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      setBand(await fetchJson<SessionBand>(`/api/handoffs?session_id=${sessionId}`));
      setError(null);
    } catch (e) {
      setError((e as Error).message);
    }
  }, [sessionId]);

  useEffect(() => {
    if (status) void load();
    // refreshKey: a hand-off was just written from this page.
  }, [status, load, refreshKey]);

  if (!status?.atelier_url) return null;
  if (error) return <p className="inat-error">In Atelier: {error}</p>;
  if (!band) return null;
  const { docs, pending, others } = band;
  if (docs.length === 0 && pending.length === 0 && others.length === 0) return null;
  const atelier = status.atelier_url;

  async function forget(id: string) {
    try {
      await fetch(`/api/handoffs/${id}`, { method: "DELETE" });
    } finally {
      void load();
    }
  }

  const sent = docs.length + pending.length;
  return (
    <section className="inat-band" aria-labelledby="inat-title">
      <div className="inat-head">
        <h2 id="inat-title" className="inat-title">
          In Atelier
        </h2>
        <span className="inat-sum">
          {n(sent)} from this session
          {band.finals > 0 && <> · {plural(band.finals, "final back", "finals back")}</>}
        </span>
      </div>
      <ul className="inat-rows">
        {docs.map((d) => {
          const href = targetUrl(atelier, d.target.route);
          return (
            <li key={d.handoff_id} className="inat-row">
              <span className="inat-main">
                <span className="inat-name">«{d.target.title}»</span>
                <span className="inat-meta">
                  {toolOf(d.tool_hint, d.target)} ·{" "}
                  {d.from_atelier
                    ? `started in Atelier ${formatRelativeTime(d.first_sent_at)}`
                    : `sent ${formatRelativeTime(d.first_sent_at)}`}{" "}
                  · last opened {formatRelativeTime(d.last_claimed_at)}
                </span>
              </span>
              <span className="inat-num">
                {plural(d.frames, "medium", "media")} {d.from_atelier ? "in it" : "sent"}
              </span>
              <span className={`inat-num${d.finals > 0 ? " is-back" : ""}`}>
                {d.finals > 0 ? plural(d.finals, "final back", "finals back") : "No final yet"}
              </span>
              <span className="inat-acts">
                {href && (
                  <a className="btn btn-sm" href={href} target="_blank" rel="noopener noreferrer">
                    Open <ExternalIcon />
                  </a>
                )}
              </span>
            </li>
          );
        })}
        {pending.map((p) => (
          <li key={p.handoff_id} className="inat-row is-pending">
            <span className="inat-main">
              <span className="inat-name">Sent, not opened yet</span>
              <span className="inat-meta">
                {toolOf(p.tool_hint)} · {formatRelativeTime(p.created_at)} · dropped after 30 days if never opened
              </span>
            </span>
            <span className="inat-num">{plural(p.frames, "medium", "media")} sent</span>
            <span className="inat-num">—</span>
            <span className="inat-acts">
              <button type="button" className="btn btn-sm" onClick={() => void forget(p.handoff_id)}>
                Forget
              </button>
              <a
                className="btn btn-sm"
                href={handoffUrl(atelier, window.location.host, p.handoff_id)}
                target="_blank"
                rel="noopener noreferrer"
              >
                Open again <ExternalIcon />
              </a>
            </span>
          </li>
        ))}
      </ul>
      <p className="inat-foot">
        {others.length > 0 && (
          <>
            {others
              .map((o) => `${plural(o.docs, "document", "documents")} by ${o.name}`)
              .join(", ")}
            , kept in their own Atelier.{" "}
          </>
        )}
        A document started in Atelier itself shows here once Atelier reports it.
      </p>
    </section>
  );
}

type FrameLine = {
  docs: Array<{ handoff_id: string; target: HandoffTarget; tool_hint: HandoffTool | null; last_claimed_at: string }>;
};

/** The viewer's info-sheet line for one frame: the Atelier documents it went
 * to, each a link. Its edits that came back are not repeated here — the info
 * sheet's Edit block already shows them. Nothing when there is no document. */
export function InAtelierLine({ assetId }: { assetId: number }) {
  const status = useAtelierStatus();
  const [line, setLine] = useState<FrameLine | null>(null);

  useEffect(() => {
    if (!status) return;
    let live = true;
    setLine(null);
    fetchJson<FrameLine>(`/api/handoffs?asset_id=${assetId}`)
      .then((l) => {
        if (live) setLine(l);
      })
      .catch(() => {
        /* the line is a convenience; the viewer works without it */
      });
    return () => {
      live = false;
    };
  }, [status, assetId]);

  if (!status?.atelier_url || !line || line.docs.length === 0) return null;
  const atelier = status.atelier_url;
  return (
    <div className="viewer-similar inat-line">
      <div className="viewer-similar-label">In Atelier · in {plural(line.docs.length, "document", "documents")}</div>
      {line.docs.map((d) => {
        const href = targetUrl(atelier, d.target.route);
        return href ? (
          <a key={d.handoff_id} className="inat-doc" href={href} target="_blank" rel="noopener noreferrer">
            <span className="inat-doc-text">
              <span className="inat-doc-name">«{d.target.title}»</span>
              <span className="inat-doc-meta">
                {toolOf(d.tool_hint, d.target)} · opened {formatRelativeTime(d.last_claimed_at)}
              </span>
            </span>
            <ExternalIcon />
          </a>
        ) : null;
      })}
    </div>
  );
}
