"use client";

// Who is looking, and the sizes this instance makes its previews at — read once
// by the root layout and handed to every client component that decides what to
// offer. A viewer account (lib/authz.ts) is refused every write by the proxy,
// so it is shown none: the menus come down to Download and Open in Atelier.
// This hides what would answer 403; it protects nothing by itself.
//
// `router.refresh()` and a client navigation do not re-render the root layout
// (FeaturesProvider.tsx), so the role seeded before a sign-in would outlive it:
// it is read again on the way out of /login.
import { usePathname } from "next/navigation";
import { createContext, useContext, useEffect, useMemo, useRef, useState } from "react";
import type { UserRole } from "@/lib/authz";
import { DEFAULT_SIZES, type DownloadSizes } from "@/lib/downloadPlan";

type AppContextValue = { role: UserRole | null; sizes: DownloadSizes };
const AppContext = createContext<AppContextValue>({ role: null, sizes: DEFAULT_SIZES });

export function AppProvider({
  role: seeded,
  sizes,
  children,
}: AppContextValue & { children: React.ReactNode }) {
  const [role, setRole] = useState(seeded);
  const pathname = usePathname();
  const signedOut = useRef(seeded == null);

  useEffect(() => {
    if (pathname === "/login") {
      signedOut.current = true;
      return;
    }
    if (!signedOut.current) return;
    signedOut.current = false;
    let alive = true;
    fetch("/api/auth/me")
      .then((r) => (r.ok ? r.json() : null))
      .then((d: { user?: { role?: UserRole } } | null) => {
        if (alive && d?.user?.role) setRole(d.user.role);
      })
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, [pathname]);

  const { light, video } = sizes;
  const value = useMemo(() => ({ role, sizes: { light, video } }), [role, light, video]);
  return <AppContext.Provider value={value}>{children}</AppContext.Provider>;
}

/** False for a viewer account. An unknown role reads as true: the proxy is the
 *  judge, and an editor must not lose their verbs to a failed read. */
export function useCanEdit(): boolean {
  return useContext(AppContext).role !== "viewer";
}

export function useDownloadSizes(): DownloadSizes {
  return useContext(AppContext).sizes;
}
