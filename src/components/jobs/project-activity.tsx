"use client";

/* eslint-disable @next/next/no-img-element -- private photos from our own API */

/**
 * Activity: the project's site diary, newest first and grouped by day.
 *
 *  - Each entry shows who, when, what happened, any progress the team confirmed (with its reason) and its photos
 *    as a gallery that opens full size. Photos uploaded on their own appear as their own entries.
 *  - A stage ("Finished" etc.) is shown only where it changed, so the history is kept without a badge on every entry.
 *  - Internal notes (office only) live here too. They come from the server only for Admin (see snapshot.ts) and are
 *    never used in customer handovers.
 *
 * Same grid, cards and type as the Overview (project-ui.tsx).
 */
import * as React from "react";
import { Camera, Lock, NotebookPen, Pencil, Trash2 } from "lucide-react";
import type { Job, JobFile, JobUpdate } from "@/lib/types";
import { api, useStore } from "@/lib/store/store";
import { canSeeInternalNotes } from "@/lib/auth/permissions";
import { fileUrl } from "@/lib/files/upload";
import { cn, todayKey } from "@/lib/utils";
import { formatDayShort, relativeDay } from "@/lib/dates";
import { byEntryDateDesc, entryDateOf } from "@/lib/diary-date";
import { PROGRESS_DOT, PROGRESS_LABEL } from "@/lib/project-progress";
import { toast } from "@/components/ui/toaster";
import { FileViewer } from "@/components/files/files-panel";
import { NotesPanel } from "@/components/common/notes";
import { AddUpdateDialog, STAGE_LABEL } from "@/components/updates/add-update";
import { BTN_DARK, CARD, EASE, FOCUS, Empty, SectionHead } from "./project-ui";

const plural = (n: number, w: string) => `${n} ${w}${n === 1 ? "" : "s"}`;
const PAGE = 20;
const timeOf = (iso: string) => new Date(iso).toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit", timeZone: "Europe/London" });
const isImage = (f: JobFile) => f.mimeType.startsWith("image/") && f.previewable;

type Entry =
  | { kind: "update"; date: string; ts: string; u: JobUpdate; photos: JobFile[]; stageChanged: boolean }
  | { kind: "photos"; date: string; ts: string; key: string; by: string; photos: JobFile[] };

function useEntries(j: Job) {
  const { data } = useStore();
  return React.useMemo(() => {
    const files = (data.files as JobFile[]).filter((f) => f.jobId === j.id && !f.deletedAt);
    const updates = (data.updates as JobUpdate[]).filter((u) => u.jobId === j.id).sort(byEntryDateDesc);
    const photosFor = (u: JobUpdate) => files.filter((f) => f.updateId === u.id).sort((a, b) => a.createdAt.localeCompare(b.createdAt));
    // A stage is shown only when it differs from the previous (older) entry that had one.
    const changed = new Set<string>();
    let last: string | undefined;
    for (const u of [...updates].reverse()) {
      if (u.stage && u.stage !== last) changed.add(u.id);
      if (u.stage) last = u.stage;
    }
    const loose = new Map<string, JobFile[]>();
    for (const f of files.filter((x) => !x.updateId && (x.category === "progress" || x.category === "completion"))) {
      const k = `${f.createdAt.slice(0, 10)}|${f.uploadedBy}`;
      loose.set(k, [...(loose.get(k) ?? []), f]);
    }
    const entries: Entry[] = [
      ...updates.map((u) => ({ kind: "update" as const, date: entryDateOf(u), ts: u.createdAt, u, photos: photosFor(u), stageChanged: changed.has(u.id) })),
      ...[...loose].map(([key, list]) => ({ kind: "photos" as const, key, date: key.slice(0, 10), by: list[0]!.uploadedBy, ts: list.map((f) => f.createdAt).sort().at(-1)!, photos: list.sort((a, b) => a.createdAt.localeCompare(b.createdAt)) })),
    ].sort((a, b) => b.date.localeCompare(a.date) || b.ts.localeCompare(a.ts));
    const photos = entries.flatMap((e) => e.photos).filter(isImage);
    return { entries, updates, photos, photosFor };
  }, [data.files, data.updates, j.id]);
}

export function ProjectActivity({ job: j }: { job: Job }) {
  const { actions, can, user, refresh } = useStore();
  const office = canSeeInternalNotes(user.role);
  const mayAdd = can("notes.write");
  const { entries, updates, photos, photosFor } = useEntries(j);
  const [view, setView] = React.useState<"diary" | "notes">("diary");
  const [adding, setAdding] = React.useState(false);
  const [editing, setEditing] = React.useState<JobUpdate | null>(null);
  const [viewing, setViewing] = React.useState<{ list: JobFile[]; index: number } | null>(null);
  const [shown, setShown] = React.useState(PAGE);
  const open = (list: JobFile[], f: JobFile) => {
    const imgs = list.filter(isImage);
    setViewing({ list: imgs, index: Math.max(0, imgs.indexOf(f)) });
  };
  const remove = async (u: JobUpdate) => {
    if (!window.confirm("Remove this update? Its photos stay in Files.")) return;
    const r = await api<{ error?: string }>(`/api/job-updates/${u.id}`, { method: "DELETE" });
    if (r.status !== 200) return toast(r.body.error ?? "Couldn't remove it", "error");
    toast("Update removed — photos kept in Files");
    await refresh();
  };
  const groups: { date: string; items: Entry[] }[] = [];
  for (const e of entries.slice(0, shown)) {
    const g = groups.at(-1);
    if (g && g.date === e.date) g.items.push(e);
    else groups.push({ date: e.date, items: [e] });
  }
  const today = todayKey();
  const notes = j.notes ?? [];
  const live = ["in_progress", "snagging", "scheduled", "awaiting_deposit"].includes(j.status);

  const addButton = (full?: boolean) =>
    mayAdd ? (
      <button type="button" onClick={() => setAdding(true)} data-testid={full ? "add-update-mobile" : "add-update"} className={cn(BTN_DARK, full && "h-12 w-full justify-center rounded-lg text-[15px]")}>
        <NotebookPen className={full ? "size-[18px]" : "size-3.5"} aria-hidden /> Add update
      </button>
    ) : null;

  return (
    <div className="flex flex-col gap-3 sm:gap-4" data-testid="project-activity">
      {office ? (
        <div role="tablist" aria-label="Project diary" className="inline-flex self-start rounded-lg bg-surface-2 p-1 ring-1 ring-inset ring-line lg:hidden">
          {(["diary", "notes"] as const).map((v) => (
            <button
              key={v}
              type="button"
              role="tab"
              aria-selected={view === v}
              onClick={() => setView(v)}
              data-testid={`activity-${v}`}
              className={cn("inline-flex h-9 items-center gap-1.5 rounded-md px-3.5 text-[13.5px] font-semibold", EASE, FOCUS, view === v ? "bg-card text-heading shadow-sm ring-1 ring-line" : "text-muted-foreground hover:text-heading")}
            >
              {v === "diary" ? "Project diary" : <><Lock className="size-3.5" aria-hidden /> Internal notes{notes.length ? <span className="tabular-nums text-subtle">{notes.length}</span> : null}</>}
            </button>
          ))}
        </div>
      ) : null}

      <div className="flex flex-col gap-3 sm:gap-4 lg:grid lg:grid-cols-[minmax(0,1.5fr)_minmax(0,1fr)] lg:items-start">
        <section className={cn(CARD, view === "notes" && "hidden lg:block")} aria-label="Project diary" data-testid="site-diary">
          <SectionHead
            title="Project diary"
            meta={entries.length ? [plural(updates.length, "update"), photos.length ? plural(photos.length, "photo") : null].filter(Boolean).join(" · ") : null}
            action={<span className="hidden sm:block">{addButton()}</span>}
          />
          {mayAdd ? <div className="mb-4 sm:hidden">{addButton(true)}</div> : null}
          {!entries.length ? (
            <Empty>No updates yet{mayAdd ? " — add what's been done today, with photos." : "."}</Empty>
          ) : (
            <div className="flex flex-col">
              {groups.map((g, gi) => {
                const rel = relativeDay(g.date, today);
                return (
                  <section key={g.date} aria-label={formatDayShort(g.date)} className={cn(gi > 0 && "mt-2 border-t border-line pt-4")}>
                    <h3 className="mb-3 flex items-baseline gap-2 text-[13px] font-semibold uppercase tracking-[0.04em] text-subtle" data-testid="diary-date">
                      <time dateTime={g.date} className="text-heading">{rel}</time>
                      {rel !== formatDayShort(g.date) ? <span className="font-medium normal-case tracking-normal">{formatDayShort(g.date)}</span> : null}
                    </h3>
                    <ol className="flex flex-col gap-5 pb-2">
                      {g.items.map((e) =>
                        e.kind === "photos" ? (
                          <li key={e.key} data-testid="diary-entry">
                            <EntryHead who={e.by} when={timeOf(e.ts)} extra={`added ${plural(e.photos.length, "photo")}`} />
                            <Gallery photos={e.photos} onOpen={(f) => open(e.photos, f)} />
                          </li>
                        ) : (
                          <li key={e.u.id} data-testid="diary-entry">
                            <EntryHead
                              who={e.u.authorName}
                              when={timeOf(e.u.createdAt)}
                              extra={e.stageChanged && e.u.stage ? `marked ${STAGE_LABEL[e.u.stage].toLowerCase()}` : undefined}
                              actions={
                                user.role === "owner" || user.role === "office" || e.u.authorUserId === user.id ? (
                                  <span className="-mr-1.5 flex shrink-0">
                                    <IconBtn label="Edit update" onClick={() => setEditing(e.u)}><Pencil className="size-[15px]" /></IconBtn>
                                    <IconBtn label="Remove update" danger onClick={() => remove(e.u)}><Trash2 className="size-[15px]" /></IconBtn>
                                  </span>
                                ) : null
                              }
                            />
                            {e.u.note ? <p className="mt-1 whitespace-pre-wrap text-[15px] leading-relaxed text-foreground">{e.u.note}</p> : null}
                            {e.u.progress ? (
                              <p className="mt-2 flex items-start gap-2 text-[13.5px] text-muted-foreground" data-testid="diary-progress">
                                <span aria-hidden className={cn("mt-[5px] size-2 shrink-0 rounded-full", PROGRESS_DOT[e.u.progress])} />
                                <span>
                                  Progress confirmed: <span className="font-semibold text-heading">{PROGRESS_LABEL[e.u.progress]}</span>
                                  {e.u.progressReason ? ` — ${e.u.progressReason}` : ""}
                                </span>
                              </p>
                            ) : null}
                            {e.photos.length ? <Gallery photos={e.photos} onOpen={(f) => open(e.photos, f)} /> : null}
                          </li>
                        ),
                      )}
                    </ol>
                  </section>
                );
              })}
              {entries.length > shown ? (
                <button type="button" onClick={() => setShown((n) => n + PAGE)} className={cn("mt-2 h-10 self-start rounded-md px-2 text-[14px] font-semibold text-heading hover:bg-surface-2", EASE, FOCUS)}>
                  Show older entries ({entries.length - shown})
                </button>
              ) : null}
            </div>
          )}
        </section>

        <div className="flex flex-col gap-3 sm:gap-4">
          {photos.length >= 3 ? (
            <section className={cn(CARD, "hidden lg:block")} aria-label="Photos" data-testid="activity-photos">
              <SectionHead title="Photos" meta={plural(photos.length, "photo")} />
              <ul className="grid grid-cols-3 gap-1.5">
                {photos.slice(0, 9).map((f, i) => (
                  <li key={f.id} className="relative">
                    <button type="button" onClick={() => open(photos, f)} aria-label={`View photo${f.description ? `: ${f.description}` : ` ${i + 1}`}`} className={cn("group block aspect-square w-full overflow-hidden rounded-md bg-surface-2", FOCUS)}>
                      <img src={fileUrl(f.id, { thumb: f.hasThumb })} alt="" loading="lazy" className="size-full object-cover transition-transform duration-300 ease-out group-hover:scale-[1.04] motion-reduce:transition-none" />
                      {i === 8 && photos.length > 9 ? <span className="absolute inset-0 grid place-items-center rounded-md bg-black/50 text-[15px] font-semibold text-white">+{photos.length - 9}</span> : null}
                    </button>
                  </li>
                ))}
              </ul>
            </section>
          ) : null}

          {office ? (
            <section className={cn(CARD, view === "diary" && "hidden lg:block")} aria-label="Internal notes" data-testid="internal-notes">
              <SectionHead
                title="Internal notes"
                meta={<span className="inline-flex items-center gap-1"><Lock className="size-3" aria-hidden /> Office only</span>}
              />
              <NotesPanel notes={notes} onAdd={(t) => actions.addJobNote(j.id, t)} placeholder="A note for the office — not shown to Staff or customers" dictate />
            </section>
          ) : null}
        </div>
      </div>

      {adding ? <AddUpdateDialog jobId={j.id} jobTitle={j.title} showProgress={live} onClose={() => setAdding(false)} onSaved={refresh} /> : null}
      {editing ? <AddUpdateDialog jobId={j.id} jobTitle={j.title} existing={editing} existingPhotos={photosFor(editing)} onClose={() => setEditing(null)} onSaved={refresh} /> : null}
      {viewing ? <FileViewer list={viewing.list} index={viewing.index} onIndex={(i) => setViewing({ ...viewing, index: i })} onClose={() => setViewing(null)} /> : null}
    </div>
  );
}

function EntryHead({ who, when, extra, actions }: { who: string; when: string; extra?: string; actions?: React.ReactNode }) {
  return (
    <div className="flex min-h-8 items-start gap-2">
      <div className="flex min-w-0 flex-1 flex-wrap items-center gap-x-1.5 pt-1.5 text-[13.5px] leading-5 text-muted-foreground">
        <span className="font-semibold text-heading">{who}</span>
        <span aria-hidden>·</span>
        <span className="tabular-nums">{when}</span>
        {extra ? (
          <>
            <span aria-hidden>·</span>
            <span>{extra}</span>
          </>
        ) : null}
      </div>
      {actions}
    </div>
  );
}

function IconBtn({ label, onClick, danger, children }: { label: string; onClick: () => void; danger?: boolean; children: React.ReactNode }) {
  return (
    <button type="button" aria-label={label} onClick={onClick} className={cn("grid size-8 place-items-center rounded-md text-subtle hover:bg-surface-3 active:scale-95", danger ? "hover:text-danger-fg" : "hover:text-heading", EASE, FOCUS)}>
      {children}
    </button>
  );
}

/** One photo large; two side by side; three or more as a feature photo and a column, with "+N" on the last. */
function Gallery({ photos, onOpen }: { photos: JobFile[]; onOpen: (f: JobFile) => void }) {
  const imgs = photos.filter(isImage);
  const other = photos.filter((f) => !isImage(f));
  if (!imgs.length && !other.length) return null;
  const tile = (f: JobFile, cls: string, more?: number, full?: boolean) => (
    <button key={f.id} type="button" onClick={() => onOpen(f)} aria-label={`View photo full size${f.description ? `: ${f.description}` : ""}`} className={cn("group relative block overflow-hidden rounded-lg bg-surface-2", FOCUS, cls)}>
      <img src={fileUrl(f.id, full ? {} : { thumb: f.hasThumb })} alt={f.description ?? ""} loading="lazy" className="size-full object-cover transition-transform duration-300 ease-out group-hover:scale-[1.02] motion-reduce:transition-none" />
      {more ? <span className="absolute inset-0 grid place-items-center bg-black/50 text-[17px] font-semibold text-white">+{more}</span> : null}
    </button>
  );
  return (
    <div className="mt-3" data-testid="diary-gallery">
      {imgs.length === 1 ? (
        <>
          {tile(imgs[0]!, "aspect-[16/10] w-full sm:max-w-[560px]", undefined, true)}
          {imgs[0]!.description ? <p className="mt-1.5 text-[13.5px] text-muted-foreground">{imgs[0]!.description}</p> : null}
        </>
      ) : imgs.length === 2 ? (
        <div className="grid grid-cols-2 gap-1.5 sm:max-w-[560px]">{imgs.map((f) => tile(f, "aspect-[4/3]"))}</div>
      ) : imgs.length > 2 ? (
        <div className="grid aspect-[16/10] grid-cols-3 grid-rows-2 gap-1.5 sm:max-w-[560px]">
          {tile(imgs[0]!, "col-span-2 row-span-2", undefined, true)}
          {tile(imgs[1]!, "")}
          {tile(imgs[2]!, "", imgs.length > 3 ? imgs.length - 3 : undefined)}
        </div>
      ) : null}
      {other.length ? (
        <p className="mt-2 flex items-center gap-1.5 text-[13.5px] text-muted-foreground">
          <Camera className="size-3.5" aria-hidden /> {plural(other.length, "other file")} in Files
        </p>
      ) : null}
    </div>
  );
}
