export function PanelLeftIcon({
  size = 19,
  filled = false,
  className,
}: {
  size?: number;
  filled?: boolean;
  className?: string;
}) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 20 20"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      aria-hidden="true"
      className={className}
      data-panel-filled={filled ? "true" : "false"}
    >
      {filled && (
        <path
          d="M4.17 2.5H7.5V17.5H4.17C3.25 17.5 2.5 16.75 2.5 15.83V4.17C2.5 3.25 3.25 2.5 4.17 2.5Z"
          fill="currentColor"
        />
      )}
      <rect
        x="2.5"
        y="2.5"
        width="15"
        height="15"
        rx="2"
        stroke="currentColor"
        strokeWidth="1.4"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <path
        d="M7.5 2.5V17.5"
        stroke="currentColor"
        strokeWidth="1.4"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

export function PanelRightIcon({
  size = 18,
  filled = false,
  className,
}: {
  size?: number;
  filled?: boolean;
  className?: string;
}) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 20 20"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      aria-hidden="true"
      className={className}
      data-panel-filled={filled ? "true" : "false"}
    >
      {filled && (
        <path
          d="M12.5 2.5H15.83C16.75 2.5 17.5 3.25 17.5 4.17V15.83C17.5 16.75 16.75 17.5 15.83 17.5H12.5V2.5Z"
          fill="currentColor"
        />
      )}
      <rect
        x="2.5"
        y="2.5"
        width="15"
        height="15"
        rx="2"
        stroke="currentColor"
        strokeWidth="1.4"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <path
        d="M12.5 2.5V17.5"
        stroke="currentColor"
        strokeWidth="1.4"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

/** Tombol toggle panel kiri. Ikon selalu diam (tidak ada animasi orbit). */
export function PanelLeftToggleButton({
  filled = false,
  onClick,
  title,
  ariaLabel,
  ariaPressed,
}: {
  filled?: boolean;
  onClick: () => void;
  title?: string;
  ariaLabel?: string;
  ariaPressed?: boolean;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      title={title}
      aria-label={ariaLabel ?? title}
      aria-pressed={ariaPressed}
      className="relative grid h-8 w-8 shrink-0 place-items-center rounded-lg text-ink2 transition-colors hover:bg-hov hover:text-ink"
    >
      <PanelLeftIcon size={19} filled={filled} />
    </button>
  );
}
