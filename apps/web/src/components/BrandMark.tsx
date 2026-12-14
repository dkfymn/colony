import { useStore } from "../store/useStore";

interface BrandMarkProps {
  size?: number;
  className?: string;
  monochrome?: boolean;
}

/**
 * Swarm Cluster (L2) brand mark — exact vector geometry & palette from L2-brand-assets.
 */
export function BrandMark({ size = 20, className, monochrome = false }: BrandMarkProps) {
  const theme = useStore((s) => s.theme);
  const isLight = theme === "light";

  const primarySatFill = monochrome ? "currentColor" : isLight ? "#262624" : "#FAF9F5";
  const secondarySatFill = monochrome ? "currentColor" : isLight ? "#77756D" : "#C2C0B6";
  const coreFill = monochrome ? "currentColor" : isLight ? "#C6613F" : "#D97757";

  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 128 128"
      xmlns="http://www.w3.org/2000/svg"
      className={className}
      aria-hidden="true"
    >
      <circle cx="64.0" cy="26.0" r="10" fill={primarySatFill} />
      <circle cx="96.91" cy="45.0" r="8" fill={secondarySatFill} />
      <circle cx="96.91" cy="83.0" r="10" fill={primarySatFill} />
      <circle cx="64.0" cy="102.0" r="8" fill={secondarySatFill} />
      <circle cx="31.09" cy="83.0" r="10" fill={primarySatFill} />
      <circle cx="31.09" cy="45.0" r="8" fill={secondarySatFill} />
      <circle cx="64" cy="64" r="17" fill={coreFill} />
    </svg>
  );
}
