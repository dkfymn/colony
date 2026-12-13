interface StarburstProps {
  size?: number;
  className?: string;
}

/** Emblem starburst 8-sisi khas Claude (SVG garis, bukan emoji). */
export function Starburst({ size = 18, className }: StarburstProps) {
  const rays = [0, 45, 90, 135, 180, 225, 270, 315];
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2.3"
      strokeLinecap="round"
      className={className}
      aria-hidden="true"
    >
      {rays.map((angle) => (
        <line key={angle} x1="12" y1="2.8" x2="12" y2="8.2" transform={`rotate(${angle} 12 12)`} />
      ))}
    </svg>
  );
}
