import { useId } from "react";

/**
 * The IMD PICKS mark: a "P" drawn in one emerald-to-cyan stroke, a gold dot held in its bowl (the game you
 * picked) and a tick below it (the Swarm's call). The same geometry is used in favicon.svg and og.svg.
 */
export function LogoMark({ size = 30 }: { size?: number }) {
  const id = useId().replace(/:/g, "");
  return (
    <svg className="logo-mark" width={size} height={size} viewBox="0 0 64 64" aria-hidden="true" focusable="false">
      <defs>
        <linearGradient id={`lg${id}`} x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor="#2EE6A0" />
          <stop offset="1" stopColor="#46CDF2" />
        </linearGradient>
      </defs>
      <rect x="1" y="1" width="62" height="62" rx="16" fill="#0D141B" stroke="#1E2B36" strokeWidth="2" />
      <path d="M19 50V14h13a12 12 0 0 1 0 24H19" fill="none" stroke={`url(#lg${id})`} strokeWidth="6" strokeLinecap="round" strokeLinejoin="round" />
      <circle cx="31" cy="26" r="4.5" fill="#F2C14E" />
      <path d="M36 46.5l5 4.5 10-12" fill="none" stroke={`url(#lg${id})`} strokeWidth="5" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

/** Mark plus wordmark. The wordmark is live text, so it stays crisp and readable by screen readers. */
export function Logo() {
  return (
    <span className="logo">
      <LogoMark />
      <span className="logo-word">IMD <span className="logo-accent">PICKS</span></span>
    </span>
  );
}
