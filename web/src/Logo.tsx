import { useId } from "react";

/** KRank mark: a magnifier with a query linked to its nearest products inside: search by nearest neighbours. */
export default function Logo({ size = 36, title = "KRank Search" }: { size?: number; title?: string }) {
  const gradient = `kr-${useId().replace(/:/g, "")}`;
  return (
    <svg width={size} height={size} viewBox="0 0 64 64" role="img" aria-label={title}>
      <defs>
        <linearGradient id={gradient} x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor="#0b7a75" />
          <stop offset="1" stopColor="#1c5fb8" />
        </linearGradient>
      </defs>
      <rect width="64" height="64" rx="15" fill={`url(#${gradient})`} />
      <circle cx="28" cy="28" r="15" fill="none" stroke="#fff" strokeWidth="4.5" />
      <path d="M39 39 L50 50" stroke="#fff" strokeWidth="6" strokeLinecap="round" />
      <path d="M28 28 L21 22 M28 28 L35 23 M28 28 L24 35" stroke="#fff" strokeWidth="1.6" opacity="0.9" />
      <circle cx="28" cy="28" r="3.2" fill="#fff" />
      <circle cx="21" cy="22" r="2.2" fill="#fff" />
      <circle cx="35" cy="23" r="2.2" fill="#fff" />
      <circle cx="24" cy="35" r="2.2" fill="#fff" />
    </svg>
  );
}
