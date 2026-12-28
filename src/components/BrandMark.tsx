interface BrandMarkProps {
  className?: string;
}

export function BrandMark({ className = 'w-7 h-7' }: BrandMarkProps) {
  return (
    <svg
      viewBox="0 0 64 64"
      className={className}
      aria-hidden="true"
      focusable="false"
    >
      <rect width="64" height="64" fill="#000000" />
      <rect x="1" y="1" width="62" height="62" fill="none" stroke="#242424" strokeWidth="2" />
      <rect x="7" y="9" width="22" height="3" fill="#FF0055" />
      <rect x="51" y="7" width="6" height="6" fill="#FF0055" />
      {/* H */}
      <rect x="7" y="16" width="6" height="35" fill="#E6E2D8" />
      <rect x="23" y="16" width="6" height="35" fill="#E6E2D8" />
      <rect x="7" y="30" width="22" height="6" fill="#E6E2D8" />
      {/* R */}
      <rect x="34" y="16" width="6" height="35" fill="#E6E2D8" />
      <rect x="34" y="16" width="21" height="6" fill="#E6E2D8" />
      <rect x="34" y="30" width="21" height="6" fill="#E6E2D8" />
      <rect x="49" y="16" width="6" height="20" fill="#E6E2D8" />
      <polygon points="41,35 47,35 57,51 50,51" fill="#E6E2D8" />
    </svg>
  );
}
