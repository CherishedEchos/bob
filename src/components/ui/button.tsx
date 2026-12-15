import * as React from "react";
import { Slot } from "@radix-ui/react-slot";
import { cva, type VariantProps } from "class-variance-authority";
import { Loader2 } from "lucide-react";
import { cn } from "@/lib/utils";

/**
 * One button system for Bob.
 *  - default (primary): warm charcoal — the one main action in a page or form.
 *  - secondary / outline: white with a hairline border.
 *  - ghost: a quiet text/icon action with no container until hover.
 *  - destructive: restrained red outline; `danger` is the solid red for confirm dialogs.
 *  - ai: Bob's orange, reserved for the assistant and voice.
 * Desktop actions are 36px; phones keep 44px touch targets.
 */
const buttonVariants = cva(
  "inline-flex shrink-0 items-center justify-center gap-2 whitespace-nowrap rounded-md text-[15px] font-medium tracking-[-0.006em] transition-colors duration-150 select-none disabled:pointer-events-none disabled:opacity-45 lg:text-[14px] [&_svg]:pointer-events-none [&_svg]:shrink-0 [&_svg:not([class*='size-'])]:size-4",
  {
    variants: {
      variant: {
        default: "bg-charcoal text-white hover:bg-charcoal-hover active:bg-charcoal-active",
        dark: "bg-charcoal text-white hover:bg-charcoal-hover active:bg-charcoal-active",
        secondary: "bg-card text-foreground ring-1 ring-inset ring-line-strong hover:bg-raised-hover hover:ring-[#b9bfc6] active:bg-surface-3",
        outline: "bg-card text-foreground ring-1 ring-inset ring-line-strong hover:bg-raised-hover hover:ring-[#b9bfc6] active:bg-surface-3",
        ghost: "text-muted-foreground hover:bg-surface-3 hover:text-foreground active:bg-surface-2",
        destructive: "bg-card text-danger-fg ring-1 ring-inset ring-destructive/35 hover:bg-destructive/[0.06] active:bg-destructive/10",
        danger: "bg-[#b3322b] text-white hover:bg-[#9c2a24] active:bg-[#87241f]",
        success: "bg-card text-good-fg ring-1 ring-inset ring-success/35 hover:bg-success/[0.06]",
        ai: "bg-copper-500 text-charcoal hover:bg-[#ee8f45] active:bg-[#f09a55]",
        link: "h-auto px-0 text-foreground underline decoration-line-strong underline-offset-4 hover:decoration-foreground",
      },
      size: {
        default: "h-11 px-4 lg:h-9 lg:px-3.5",
        sm: "h-10 px-3 text-[14.5px] lg:h-8 lg:px-3 lg:text-[13.5px]",
        lg: "h-12 px-5 text-[16px] lg:h-10 lg:px-4 lg:text-[14.5px]",
        icon: "size-11 lg:size-9",
        "icon-sm": "size-10 lg:size-8",
      },
    },
    defaultVariants: { variant: "default", size: "default" },
  },
);

export interface ButtonProps
  extends React.ButtonHTMLAttributes<HTMLButtonElement>,
    VariantProps<typeof buttonVariants> {
  asChild?: boolean;
  /** Shows a spinner and blocks repeat presses while something saves. */
  loading?: boolean;
}

const Button = React.forwardRef<HTMLButtonElement, ButtonProps>(
  ({ className, variant, size, asChild = false, loading = false, type, disabled, children, ...props }, ref) => {
    const Comp = asChild ? Slot : "button";
    return (
      <Comp
        ref={ref}
        type={asChild ? undefined : (type ?? "button")}
        className={cn(buttonVariants({ variant, size, className }))}
        disabled={asChild ? undefined : disabled || loading}
        aria-busy={loading || undefined}
        {...props}
      >
        {loading && !asChild ? (
          <>
            <Loader2 className="size-4 animate-spin" aria-hidden />
            {children}
          </>
        ) : (
          children
        )}
      </Comp>
    );
  },
);
Button.displayName = "Button";

export { Button, buttonVariants };
