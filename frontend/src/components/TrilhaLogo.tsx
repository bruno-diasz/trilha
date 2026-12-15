interface TrilhaLogoProps {
  size?: number;
  showWordmark?: boolean;
  className?: string;
}

export function TrilhaLogo({ size = 28, showWordmark = true, className = "" }: TrilhaLogoProps) {
  return (
    <span className={`inline-flex items-center gap-2.5 ${className}`}>
      <svg
        width={size}
        height={size}
        viewBox="0 0 32 32"
        fill="none"
        aria-hidden="true"
        className="shrink-0"
      >
        <rect width="32" height="32" rx="8" fill="#dafa9c" />
        <path
          d="M9.5 8.85C9.5 7.72 10.72 7.02 11.69 7.6L23.85 14.75C24.8 15.31 24.8 16.69 23.85 17.25L11.69 24.4C10.72 24.98 9.5 24.28 9.5 23.15V8.85Z"
          fill="#0f0f0f"
        />
        <path
          d="M8.5 18.7L18.7 8.5"
          stroke="#dafa9c"
          strokeWidth="1.55"
          strokeLinecap="round"
        />
        <path
          d="M9.8 23.2L21.7 11.3"
          stroke="#dafa9c"
          strokeWidth="1.55"
          strokeLinecap="round"
        />
      </svg>
      {showWordmark && (
        <span className="text-[16px] font-semibold tracking-[-0.03em] text-white">
          Trilha
        </span>
      )}
    </span>
  );
}
