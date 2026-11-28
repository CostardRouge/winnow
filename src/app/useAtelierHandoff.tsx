"use client";

// "Open in Atelier…" for a host surface (the Gallery, a session): one hook that
// says whether the verb exists here and holds the dialog. A host passes
// `open` to its bulk bar and its viewer — undefined while the instance has no
// ATELIER_URL, which hides the entry, like every opt-in action — and renders
// `modal` once. docs/ATELIER-HANDOFF.md.
import { type ReactNode, useCallback, useEffect, useState } from "react";
import { fetchJson } from "@/lib/fetchJson";
import type { HandoffScope } from "@/lib/handoffRules";
import AtelierHandoffModal, { type AtelierStatus } from "./AtelierHandoffModal";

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

export function useAtelierHandoff(): {
  open: ((ids: number[], scope: HandoffScope) => void) | undefined;
  modal: ReactNode;
} {
  const [status, setStatus] = useState<AtelierStatus | null>(null);
  const [flow, setFlow] = useState<{ ids: number[]; scope: HandoffScope } | null>(null);

  useEffect(() => {
    let live = true;
    void loadStatus().then((s) => {
      if (live) setStatus(s);
    });
    return () => {
      live = false;
    };
  }, []);

  const open = useCallback((ids: number[], scope: HandoffScope) => {
    if (ids.length > 0) setFlow({ ids, scope });
  }, []);

  return {
    open: status?.enabled ? open : undefined,
    modal:
      flow && status?.enabled ? (
        <AtelierHandoffModal ids={flow.ids} scope={flow.scope} status={status} onClose={() => setFlow(null)} />
      ) : null,
  };
}
