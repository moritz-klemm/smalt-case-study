// Shared control styles. 44px min height for touch targets; visible focus ring.
const base =
  "inline-flex min-h-11 shrink-0 items-center whitespace-nowrap justify-center gap-2 rounded-lg px-4 text-sm font-medium transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-foreground disabled:cursor-not-allowed disabled:opacity-40";

export const primaryButton = `${base} bg-foreground text-background hover:opacity-90`;
export const secondaryButton = `${base} border border-border-strong hover:bg-surface`;

export const field =
  "w-full rounded-lg border border-border-strong bg-background px-3 py-2.5 text-[15px] leading-relaxed outline-none transition-colors focus-visible:border-foreground focus-visible:ring-1 focus-visible:ring-foreground";
