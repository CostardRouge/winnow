"use client";

// "Download ▸" inside a media's menu, and the panel of formats it opens — the
// form the maintainer chose over a dialog for ONE media: two gestures, no
// question left on screen. Hover opens it with a mouse, a tap or Enter
// everywhere. It opens beside its row, to whichever side has the room; with
// room on neither (a phone) it unfolds in place, under the row.
//
// It renders INSIDE the menu that hosts it (never a portal): both hosts close
// on a press outside their own element, and a portalled panel would be outside.
import { useEffect, useLayoutEffect, useRef, useState, type KeyboardEvent } from "react";
import { assetDownloads, type DownloadEntry, type DownloadRow } from "@/lib/downloadPlan";
import { useDownloadSizes } from "./AppContext";
import { downloadOne } from "./downloads";

/** Which menu it sits in: the class prefix of its rows. */
type Skin = "ctx" | "vbar-menu";

/** Long enough to cross the gap diagonally, short enough not to linger. */
const LEAVE_MS = 220;
const GUTTER = 8;

export function DownloadEntries({
  asset,
  skin,
  onDone,
}: {
  asset: DownloadRow;
  skin: Skin;
  onDone: () => void;
}) {
  const entries = assetDownloads(asset, useDownloadSizes());
  const pick = (e: DownloadEntry) => {
    onDone();
    void downloadOne(e);
  };
  return entries.map((e) => (
    <div key={e.key} role="none">
      {e.sep && <div className={`${skin}-sep`} role="separator" />}
      <button type="button" role="menuitem" className={`${skin}-item`} onClick={() => pick(e)}>
        <span className="ctx-item-text">
          {e.label}
          <span className="ctx-item-hint">{e.hint}</span>
        </span>
      </button>
    </div>
  ));
}

export default function DownloadSubmenu({
  asset,
  skin,
  onDone,
}: {
  asset: DownloadRow;
  skin: Skin;
  /** Close the menu this sits in. */
  onDone: () => void;
}) {
  const [open, setOpen] = useState(false);
  const [place, setPlace] = useState<{ side: "right" | "left" | "inline"; dy: number } | null>(null);
  const row = useRef<HTMLButtonElement>(null);
  const panel = useRef<HTMLDivElement>(null);
  const leaving = useRef<ReturnType<typeof setTimeout> | null>(null);
  const focusFirst = useRef(false);

  const stay = () => {
    if (leaving.current) clearTimeout(leaving.current);
    leaving.current = null;
  };
  useEffect(() => stay, []);

  const close = () => {
    stay();
    setOpen(false);
    setPlace(null);
  };

  useLayoutEffect(() => {
    if (!open || place) return;
    const r = row.current?.getBoundingClientRect();
    const p = panel.current?.getBoundingClientRect();
    if (!r || !p) return;
    const side =
      r.right + p.width + GUTTER <= window.innerWidth ? "right" : r.left - p.width >= GUTTER ? "left" : "inline";
    // Level with its row, pushed up as far as the bottom edge asks.
    const over = r.top + p.height + GUTTER - window.innerHeight;
    setPlace({ side, dy: Math.max(GUTTER - r.top, Math.min(0, -over)) });
  }, [open, place]);

  useEffect(() => {
    if (!place) return;
    if (place.side === "inline") panel.current?.scrollIntoView({ block: "nearest" });
    if (focusFirst.current) panel.current?.querySelector("button")?.focus();
    focusFirst.current = false;
  }, [place]);

  // Keys this menu acts on stop here: the viewer behind it steps to the next
  // frame on an arrow, and the host closes whole on Escape.
  const onKeyDown = (e: KeyboardEvent) => {
    const buttons = [...(panel.current?.querySelectorAll("button") ?? [])];
    const at = buttons.indexOf(document.activeElement as HTMLButtonElement);
    if (e.key === "ArrowRight" && !open) {
      focusFirst.current = true;
      setOpen(true);
    } else if (open && (e.key === "ArrowLeft" || e.key === "Escape")) {
      close();
      row.current?.focus();
    } else if (open && at >= 0 && (e.key === "ArrowDown" || e.key === "ArrowUp")) {
      buttons[(at + (e.key === "ArrowDown" ? 1 : buttons.length - 1)) % buttons.length].focus();
    } else return;
    e.preventDefault();
    e.stopPropagation();
  };

  return (
    <div
      className="menu-sub"
      role="none"
      onKeyDown={onKeyDown}
      onPointerEnter={(e) => {
        if (e.pointerType !== "mouse") return;
        stay();
        setOpen(true);
      }}
      onPointerLeave={(e) => {
        // Unfolded in place there is no gap to cross: a tap closes it.
        if (e.pointerType !== "mouse" || place?.side === "inline") return;
        leaving.current = setTimeout(close, LEAVE_MS);
      }}
    >
      <button
        ref={row}
        type="button"
        role="menuitem"
        className={`${skin}-item${open ? " is-open" : ""}`}
        aria-haspopup="menu"
        aria-expanded={open}
        onClick={(e) => {
          // A mouse opened it by hovering: its click must not close it again.
          // `detail` is 0 for a click made from the keyboard.
          const byHover = (e.nativeEvent as PointerEvent).pointerType === "mouse" && e.detail > 0;
          focusFirst.current = e.detail === 0;
          if (open && !byHover) close();
          else setOpen(true);
        }}
      >
        <span className={`${skin}-ic`}>⇩</span> Download
        <span className="menu-sub-caret" aria-hidden>
          ›
        </span>
      </button>
      {open && (
        <div
          ref={panel}
          role="menu"
          aria-label="Download"
          className={`menu-fly is-${skin === "ctx" ? "paper" : "dark"} is-${place?.side ?? "measuring"}`}
          style={place && place.side !== "inline" ? { top: place.dy } : undefined}
        >
          <DownloadEntries asset={asset} skin={skin} onDone={onDone} />
        </div>
      )}
    </div>
  );
}
