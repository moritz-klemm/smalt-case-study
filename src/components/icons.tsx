// Small stroke icons (1.75px, currentColor) so status and disclosure never rely on Unicode glyphs.
type P = { className?: string };
const svg = (className = "size-4") => ({
  className,
  viewBox: "0 0 16 16",
  fill: "none",
  stroke: "currentColor",
  strokeWidth: 1.75,
  strokeLinecap: "round" as const,
  strokeLinejoin: "round" as const,
  "aria-hidden": true,
});

export const CheckIcon = ({ className }: P) => (
  <svg {...svg(className)}>
    <path d="M3.5 8.5l3 3 6-7" />
  </svg>
);

export const AlertIcon = ({ className }: P) => (
  <svg {...svg(className)}>
    <path d="M8 2.5l6 11H2z" />
    <path d="M8 7v2.75M8 11.75v.01" />
  </svg>
);

export const ChevronIcon = ({ className }: P) => (
  <svg {...svg(className)}>
    <path d="M6 3.5L10.5 8 6 12.5" />
  </svg>
);

export const ArrowLeftIcon = ({ className }: P) => (
  <svg {...svg(className)}>
    <path d="M12.5 8h-9M7 4L3 8l4 4" />
  </svg>
);

export const ArrowRightIcon = ({ className }: P) => (
  <svg {...svg(className)}>
    <path d="M3.5 8h9M9 4l4 4-4 4" />
  </svg>
);

export const DownloadIcon = ({ className }: P) => (
  <svg {...svg(className)}>
    <path d="M8 2.5v8M4.5 7L8 10.5 11.5 7M3 13.5h10" />
  </svg>
);

export const UploadIcon = ({ className }: P) => (
  <svg {...svg(className)}>
    <path d="M8 10.5v-8M4.5 6L8 2.5 11.5 6M3 13.5h10" />
  </svg>
);

export const CloseIcon = ({ className }: P) => (
  <svg {...svg(className)}>
    <path d="M4 4l8 8M12 4l-8 8" />
  </svg>
);
