import { useId } from "react";

/** KRank mark: a ranked list (bars getting shorter) with a magnifier: search, measured by rank. */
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
      <rect x="13" y="16" width="30" height="6" rx="3" fill="#fff" />
      <rect x="13" y="29" width="22" height="6" rx="3" fill="#fff" opacity="0.85" />
      <rect x="13" y="42" width="14" height="6" rx="3" fill="#fff" opacity="0.7" />
      <circle cx="43" cy="40" r="7" fill="none" stroke="#fff" strokeWidth="4" />
      <path d="M48 45 L53 50" stroke="#fff" strokeWidth="4" strokeLinecap="round" />
    </svg>
  );
}
