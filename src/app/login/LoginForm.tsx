"use client";

// Sign-in / first-run form. Two modes on one screen, decided by the server:
//   * setup  (no account exists yet): create the first admin, signed in on the
//     spot — so a fresh install never needs a CLI detour;
//   * login  (normal life): back to the page the visit was headed to (?next=,
//     path-only) once signed in.
// When the instance knows Sésame, its button is the door and the password is
// « another way in » behind a « use a password instead » link — the house's
// pattern B (Sésame's docs/sign-in-button.md), kept for the day Sésame is
// down. With PASSWORD_LOGIN_ENABLED=false (pattern A) there is no password at
// all: this page is only reached after a sign-out or a failed round trip
// (page.tsx sends every other visit straight to Sésame). The setup form is the
// exception: it shows whatever the doors (lib/loginDoors.ts).
//
// The look is option A of the sign-in lab (2026-11-30, docs/memory/frontend.md):
// no card, the sieve on the paper beside « Winnow » upright, ONE sentence that
// says where the person stands, the button, the version at the foot.
import { useEffect, useState, type FormEvent } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { SieveGlyph, Spinner } from "../ui";
import { SesameButton } from "./SesameButton";
import { SIGNED_OUT_PARAM, type LoginDoors, passwordFields } from "@/lib/loginDoors";
import { sesameMessage } from "@/lib/sesameMessages";

type Mode = "loading" | "login" | "setup";

// Only ever navigate inside the app: a same-site path, never a full URL.
function safeNext(raw: string | null): string {
  if (!raw || !raw.startsWith("/") || raw.startsWith("//")) return "/library";
  return raw;
}

export default function LoginForm({ doors, version }: { doors: LoginDoors; version: string }) {
  const router = useRouter();
  const params = useSearchParams();
  const next = safeNext(params.get("next"));
  // ?sesame=… : how the last round trip to Sésame ended (lib/sesameMessages).
  const message = sesameMessage(params.get("sesame"), doors.password);
  const signedOut = params.get(SIGNED_OUT_PARAM) !== null;

  const [mode, setMode] = useState<Mode>("loading");
  // Sésame's button: never on the first-run form (no account to sign in yet).
  const withSesame = doors.sesame && mode !== "setup";
  const [opened, setOpened] = useState(false);
  const fields = passwordFields(doors, { setup: mode === "setup", opened });
  const [username, setUsername] = useState("");
  const [displayName, setDisplayName] = useState("");
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let alive = true;
    fetch("/api/auth/setup")
      .then((r) => r.json())
      .then((d) => {
        if (!alive) return;
        setMode(d?.setupNeeded ? "setup" : "login");
      })
      .catch(() => {
        if (alive) setMode("login");
      });
    return () => {
      alive = false;
    };
  }, []);

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (busy || mode === "loading") return;
    setError(null);
    if (mode === "setup" && password !== confirm) {
      setError("Passwords do not match");
      return;
    }
    setBusy(true);
    try {
      const url = mode === "setup" ? "/api/auth/setup" : "/api/auth/login";
      const body =
        mode === "setup"
          ? { username, password, displayName: displayName || undefined }
          : { username, password };
      const r = await fetch(url, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });
      const data = await r.json().catch(() => null);
      if (!r.ok) {
        setError(
          (data && typeof data.error === "string" && data.error) ||
            `Sign-in failed (HTTP ${r.status})`,
        );
        return;
      }
      router.replace(next);
      router.refresh();
    } catch {
      setError("Network error — is the server reachable?");
    } finally {
      setBusy(false);
    }
  }

  return (
    <main className="signin">
      <form className="signin-col" onSubmit={submit}>
        <h1 className="signin-lockup">
          <SieveGlyph size={30} tone="paper" />
          <span>Winnow</span>
        </h1>

        {/* Where the person stands — never « Sign in » above a button that
            already says it. */}
        <p className="signin-state">
          {mode === "setup" ? (
            <>
              Welcome.
              <small>No account exists yet. Create the administrator to get started.</small>
            </>
          ) : signedOut ? (
            <>
              You are signed out.
              <small>Sign in again to get back to your library.</small>
            </>
          ) : (
            "Sign in to your library."
          )}
        </p>

        {/* A plain link: the round trip is a full navigation, never a fetch.
            An account must have linked Sésame once (account menu → Link
            Sésame); until then the callback comes back with ?sesame=unlinked,
            which says so under the button. */}
        {withSesame && (
          <SesameButton href={`/api/auth/sesame/login?next=${encodeURIComponent(next)}`} size="lg" wide />
        )}
        {withSesame && message && (
          <div className="signin-note" role="alert">
            {message}
          </div>
        )}

        {fields === "link" && (
          <p className="signin-alt">
            or{" "}
            <button type="button" onClick={() => setOpened(true)}>
              use a password instead
            </button>
          </p>
        )}

        {fields === "shown" && (
          <>
            {withSesame && <div className="login-or">or with a password</div>}
            <label className="login-label" htmlFor="login-username">
              Username
            </label>
            <input
              id="login-username"
              className="input"
              value={username}
              onChange={(e) => setUsername(e.target.value)}
              autoComplete="username"
              autoCapitalize="none"
              autoCorrect="off"
              // Opened from the link: the person is here to type.
              autoFocus={opened}
              required
              disabled={mode === "loading"}
            />

            {mode === "setup" && (
              <>
                <label className="login-label" htmlFor="login-display">
                  Display name <span className="hint">(optional)</span>
                </label>
                <input
                  id="login-display"
                  className="input"
                  value={displayName}
                  onChange={(e) => setDisplayName(e.target.value)}
                  autoComplete="name"
                />
              </>
            )}

            <label className="login-label" htmlFor="login-password">
              Password
            </label>
            <input
              id="login-password"
              className="input"
              type="password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              autoComplete={mode === "setup" ? "new-password" : "current-password"}
              minLength={mode === "setup" ? 8 : undefined}
              required
              disabled={mode === "loading"}
            />

            {mode === "setup" && (
              <>
                <label className="login-label" htmlFor="login-confirm">
                  Confirm password
                </label>
                <input
                  id="login-confirm"
                  className="input"
                  type="password"
                  value={confirm}
                  onChange={(e) => setConfirm(e.target.value)}
                  autoComplete="new-password"
                  minLength={8}
                  required
                />
              </>
            )}

            {error && (
              <div className="signin-note" role="alert">
                {error}
              </div>
            )}

            {/* Secondary beside Sésame, the primary action when it is the door. */}
            <button
              className={withSesame ? "btn login-submit" : "btn btn-primary login-submit"}
              type="submit"
              disabled={busy || mode === "loading"}
            >
              {busy ? (
                <Spinner sm />
              ) : mode === "setup" ? (
                "Create admin & sign in"
              ) : (
                "Sign in"
              )}
            </button>
          </>
        )}
      </form>
      <footer className="signin-foot">Winnow {version}</footer>
    </main>
  );
}
