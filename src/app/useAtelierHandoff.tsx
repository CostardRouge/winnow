"use client";

// "Open in Atelier…" for a host surface (the Gallery, a session): one hook that
// says whether the verb exists here and holds the dialog. A host passes `open`
// to its bulk bar and its viewer, and a session `openSession` to its ⋯ —
// undefined while the instance has no ATELIER_URL, which hides the entry, like
// every opt-in action — and renders `modal` once. `version` moves after each
// hand-off, so the "In Atelier" band re-reads. docs/ATELIER-HANDOFF.md.
import { type ReactNode, useCallback, useEffect, useState } from "react";
import { fetchJson } from "@/lib/fetchJson";
import type { HandoffScope } from "@/lib/handoffRules";
import AtelierHandoffModal, { type AtelierStatus, type HandoffSource } from "./AtelierHandoffModal";

// Read once per page load and shared by every host on it: the answer only
// changes with a restart (ATELIER_URL is an environment variable).
let statusPromise: Promise<AtelierStatus | null> | null = null;
function loadStatus(): Promise<AtelierStatus | null> {
  statusPromise ??= fetchJson<AtelierStatus>("/api/handoffs/status").catch(() => {
    // An older server or a blip: no verb, and ask again on the next page.
    statusPromise = null;
    return null;
  });
  return statusPromise;
}

/** Atelier's status for this page, or null while unknown or off. */
export function useAtelierStatus(): AtelierStatus | null {
  const [status, setStatus] = useState<AtelierStatus | null>(null);
  useEffect(() => {
    let live = true;
    void loadStatus().then((s) => {
      if (live) setStatus(s);
    });
    return () => {
      live = false;
    };
  }, []);
  return status?.enabled ? status : null;
}

export function useAtelierHandoff(): {
  open: ((ids: number[], scope: HandoffScope, label?: string) => void) | undefined;
  openSession: ((sessionId: number) => void) | undefined;
  modal: ReactNode;
  /** Moves after each hand-off written, for a band to re-read. */
  version: number;
} {
  const status = useAtelierStatus();
  const [source, setSource] = useState<HandoffSource | null>(null);
  const [version, setVersion] = useState(0);

  const open = useCallback((ids: number[], scope: HandoffScope, label?: string) => {
    if (ids.length > 0) setSource({ kind: "ids", ids, scope, label });
  }, []);
  const openSession = useCallback((sessionId: number) => {
    setSource({ kind: "session", sessionId });
  }, []);

  return {
    open: status ? open : undefined,
    openSession: status ? openSession : undefined,
    version,
    modal:
      source && status ? (
        <AtelierHandoffModal
          source={source}
          status={status}
          onClose={() => setSource(null)}
          onSent={() => setVersion((v) => v + 1)}
        />
      ) : null,
  };
}
