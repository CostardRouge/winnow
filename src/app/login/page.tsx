import { Suspense } from "react";
import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { usersExist } from "@/lib/auth";
import { config } from "@/lib/config";
import { APP_VERSION } from "@/lib/version";
import { SIGNED_OUT_PARAM, type LoginDoors, straightToSesame } from "@/lib/loginDoors";
import { safeNext } from "@/lib/sesameFlow";
import LoginForm from "./LoginForm";

// Standalone sign-in screen (the request guard bounces every unauthenticated
// visit here). On a fresh install — no account yet — the same screen becomes
// the first-run "create the admin" form (cf. /api/auth/setup). With Sésame as
// the only door (PASSWORD_LOGIN_ENABLED=false) a visit does not stop here: it
// goes straight to Sésame, unless it is a sign-out or a failed round trip
// (lib/loginDoors.ts says why).
export const metadata: Metadata = { title: "Sign in" };
// The doors are read from the environment: never bake CI's into the build.
export const dynamic = "force-dynamic";

type Search = Record<string, string | string[] | undefined>;

export default async function LoginPage({ searchParams }: { searchParams: Promise<Search> }) {
  const params = await searchParams;
  const first = (key: string) => {
    const v = params[key];
    return typeof v === "string" ? v : null;
  };
  const doors: LoginDoors = { password: config.passwordLogin, sesame: Boolean(config.sesame) };
  const visit = { sesameError: first("sesame"), signedOut: first(SIGNED_OUT_PARAM) !== null };
  // usersExist() is a query: asked only when everything else already says go.
  if (straightToSesame(doors, visit) && straightToSesame(doors, { ...visit, setupNeeded: !(await usersExist()) }))
    redirect(`/api/auth/sesame/login?next=${encodeURIComponent(safeNext(first("next")))}`);

  return (
    // Suspense: LoginForm reads useSearchParams (the ?next= return path).
    <Suspense>
      <LoginForm doors={doors} version={APP_VERSION} />
    </Suspense>
  );
}
