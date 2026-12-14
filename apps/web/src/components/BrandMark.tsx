interface BrandMarkProps {
  size?: number;
  className?: string;
  monochrome?: boolean;
}

/**
 * Refined Swarm Cluster (L2) brand mark:
 * one terracotta core surrounded by six solid satellite nodes (2 solid tints, no opacity fade),
 * adaptive across dark and light themes and legible down to 16px.
 */
export function BrandMark({ size = 20, className, monochrome = false }: BrandMarkProps) {
  const coreFill = monochrome ? "currentColor" : "var(--accent)";
  const primarySatFill = monochrome ? "currentColor" : "var(--text-primary)";
  const secondarySatFill = monochrome ? "currentColor" : "var(--text-tertiary)";

  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 128 128"
      xmlns="http://www.w3.org/2000/svg"
      className={className}
      aria-hidden="true"
    >
      <circle cx="108" cy="64" r="12" fill={primarySatFill} />
      <circle cx="86" cy="102.1" r="9.5" fill={primarySatFill} />
      <circle cx="42" cy="102.1" r="11" fill={secondarySatFill} />
      <circle cx="20" cy="64" r="9" fill={secondarySatFill} />
      <circle cx="42" cy="25.9" r="11" fill={secondarySatFill} />
      <circle cx="86" cy="25.9" r="9.5" fill={primarySatFill} />
      <circle cx="64" cy="64" r="19.5" fill={coreFill} />
    </svg>
  );
}
