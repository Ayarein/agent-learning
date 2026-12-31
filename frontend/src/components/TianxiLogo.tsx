import { useId } from "react";

interface TianxiLogoProps {
  size?: "xs" | "sm" | "md" | "lg";
  className?: string;
}

const SIZE_MAP = {
  xs: 22,
  sm: 28,
  md: 40,
  lg: 64,
};

/** 联想天禧蓝紫青渐变四瓣旋涡 Logo */
export function TianxiLogo({ size = "sm", className = "" }: TianxiLogoProps) {
  const px = SIZE_MAP[size];
  const uid = useId().replace(/:/g, "");

  return (
    <svg
      width={px}
      height={px}
      viewBox="0 0 64 64"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      className={`shrink-0 ${className}`}
      aria-label="联想天禧"
    >
      <defs>
        <linearGradient id={`tx-bg-${uid}`} x1="6" y1="6" x2="58" y2="58" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#38BDF8" />
          <stop offset="48%" stopColor="#4F46E5" />
          <stop offset="100%" stopColor="#A855F7" />
        </linearGradient>
        <linearGradient id={`tx-p1-${uid}`} x1="12" y1="10" x2="42" y2="34" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#67E8F9" />
          <stop offset="100%" stopColor="#3B82F6" />
        </linearGradient>
        <linearGradient id={`tx-p2-${uid}`} x1="30" y1="12" x2="54" y2="44" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#818CF8" />
          <stop offset="100%" stopColor="#C084FC" />
        </linearGradient>
        <linearGradient id={`tx-p3-${uid}`} x1="52" y1="30" x2="22" y2="54" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#A78BFA" />
          <stop offset="100%" stopColor="#6366F1" />
        </linearGradient>
        <linearGradient id={`tx-p4-${uid}`} x1="34" y1="52" x2="10" y2="20" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#22D3EE" />
          <stop offset="100%" stopColor="#2563EB" />
        </linearGradient>
      </defs>

      <rect x="2" y="2" width="60" height="60" rx="18" fill={`url(#tx-bg-${uid})`} fillOpacity="0.14" />

      {/* 四瓣立体流体风车 */}
      <path
        d="M32 10C41.5 10 47 16.2 44.5 24.4C42.8 29.8 37.8 31.8 32 32C26.5 32.2 21.5 28.4 20.4 22.8C19 15.6 24.6 10 32 10Z"
        fill={`url(#tx-p1-${uid})`}
      />
      <path
        d="M54 32C54 41.5 47.8 47 39.6 44.5C34.2 42.8 32.2 37.8 32 32C31.8 26.5 35.6 21.5 41.2 20.4C48.4 19 54 24.6 54 32Z"
        fill={`url(#tx-p2-${uid})`}
      />
      <path
        d="M32 54C22.5 54 17 47.8 19.5 39.6C21.2 34.2 26.2 32.2 32 32C37.5 31.8 42.5 35.6 43.6 41.2C45 48.4 39.4 54 32 54Z"
        fill={`url(#tx-p3-${uid})`}
      />
      <path
        d="M10 32C10 22.5 16.2 17 24.4 19.5C29.8 21.2 31.8 26.2 32 32C32.2 37.5 28.4 42.5 22.8 43.6C15.6 45 10 39.4 10 32Z"
        fill={`url(#tx-p4-${uid})`}
      />

      {/* 中心光晕核 */}
      <circle cx="32" cy="32" r="7.5" fill="#FFFFFF" fillOpacity="0.92" />
      <circle cx="32" cy="32" r="4.2" fill={`url(#tx-bg-${uid})`} />
    </svg>
  );
}
