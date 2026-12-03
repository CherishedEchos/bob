"use client";

import * as React from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import {
  AlertTriangle, ClipboardList,
  AudioLines, BookOpen, Building2, CalendarDays, House, LayoutGrid, Check, CheckSquare, ChevronLeft, ChevronsUpDown, FlaskConical, Package, Store, UsersRound, HardHat, History, Inbox, LogOut,
  Gauge, ChevronRight, MapPin, Mic, PanelLeftClose, PanelLeftOpen, ReceiptText, Settings, Users,
} from "lucide-react";
import { StoreProvider, api, useStore } from "@/lib/store/store";
import { UIProvider, useUI } from "@/lib/store/ui";
import { BobProvider } from "@/lib/bob/provider";
import { ROLE_LABEL } from "@/lib/auth/permissions";
import { needsReply, tasksDue } from "@/lib/derive";
import { cn } from "@/lib/utils";
import { BobLogo, OrgLogo, OrgWordmark } from "@/components/brand/logo";
import { Toaster } from "@/components/ui/toaster";
import { Sheet, SheetContent } from "@/components/ui/sheet";
import { AssistantView } from "@/components/assistant/assistant-view";
import { WelcomeModal } from "@/components/common/welcome";
import { EnquirySheet } from "@/components/enquiries/enquiry-sheet";
import { CustomerSheet } from "@/components/customers/customer-sheet";
import { FormHost } from "@/components/forms/form-host";

export function AppShell({ children }: { children: React.ReactNode }) {
  return (
    <StoreProvider>
      <UIProvider>
        <BobProvider>
          <ShellLayout>{children}</ShellLayout>
          <EnquirySheet />
          <CustomerSheet />
          <FormHost />
          <AssistantPanel />
          <WelcomeModal />
          <Toaster />
        </BobProvider>
      </UIProvider>
    </StoreProvider>
  );
}

function useNavCounts() {
  const { data } = useStore();
  return { unanswered: data.enquiries.filter(needsReply).length, due: tasksDue(data.tasks).length };
}

const isAssistantRoute = (p: string) => p === "/assistant";

/** Schedules and lists use the full width; reading pages (settings, activity) keep a comfortable measure. */
function pageWidth(p: string) {
  if (["/settings", "/activity", "/replies", "/overview", "/today"].some((x) => p.startsWith(x))) return "max-w-[1100px]";
  return "max-w-none";
}

const COLLAPSE_KEY = "bob.sidebar.collapsed";

function ShellLayout({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const assistant = isAssistantRoute(pathname);
  // Focused workspaces (the handover) have their own Back / Continue bar, so no tab bar or floating button.
  const focus = /^\/jobs\/[^/]+\/handover/.test(pathname);
  const shellRef = React.useRef<HTMLDivElement>(null);
  const [collapsed, setCollapsed] = React.useState(false);
  React.useEffect(() => {
    try {
      setCollapsed(localStorage.getItem(COLLAPSE_KEY) === "1");
    } catch {
      /* private mode */
    }
  }, []);
  const toggle = () =>
    setCollapsed((c) => {
      try {
        localStorage.setItem(COLLAPSE_KEY, c ? "0" : "1");
      } catch {
        /* private mode */
      }
      return !c;
    });
  // Follow the *visible* viewport so bottom controls sit above the iOS
  // keyboard and Safari's toolbar instead of behind them.
  React.useEffect(() => {
    const vv = window.visualViewport;
    const el = shellRef.current;
    if (!vv || !el) return;
    const sync = () => {
      el.style.height = `${vv.height}px`;
      el.style.transform = vv.offsetTop ? `translateY(${vv.offsetTop}px)` : "";
    };
    sync();
    vv.addEventListener("resize", sync);
    vv.addEventListener("scroll", sync);
    return () => {
      vv.removeEventListener("resize", sync);
      vv.removeEventListener("scroll", sync);
    };
  }, []);
  return (
    <div ref={shellRef} className="fixed inset-x-0 top-0 flex h-dvh overflow-hidden bg-background">
      <Sidebar collapsed={collapsed} onToggle={toggle} />
      <div className="relative flex min-w-0 flex-1 flex-col">
        {/* Ask Bob shows demo mode in its own header; phones show it in the top bar. */}
        {!assistant ? <DemoBanner /> : null}
        {!assistant && !focus ? <MobileHeader /> : null}
        <main className={cn("min-h-0 flex-1 overscroll-contain", assistant ? "overflow-hidden" : "overflow-y-auto bg-app")}>
          {assistant ? (
            children
          ) : (
            <div className={cn("mx-auto w-full px-4 pt-3 sm:px-6 lg:px-8 lg:pt-7 2xl:px-10", focus ? "flex min-h-full flex-col pb-0 lg:pb-0" : "pb-[calc(100px+env(safe-area-inset-bottom))] lg:pb-12", pageWidth(pathname))}>{children}</div>
          )}
        </main>
        {/* Ask Bob has its own back button and bottom controls. */}
        {!assistant && !focus ? <BottomNav /> : null}
      </div>
    </div>
  );
}

/**
 * "Demo · sample data": a slim strip above the content on desktop (it sits in
 * the layout, so it never covers what scrolls underneath). Phones show the
 * same label in the top bar instead.
 */
function DemoBanner() {
  const { org, data } = useStore();
  // Cresaro support access: always visible, so it's never mistaken for a normal login.
  if (data.mode.support)
    return (
      <div role="note" className="flex shrink-0 flex-wrap items-center justify-center gap-x-3 gap-y-1 border-b border-[rgb(29_78_216/0.2)] bg-[#eff6ff] px-4 py-1.5 text-center text-[13.5px] text-[#1e3a8a]">
        <span>
          <strong className="font-semibold">Cresaro support access</strong> to {org.name}. You&apos;re not on their team; this visit and your changes are recorded in their Activity.
        </span>
        <a href="/support" className="font-semibold underline underline-offset-2">Exit support</a>
      </div>
    );
  // A live workspace on storage that isn't permanent yet: say so plainly (owners and admins only).
  if (org.dataMode === "live" && data.mode.storageAtRisk)
    return (
      <div role="alert" className="flex shrink-0 items-center justify-center gap-2 border-b border-[rgb(180_83_9/0.25)] bg-[#fff7ed] px-4 py-1.5 text-center text-[13.5px] text-warn-fg">
        <AlertTriangle aria-hidden className="size-3.5 shrink-0" />
        <span>
          <strong className="font-semibold">Storage isn&apos;t permanent on this server yet.</strong> Records and photos could be lost on the next update — don&apos;t add real work until Cresaro confirms it&apos;s set up.
        </span>
      </div>
    );
  if (org.dataMode !== "sample") return null;
  return (
    <div role="note" className="hidden h-8 shrink-0 items-center justify-center gap-2 border-b border-line bg-card px-3 text-[13.5px] text-subtle lg:flex">
      <FlaskConical aria-hidden className="size-3.5 shrink-0" />
      <span>
        <strong className="font-medium text-foreground">Demo workspace</strong>
        <span> · {org.isDemo ? "a fictional business" : "fictional customers"}. Nothing is sent to anyone.</span>
      </span>
    </div>
  );
}

/* ------------------------------ Desktop sidebar ------------------------------ */

type NavItem = { href: string; label: string; icon: React.ComponentType<{ className?: string; strokeWidth?: number }>; badge?: "unanswered" | "due"; perm?: "schedule.read" | "finance.read" };

/**
 * Grouped the way a construction business runs: win the work (Pre-construction),
 * deliver it (Live projects), the records behind it (Database), and money.
 * Ask Bob sits above these as the first item. URLs are unchanged (/pricing, /jobs).
 */
const NAV_GROUPS: { label?: string; items: NavItem[] }[] = [
  {
    items: [
      { href: "/home", label: "Overview", icon: Gauge },
      { href: "/week", label: "Calendar", icon: CalendarDays },
    ],
  },
  {
    label: "Pre-construction",
    items: [
      { href: "/enquiries", label: "Enquiries", icon: Inbox, badge: "unanswered" },
      { href: "/pricing", label: "Tenders", icon: ClipboardList },
    ],
  },
  {
    label: "Live projects",
    items: [
      { href: "/jobs", label: "Live Projects", icon: HardHat },
      { href: "/tasks", label: "Tasks", icon: CheckSquare, badge: "due" },
      { href: "/materials", label: "Materials", icon: Package },
    ],
  },
  {
    label: "Database",
    items: [
      { href: "/customers", label: "Customers", icon: Users },
      { href: "/locations", label: "Locations", icon: MapPin },
      { href: "/team", label: "Team", icon: UsersRound, perm: "schedule.read" },
      { href: "/merchants", label: "Merchants", icon: Store },
    ],
  },
  {
    label: "Finance",
    items: [{ href: "/invoices", label: "Money", icon: ReceiptText, perm: "finance.read" }],
  },
];

const isActive = (pathname: string, href: string) => pathname === href || pathname.startsWith(`${href}/`);

function Sidebar({ collapsed, onToggle }: { collapsed: boolean; onToggle: () => void }) {
  const pathname = usePathname();
  const counts = useNavCounts();
  const { org, can } = useStore();
  const bobActive = pathname === "/assistant";
  return (
    <aside
      className={cn(
        "hidden shrink-0 flex-col border-r border-line bg-nav transition-[width] duration-200 ease-out lg:flex",
        collapsed ? "w-[76px]" : "w-[244px]",
      )}
    >
      {/* Workspace identity: the customer's brand, with Bob */}
      <div className={cn("shrink-0", collapsed ? "flex flex-col items-center gap-3 px-2 pb-3 pt-5" : "px-5 pb-4 pt-6")}>
        {collapsed ? (
          <Link href="/home" aria-label={`${org.name} — Overview`}>
            <OrgLogo org={org} size={40} />
          </Link>
        ) : (
          <div className="flex items-start justify-between gap-2">
            <Link href="/home" aria-label={`${org.name} — Overview`} className="min-w-0">
              {org.wordmark?.onLight || org.wordmark?.onDark ? (
                <OrgWordmark org={org} tone="light" height={34} className="max-w-[170px]" />
              ) : (
                <span className="flex items-center gap-2.5">
                  <OrgLogo org={org} size={36} />
                  <span className="truncate text-[17px] font-bold text-heading">{org.shortName}</span>
                </span>
              )}
              {/* Fixed, whole-pixel sizes so the small Bob mark lands on the pixel grid and stays crisp. */}
              <span className="mt-2 flex h-4 items-end text-[13px] font-medium leading-4 text-subtle">
                <span className="inline-block w-[34px]">with</span>
                <BobLogo height={15} tone="dark" />
              </span>
            </Link>
            <button
              type="button"
              onClick={onToggle}
              aria-label="Collapse sidebar"
              title="Collapse sidebar"
              className="-mr-2 grid size-9 shrink-0 place-items-center rounded-lg text-subtle transition-colors hover:bg-nav-hover hover:text-foreground"
            >
              <PanelLeftClose className="size-[18px]" strokeWidth={1.8} />
            </button>
          </div>
        )}
      </div>

      {/* Ask Bob: always one tap away, and unmistakably Bob. Opens beside the page, so Bob knows what's on screen. */}
      <div className={cn("shrink-0", collapsed ? "px-3 pb-3" : "px-3.5 pb-3")}>
        <AskBobSideButton collapsed={collapsed} active={bobActive} />
      </div>

      <nav className={cn("scrollbar-none flex-1 overflow-y-auto pb-1", collapsed ? "px-3" : "px-3.5")} aria-label="Main">
        {NAV_GROUPS.map((g, gi) => {
          const items = g.items.filter((i) => !i.perm || can(i.perm));
          if (!items.length) return null;
          return (
            <div key={gi} className={cn(gi > 0 && "mt-[22px]")}>
              {g.label && !collapsed ? <div className="mb-2 px-3 text-[12px] font-semibold uppercase tracking-[0.07em] text-subtle/90">{g.label}</div> : null}
              {g.label && collapsed ? <div className="mx-auto mb-2.5 h-px w-6 bg-line-strong" /> : null}
              <div className="space-y-0.5">
                {items.map((item) => (
                  <SideLink key={item.href} item={item} active={isActive(pathname, item.href)} count={item.badge ? counts[item.badge] : 0} collapsed={collapsed} />
                ))}
              </div>
            </div>
          );
        })}
        <div className="mt-4 space-y-0.5">
          <SideLink item={{ href: "/settings", label: "Settings", icon: Settings }} active={isActive(pathname, "/settings")} count={0} collapsed={collapsed} />
        </div>
      </nav>
      <div className={cn("shrink-0 border-t border-line", collapsed ? "px-3 py-3" : "px-3.5 py-3")}>
        {collapsed ? (
          <button
            type="button"
            onClick={onToggle}
            aria-label="Expand sidebar"
            title="Expand sidebar"
            className="mb-2 grid h-9 w-full place-items-center rounded-lg text-subtle transition-colors hover:bg-nav-hover hover:text-foreground"
          >
            <PanelLeftOpen className="size-[18px]" strokeWidth={1.8} />
          </button>
        ) : null}
        <UserMenu collapsed={collapsed} />
      </div>
    </aside>
  );
}

/**
 * Ask Bob in the sidebar: a quiet, pale-orange card with Bob's waveform, so it
 * stands apart from the navigation (and from the selected page) without
 * shouting. Opens Bob beside the page, so Bob knows what's on screen.
 */
function AskBobSideButton({ collapsed, active }: { collapsed: boolean; active: boolean }) {
  const ui = useUI();
  const label = ui.pageContext ? `Ask Bob about ${ui.pageContext.label}` : "Ask Bob";
  return (
    <button
      type="button"
      onClick={() => ui.setAssistantOpen(true)}
      aria-label={label}
      title={collapsed ? label : undefined}
      className={cn(
        "group flex w-full items-center rounded-xl border text-left transition-[background-color,border-color] duration-200 ease-out",
        "border-[#F5D9C2] bg-[#FDF5EE] hover:border-[#EFC29E] hover:bg-[#FCEEE2]",
        "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-copper-500/40",
        collapsed ? "h-11 justify-center" : "h-[50px] gap-3 pl-3 pr-2.5",
        active && "border-[#EBB48A] bg-[#FCEADB]",
      )}
    >
      <AudioLines className="size-5 shrink-0 text-copper-500" strokeWidth={2} aria-hidden />
      {collapsed ? null : (
        <>
          <span className="min-w-0 flex-1 leading-tight">
            <span className="block text-[15px] font-semibold text-heading">Ask Bob</span>
            <span className="block truncate text-[12.5px] text-muted-foreground">Your assistant</span>
          </span>
          <ChevronRight className="size-4 shrink-0 text-copper-500/60 transition-transform duration-200 ease-out group-hover:translate-x-0.5" strokeWidth={2} aria-hidden />
        </>
      )}
    </button>
  );
}

function SideLink({ item, active, count, collapsed }: { item: NavItem; active: boolean; count: number; collapsed: boolean }) {
  return (
    <Link
      href={item.href}
      aria-current={active ? "page" : undefined}
      title={collapsed ? item.label : undefined}
      className={cn(
        "group relative flex h-10 items-center rounded-lg text-[15px] font-medium transition-colors duration-150",
        collapsed ? "justify-center" : "gap-3 pl-3 pr-2.5",
        active ? "bg-nav-active font-semibold text-heading" : "text-muted-foreground hover:bg-nav-hover hover:text-heading",
      )}
    >
      {active ? <span aria-hidden className="absolute inset-y-2 left-0 w-[3px] rounded-r-full bg-copper-500" /> : null}
      <item.icon className={cn("size-5 shrink-0", active ? "text-copper-600" : "text-subtle group-hover:text-foreground")} strokeWidth={1.8} />
      {collapsed ? null : <span className="flex-1 truncate">{item.label}</span>}
      {count ? (
        collapsed ? (
          <span className="absolute right-2 top-2 size-2 rounded-full bg-copper-500" aria-label={`${count} waiting`} />
        ) : (
          <span className={cn("tabular grid h-6 min-w-6 place-items-center rounded-full px-1.5 text-[12.5px] font-semibold", active ? "bg-copper-500 text-white" : "bg-copper-500/12 text-accent-fg")}>{count}</span>
        )
      ) : null}
    </Link>
  );
}

function useWorkspaces() {
  const [orgs, setOrgs] = React.useState<{ id: string; name: string; role: string; isDemo: boolean }[]>([]);
  React.useEffect(() => {
    void api<{ orgs: typeof orgs }>("/api/auth/switch-org").then((r) => r.status === 200 && setOrgs(r.body.orgs));
  }, []);
  return orgs;
}

async function switchOrg(orgId: string) {
  const r = await api("/api/auth/switch-org", { json: { orgId } });
  if (r.status === 200) window.location.href = "/";
}

async function signOut() {
  await api("/api/auth/logout", { method: "POST" });
  window.location.href = "/login";
}

export function Avatar({ name, size = 32, className }: { name: string; size?: number; className?: string }) {
  const initials = name
    .replace(/\(.*\)/, "")
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((w) => w[0]!.toUpperCase())
    .join("");
  return (
    <span
      aria-hidden
      className={cn("grid shrink-0 place-items-center rounded-full bg-copper-500/15 font-semibold text-[#8a4a12]", className)}
      style={{ width: size, height: size, fontSize: Math.round(size * 0.38) }}
    >
      {initials}
    </span>
  );
}

function UserMenu({ collapsed }: { collapsed: boolean }) {
  const { user, org, data } = useStore();
  const orgs = useWorkspaces();
  const [open, setOpen] = React.useState(false);
  const root = React.useRef<HTMLDivElement>(null);
  React.useEffect(() => {
    if (!open) return;
    const away = (e: PointerEvent) => !root.current?.contains(e.target as Node) && setOpen(false);
    const key = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
    document.addEventListener("pointerdown", away);
    document.addEventListener("keydown", key);
    return () => {
      document.removeEventListener("pointerdown", away);
      document.removeEventListener("keydown", key);
    };
  }, [open]);
  return (
    <div ref={root} className="relative">
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        aria-expanded={open}
        aria-haspopup="menu"
        className={cn("flex w-full items-center rounded-md text-left transition-colors hover:bg-nav-hover", collapsed ? "justify-center p-1" : "gap-2.5 px-1.5 py-1.5")}
      >
        <Avatar name={user.name} size={36} />
        {collapsed ? null : (
          <>
            <span className="min-w-0 flex-1">
              <span className="block truncate text-[15px] font-semibold text-heading">{user.name}</span>
              <span className="block truncate text-[13px] text-subtle">{ROLE_LABEL[user.role]} · {org.shortName || org.name}</span>
            </span>
            <ChevronsUpDown className="size-3.5 text-subtle" />
          </>
        )}
      </button>
      {open ? (
        <div role="menu" className={cn("absolute bottom-full z-50 mb-2 w-[248px] rounded-lg border border-line-strong bg-popover p-1 shadow-[var(--shadow-lg)]", collapsed ? "left-0" : "left-0 right-0 w-auto")}>
          <div className="px-2.5 pb-2 pt-1.5">
            <div className="truncate text-[14.5px] font-medium text-heading">{user.name}</div>
            <div className="truncate text-[13px] text-subtle">{user.email}</div>
          </div>
          {orgs.length > 1 ? (
            <>
              <div className="my-1 h-px bg-line" />
              <div className="px-2.5 pb-1 pt-1.5 text-[12px] font-medium uppercase tracking-[0.08em] text-subtle">Business</div>
              {orgs.map((o) => (
                <button
                  key={o.id}
                  role="menuitemradio"
                  aria-checked={o.id === org.id}
                  onClick={() => void switchOrg(o.id)}
                  className="flex h-8 w-full items-center gap-2.5 rounded-md px-2.5 text-left text-[14.5px] text-foreground hover:bg-surface-2"
                >
                  <Building2 className="size-4 text-subtle" />
                  <span className="flex-1 truncate">
                    {o.name}
                    {o.isDemo ? " (demo)" : ""}
                  </span>
                  {o.id === org.id ? <Check className="size-4 text-copper-500" /> : null}
                </button>
              ))}
            </>
          ) : null}
          <div className="my-1 h-px bg-line" />
          <a role="menuitem" href="/guide/meet-bob-quick-start.pdf" target="_blank" rel="noreferrer" onClick={() => setOpen(false)} className="flex h-8 items-center gap-2.5 rounded-md px-2.5 text-[15px] text-foreground hover:bg-surface-2">
            <BookOpen className="size-4 text-subtle" /> Help
          </a>
          <Link role="menuitem" href="/settings" onClick={() => setOpen(false)} className="flex h-8 items-center gap-2.5 rounded-md px-2.5 text-[14.5px] text-foreground hover:bg-surface-2">
            <Settings className="size-4 text-subtle" /> Settings
          </Link>
          {data?.mode.platformAdmin ? (
            <a role="menuitem" href="/support" onClick={() => setOpen(false)} className="flex h-8 items-center gap-2.5 rounded-md px-2.5 text-[14.5px] text-foreground hover:bg-surface-2">
              <Gauge className="size-4 text-subtle" /> Cresaro support
            </a>
          ) : null}
          {data?.mode.platformAdmin ? (
            <Link role="menuitem" href="/cresaro" onClick={() => setOpen(false)} className="flex h-8 items-center gap-2.5 rounded-md px-2.5 text-[14.5px] text-foreground hover:bg-surface-2">
              <Gauge className="size-4 text-subtle" /> Cresaro admin
            </Link>
          ) : null}
          <button role="menuitem" onClick={() => void signOut()} className="flex h-8 w-full items-center gap-2.5 rounded-md px-2.5 text-left text-[14.5px] text-foreground hover:bg-surface-2">
            <LogOut className="size-4 text-subtle" /> Sign out
          </button>
        </div>
      ) : null}
    </div>
  );
}

/* ------------------------------ Mobile chrome ------------------------------ */

/** Detail pages get a back link to their list on phones (the browser back button still works too). */
function backTarget(p: string): { href: string; label: string } | null {
  if (/^\/jobs\/[^/]+\/handover/.test(p)) return null; // the handover has its own back and Save & exit
  if (p.startsWith("/jobs/")) return { href: "/jobs", label: "Projects" };
  if (p.startsWith("/pricing/")) return { href: "/pricing", label: "Tenders" };
  if (p.startsWith("/cresaro")) return { href: "/settings", label: "Settings" };
  if (p.startsWith("/activity")) return { href: "/settings", label: "Settings" };
  if (p.startsWith("/replies")) return { href: "/enquiries", label: "Enquiries" };
  return null;
}

function MobileHeader() {
  const { org, user } = useStore();
  const sample = org.dataMode === "sample";
  const [moreOpen, setMoreOpen] = React.useState(false);
  const pathname = usePathname();
  const parent = backTarget(pathname);
  return (
    <header className="flex h-[calc(52px+env(safe-area-inset-top))] shrink-0 items-center justify-between gap-2 bg-background/90 px-4 pt-[env(safe-area-inset-top)] backdrop-blur-xl sm:px-6 lg:hidden">
      {parent ? (
        <Link href={parent.href} className="-ml-2 flex h-11 min-w-0 items-center gap-1 rounded-lg pr-2 text-[15px] font-semibold text-heading">
          <ChevronLeft className="size-5" aria-hidden /> {parent.label}
        </Link>
      ) : (
      <Link href="/home" aria-label={`Bob — ${org.shortName || org.name} overview`} className="flex h-11 min-w-0 items-center">
        <BobLogo height={21} tone="dark" title="Bob" />
      </Link>
      )}
      <div className="flex items-center gap-1.5">
        {sample ? (
          <span role="note" title="Fictional sample data. Nothing is sent to anyone." className="inline-flex h-6 items-center gap-1 rounded-full bg-surface-3 px-2 text-[12.5px] font-medium text-muted-foreground">
            <FlaskConical aria-hidden className="size-3" /> Demo
          </span>
        ) : null}
        {/* Two compact controls, both 44px touch targets: everything else (grid), and your account (avatar). */}
        <button onClick={() => setMoreOpen(true)} aria-label="More: everything else" title="More" className="grid size-11 place-items-center rounded-full text-foreground transition-colors hover:bg-surface-2 active:bg-surface-3">
          <LayoutGrid className="size-[22px]" strokeWidth={1.8} aria-hidden />
        </button>
        <button onClick={() => setMoreOpen(true)} aria-label={`Your account: ${user.name}`} title={user.name} className="grid size-11 place-items-center rounded-full transition-opacity active:opacity-80">
          <Avatar name={user.name} size={32} />
        </button>
      </div>
      <MoreSheet open={moreOpen} onOpenChange={setMoreOpen} />
    </header>
  );
}

function MoreSheet({ open, onOpenChange }: { open: boolean; onOpenChange: (o: boolean) => void }) {
  const { user, org, can } = useStore();
  const counts = useNavCounts();
  const orgs = useWorkspaces();
  const pathname = usePathname();
  type Tile = { href: string; label: string; icon: NavItem["icon"]; count: number };
  // Same structure as the desktop sidebar: win the work, deliver it, the records behind it, then money and the rest.
  const groups: { label: string; items: Tile[] }[] = [
    { label: "Pre-construction", items: [{ href: "/enquiries", label: "Enquiries", icon: Inbox, count: counts.unanswered }, { href: "/pricing", label: "Tenders", icon: ClipboardList, count: 0 }] },
    { label: "Live projects", items: [{ href: "/jobs", label: "Projects", icon: HardHat, count: 0 }, { href: "/tasks", label: "Tasks", icon: CheckSquare, count: 0 }, { href: "/materials", label: "Materials", icon: Package, count: 0 }] },
    {
      label: "Database",
      items: [{ href: "/customers", label: "Customers", icon: Users, count: 0 }, { href: "/locations", label: "Locations", icon: MapPin, count: 0 }, ...(can("schedule.read") ? [{ href: "/team", label: "Team", icon: UsersRound, count: 0 }] : []), { href: "/merchants", label: "Merchants", icon: Store, count: 0 }],
    },
    {
      label: can("finance.read") ? "Finance & more" : "More",
      items: [
        ...(can("finance.read") ? [{ href: "/invoices", label: "Money", icon: ReceiptText, count: 0 }] : []),
        ...(can("activity.read") ? [{ href: "/activity", label: "Activity", icon: History, count: 0 }] : []),
        { href: "/settings", label: "Settings", icon: Settings, count: 0 },
        { href: "/settings?open=help", label: "Help", icon: BookOpen, count: 0 },
      ],
    },
  ];
  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent side="bottom" title="More" className="p-4 pb-[max(1rem,env(safe-area-inset-bottom))]">
        <div className="mb-3 flex items-center gap-3 pr-10">
          <Avatar name={user.name} size={40} />
          <div className="min-w-0 flex-1">
            <div className="truncate text-[16px] font-semibold">{user.name}</div>
            <div className="truncate text-[14.5px] text-subtle">
              {ROLE_LABEL[user.role]} · {org.name}
            </div>
          </div>
        </div>
        <div className="space-y-2.5">
          {groups.map((g) => (
            <section key={g.label} aria-label={g.label}>
              <div className="mb-1 px-0.5 text-[11.5px] font-semibold uppercase tracking-[0.07em] text-subtle">{g.label}</div>
              <div className="grid grid-cols-4 gap-1.5">
                {g.items.map((l) => {
                  const active = isActive(pathname, l.href);
                  return (
                    <Link
                      key={l.href}
                      href={l.href}
                      onClick={() => onOpenChange(false)}
                      aria-current={active ? "page" : undefined}
                      className={cn(
                        "relative flex h-[62px] min-w-0 flex-col items-center justify-center gap-1 rounded-xl px-0.5 text-[11.5px] font-medium tracking-[-0.01em] ring-1 transition active:scale-[0.97] min-[380px]:px-1 min-[380px]:text-[12.5px] min-[380px]:tracking-normal",
                        active ? "bg-copper-500/10 text-accent-fg ring-copper-500/40" : "bg-card text-foreground ring-line shadow-[var(--shadow-xs)]",
                      )}
                    >
                      <l.icon className={cn("size-5 shrink-0", active ? "text-accent-icon" : "text-foreground/70")} />
                      <span className="max-w-full truncate">{l.label}</span>
                      {l.count ? <span className="tabular absolute right-1 top-1 grid h-5 min-w-5 place-items-center rounded-full bg-copper-500 px-1.5 text-[12px] font-semibold text-white">{l.count}</span> : null}
                    </Link>
                  );
                })}
              </div>
            </section>
          ))}
        </div>
        {orgs.length > 1 ? (
          <>
            <div className="mt-4 text-[12.5px] font-medium uppercase tracking-[0.08em] text-subtle">Switch business</div>
            <div className="mt-2 space-y-1.5">
              {orgs.map((o) => (
                <button
                  key={o.id}
                  onClick={() => void switchOrg(o.id)}
                  aria-pressed={o.id === org.id}
                  className={cn("flex h-11 w-full items-center gap-2 rounded-xl px-4 text-left text-[15px] ring-1", o.id === org.id ? "bg-copper-500/10 text-accent-fg ring-copper-500/40" : "bg-card text-muted-foreground ring-line")}
                >
                  <Building2 className="size-4" /> <span className="flex-1">{o.name}{o.isDemo ? " (demo)" : ""}</span>
                  {o.id === org.id ? <Check className="size-4" /> : null}
                </button>
              ))}
            </div>
          </>
        ) : null}
        <button onClick={() => void signOut()} className="mt-3 flex h-11 w-full items-center justify-center gap-2 rounded-xl text-[15px] text-muted-foreground ring-1 ring-line">
          <LogOut className="size-4" /> Sign out
        </button>
        <div className="mt-3 flex justify-center opacity-60">
          <BobLogo height={12} tone="dark" byline />
        </div>
      </SheetContent>
    </Sheet>
  );
}

/** Floating dark tab bar: Home · Diary · Bob's microphone · Projects · Tasks. */
function BottomNav() {
  const pathname = usePathname();
  const { due } = useNavCounts();
  const side = (href: string, label: string, Icon: NavItem["icon"], count = 0) => {
    const active = isActive(pathname, href);
    return (
      <Link
        href={href}
        aria-current={active ? "page" : undefined}
        className={cn("relative flex h-full flex-col items-center justify-center gap-0.5 text-[11.5px] font-medium transition-colors", active ? "text-copper-400" : "text-white/60 active:text-white")}
      >
        <span className="relative">
          <Icon className="size-5" strokeWidth={active ? 2 : 1.7} />
          {count ? <span className="tabular absolute -right-2 -top-1.5 grid h-[16px] min-w-[16px] place-items-center rounded-full bg-copper-500 px-1 text-[10px] font-semibold text-white ring-2 ring-sidebar">{count}</span> : null}
        </span>
        {label}
      </Link>
    );
  };
  return (
    <nav aria-label="Main" className="pointer-events-none absolute inset-x-0 bottom-0 z-30 px-3 pb-[max(8px,env(safe-area-inset-bottom))] lg:hidden">
      <div className="pointer-events-auto relative mx-auto grid h-[58px] max-w-md grid-cols-5 rounded-[22px] bg-sidebar/95 shadow-[0_8px_24px_-8px_rgb(0_0_0/0.4),0_0_0_1px_rgb(255_255_255/0.06)_inset] backdrop-blur-xl">
        {side("/home", "Home", House)}
        {side("/week", "Calendar", CalendarDays)}
        <div className="relative flex items-center justify-center">
          <Link
            href="/assistant?listen=1"
            aria-label="Ask Bob — tap to talk"
            className="relative -mt-6 grid size-[56px] place-items-center rounded-full bg-gradient-to-b from-[#f9a25c] to-[#ea7424] text-white shadow-[0_0_0_4px_#19191b,0_5px_12px_rgb(243_135_53/0.22)] transition active:scale-95"
          >
            <span aria-hidden className="absolute inset-0 rounded-full ring-1 ring-white/25 motion-safe:animate-breathe" />
            <Mic className="size-6" strokeWidth={2} />
          </Link>
        </div>
        {side("/jobs", "Projects", HardHat)}
        {side("/tasks", "Tasks", CheckSquare, due)}
      </div>
    </nav>
  );
}

function AssistantPanel() {
  const ui = useUI();
  return (
    <Sheet open={ui.assistantOpen} onOpenChange={ui.setAssistantOpen}>
      <SheetContent title="Bob" className="theme-dark bg-background sm:w-[480px] [&>button:last-child]:hidden">
        <AssistantView variant="panel" onClose={() => ui.setAssistantOpen(false)} />
      </SheetContent>
    </Sheet>
  );
}
