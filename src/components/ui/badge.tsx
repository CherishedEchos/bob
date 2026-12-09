import * as React from "react";
import { cva, type VariantProps } from "class-variance-authority";
import { cn } from "@/lib/utils";

/**
 * Status: a small coloured dot followed by the word. Colour is a second cue;
 * the label always says it. `chip` adds a quiet white ground (for use over
 * photos); `tinted` a soft background, only where a state must stand out.
 */
const badgeVariants = cva(
  "inline-flex items-center gap-[7px] whitespace-nowrap text-[14px] font-medium leading-none text-foreground before:size-[7px] before:shrink-0 before:rounded-full before:content-[''] lg:text-[13.5px] [&_svg]:size-3",
  {
    variants: {
      tone: {
        neutral: "text-muted-foreground before:bg-status-grey",
        copper: "before:bg-status-orange",
        green: "before:bg-status-green",
        amber: "before:bg-status-amber",
        /** Waiting on something (e.g. a deposit): a hollow amber dot. */
        pending: "before:bg-transparent before:ring-[1.5px] before:ring-inset before:ring-status-amber",
        red: "text-danger-fg before:bg-status-red",
        blue: "before:bg-status-blue",
        violet: "before:bg-status-violet",
        /** Finished or closed: a hollow grey dot. */
        closed: "text-muted-foreground before:bg-transparent before:ring-[1.5px] before:ring-inset before:ring-status-grey",
      },
      variant: {
        dot: "",
        chip: "h-6 rounded-md bg-card/95 px-2 ring-1 ring-black/[0.06]",
        tinted: "h-6 rounded-md px-2",
      },
    },
    compoundVariants: [
      { variant: "tinted", tone: "amber", className: "bg-[#fbf1dc] text-[#7a520b]" },
      { variant: "tinted", tone: "pending", className: "bg-[#fbf1dc] text-[#7a520b]" },
      { variant: "tinted", tone: "red", className: "bg-[#fbe9e7]" },
      { variant: "tinted", tone: "green", className: "bg-[#e6f2eb] text-[#1f6b45]" },
      { variant: "tinted", tone: "blue", className: "bg-[#e9eefb] text-[#2f4fa8]" },
      { variant: "tinted", tone: "violet", className: "bg-[#efebfb] text-[#4f3aa8]" },
      { variant: "tinted", tone: "copper", className: "bg-copper-50 text-copper-700" },
      { variant: "tinted", tone: "neutral", className: "bg-surface-3" },
      { variant: "tinted", tone: "closed", className: "bg-surface-3" },
    ],
    defaultVariants: { tone: "neutral", variant: "dot" },
  },
);

export type BadgeTone = NonNullable<VariantProps<typeof badgeVariants>["tone"]>;
export type BadgeVariant = NonNullable<VariantProps<typeof badgeVariants>["variant"]>;

export function Badge({
  className,
  tone,
  variant,
  ...props
}: React.HTMLAttributes<HTMLSpanElement> & VariantProps<typeof badgeVariants>) {
  return <span className={cn(badgeVariants({ tone, variant }), className)} {...props} />;
}
