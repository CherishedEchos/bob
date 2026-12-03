"use client";

/**
 * First-login welcome: one calm screen, then out of the way.
 *
 *  - Shown automatically once per person (the server remembers, so it holds
 *    across devices), only in live workspaces and never in a Cresaro support
 *    session — the server decides that (data.mode.welcome).
 *  - Help → "Show the welcome again" reopens it on this device only.
 *  - The starting points are the getting-started steps (src/components/common/
 *    onboarding.tsx), so there's one onboarding. Staff see only what they can use.
 */
import * as React from "react";
import { useRouter } from "next/navigation";
import { AudioLines, CalendarDays, ChevronRight, ClipboardCheck, HardHat, UsersRound, type LucideIcon } from "lucide-react";
import { Sheet, SheetContent } from "@/components/ui/sheet";
import { BobLogo } from "@/components/brand/logo";
import { useStore } from "@/lib/store/store";
import { useGettingStartedSteps } from "./onboarding";
import { cn } from "@/lib/utils";

/** Fire this to reopen the welcome (Help). */
export const SHOW_WELCOME_EVENT = "bob:show-welcome";
export const showWelcome = () => window.dispatchEvent(new Event(SHOW_WELCOME_EVENT));

interface Point {
  key: string;
  icon: LucideIcon;
  title: string;
  text: string;
  done?: boolean;
  go: () => void;
}

export function WelcomeModal() {
  const { data, user, org, can, actions } = useStore();
  const router = useRouter();
  const steps = useGettingStartedSteps();
  const [open, setOpen] = React.useState(false);

  React.useEffect(() => {
    if (data.mode.welcome) setOpen(true);
  }, [data.mode.welcome]);
  React.useEffect(() => {
    const show = () => setOpen(true);
    window.addEventListener(SHOW_WELCOME_EVENT, show);
    return () => window.removeEventListener(SHOW_WELCOME_EVENT, show);
  }, []);

  const first = user.name.trim().split(/\s+/)[0] || user.name;
  const business = org.name;
  const step = (id: string) => steps.find((s) => s.id === id)!;
  const admin = can("team.manage") && can("schedule.manage");

  const points: Point[] = admin
    ? [
        { key: "team", icon: UsersRound, title: "Bring your team on board", text: "Add your employees and invite them to Bob.", done: step("team").done, go: step("team").run },
        { key: "job", icon: HardHat, title: "Add your first project", text: "Keep your project details organised in one place.", done: step("job").done, go: step("job").run },
        { key: "diary", icon: CalendarDays, title: "Get your calendar organised", text: "Schedule work and see where everyone is.", done: step("diary").done, go: step("diary").run },
        { key: "bob", icon: AudioLines, title: "Meet Bob", text: "Ask a question or give Bob something to do.", done: step("bob").done, go: step("bob").run },
      ]
    : [
        { key: "diary", icon: CalendarDays, title: "Check the calendar", text: "See who's working where, and when.", go: () => router.push("/week") },
        { key: "jobs", icon: HardHat, title: "Find a project", text: "Addresses, notes, photos and documents in one place.", go: () => router.push("/jobs") },
        { key: "tasks", icon: ClipboardCheck, title: "Keep on top of tasks", text: "See what needs doing and tick it off.", go: () => router.push("/tasks") },
        { key: "bob", icon: AudioLines, title: "Meet Bob", text: "Ask a question or give Bob something to do.", done: step("bob").done, go: step("bob").run },
      ];

  // Any way out counts as seen, so it never pops up again on its own.
  const finish = (then?: () => void) => {
    setOpen(false);
    if (data.mode.welcome) void actions.run("completeWelcome");
    then?.();
  };

  return (
    <Sheet open={open} onOpenChange={(o) => (o ? setOpen(true) : finish())}>
      <SheetContent side="bottom" title={`Welcome to Bob, ${first}`} className="flex max-h-[96dvh] flex-col gap-0 p-0 sm:max-h-[90dvh]" onOpenAutoFocus={(e) => e.preventDefault()}>
        <div className="overflow-y-auto px-5 pb-1 pt-5 sm:px-7 sm:pt-8">
          <BobLogo height={20} tone="dark" title="Bob" />
          <h2 className="mt-4 text-[24px] font-bold leading-tight tracking-[-0.02em] text-heading sm:text-[28px]">Welcome to Bob, {first}.</h2>
          <p className="mt-1.5 text-[15.5px] leading-normal sm:text-[16px] sm:leading-relaxed text-muted-foreground">
            Bob is here to help you run {business}, spend less time on admin and get on with the work that matters.
          </p>
          <ul className="mt-4 space-y-1.5 sm:mt-5 sm:space-y-2">
            {points.map((p) => (
              <li key={p.key}>
                <button
                  type="button"
                  onClick={() => finish(p.go)}
                  className="flex w-full items-center gap-3 rounded-2xl bg-card px-3.5 py-2.5 sm:gap-3.5 text-left sm:px-4 sm:py-3.5 ring-1 ring-line transition-colors hover:bg-surface-2 active:bg-surface-3"
                >
                  <span className={cn("grid size-9 shrink-0 sm:size-10 place-items-center rounded-xl", p.done ? "bg-emerald-500/10 text-good-fg" : "bg-copper-500/10 text-accent-icon")}>
                    <p.icon className="size-5" aria-hidden />
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="block text-[15.5px] font-semibold text-heading">{p.title}</span>
                    <span className="block text-[13.5px] leading-snug text-muted-foreground sm:text-[14px]">{p.text}</span>
                  </span>
                  <ChevronRight className="size-4 shrink-0 text-subtle" aria-hidden />
                </button>
              </li>
            ))}
          </ul>
        </div>
        <div className="shrink-0 space-y-0.5 px-5 pb-[max(1rem,env(safe-area-inset-bottom))] pt-3 sm:px-7 sm:pb-7">
          <button
            type="button"
            onClick={() => finish(() => router.push(admin ? "/week" : "/home"))}
            className="flex h-12 w-full items-center justify-center rounded-xl bg-[#E4752F] text-[16px] font-semibold text-white shadow-[0_1px_2px_rgb(0_0_0/0.12)] transition-colors hover:bg-[#D9682A] active:bg-[#C95E24]"
          >
            Let&apos;s get started
          </button>
          <button type="button" onClick={() => finish()} className="flex h-11 w-full items-center justify-center rounded-xl text-[15px] font-medium text-muted-foreground hover:text-foreground">
            Skip for now
          </button>
        </div>
      </SheetContent>
    </Sheet>
  );
}
