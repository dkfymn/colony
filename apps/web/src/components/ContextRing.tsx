/**
 * Ring mini pemakaian context ala OpenCode: lingkaran tipis + tidak memakan
 * lebar seperti bar. Warna mengikuti ambang (aman → peringatan → kritis).
 */
export function ContextRing({ pct, size = 14 }: { pct: number; size?: number }) {
  const clamped = Math.min(100, Math.max(0, pct));
  const r = 6.5;
  const circumference = 2 * Math.PI * r;
  const colorClass =
    clamped >= 80 ? "text-danger" : clamped >= 60 ? "text-warning" : "text-primary";
  return (
    <span
      data-context-ring="true"
      className="relative inline-grid shrink-0 place-items-center"
      style={{ width: size, height: size }}
      aria-hidden="true"
    >
      <svg viewBox="0 0 16 16" width={size} height={size} className="absolute inset-0 text-ink3 opacity-30">
        <circle cx="8" cy="8" r={r} fill="none" stroke="currentColor" strokeWidth="2" />
      </svg>
      <svg
        viewBox="0 0 16 16"
        width={size}
        height={size}
        className={`absolute inset-0 ${colorClass}`}
        style={{ transform: "rotate(-90deg)" }}
      >
        <circle
          cx="8"
          cy="8"
          r={r}
          fill="none"
          stroke="currentColor"
          strokeWidth="2"
          strokeLinecap="round"
          strokeDasharray={circumference}
          strokeDashoffset={circumference * (1 - clamped / 100)}
        />
      </svg>
    </span>
  );
}
