// « Sign in with Sésame », the button every app of the house shows to send
// someone to Sésame — COPIED from Sésame's reference (/brand on Sésame, its
// src/lib/signin-button.ts and docs/sign-in-button.md), never redrawn here and
// never loaded from Sésame: this door must still draw on the day Sésame is
// down, when the password below it is the way in. Its CSS is the
// `.sesame-button` block of globals.css, copied the same way. To change the
// button, change Sésame's reference first, then copy it again.

export type SesameVariant = "ink" | "paper" | "outline";

export function SesameButton({
  href,
  variant = "ink",
  size,
  wide = false,
  label = "Sign in with Sésame",
}: {
  href: string;
  variant?: SesameVariant;
  size?: "lg";
  wide?: boolean;
  label?: string;
}) {
  const cls = ["sesame-button", variant === "ink" ? "" : variant, size ?? "", wide ? "wide" : ""]
    .filter(Boolean)
    .join(" ");
  return (
    <a className={cls} href={href}>
      <svg className="sesame-arch" viewBox="14 14 36 36" width="22" height="22" aria-hidden="true">
        <path
          d="M22 46V30a10 10 0 0 1 20 0v16"
          fill="none"
          stroke="currentColor"
          strokeWidth="5"
          strokeLinecap="round"
        />
        <circle cx="32" cy="38" r="4" fill="#d9442a" />
      </svg>
      <span>{label}</span>
    </a>
  );
}
