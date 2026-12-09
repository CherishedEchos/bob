"use client";

import * as React from "react";
import { ChefHat, Home, DoorClosed, Building2, Fence, Footprints, Hammer, ShowerHead } from "lucide-react";
import { fileUrl } from "@/lib/files/upload";
import type { Job, JobFile, JobKind } from "@/lib/types";
import { cn } from "@/lib/utils";

const KIND_ICON: Record<JobKind, typeof Home> = {
  kitchen: ChefHat,
  loft: Home,
  wardrobes: DoorClosed,
  extension: Building2,
  decking: Fence,
  staircase: Footprints,
  bathroom: ShowerHead,
  general: Hammer,
};

const RANK: Record<string, number> = { completion: 3, progress: 2, other: 1, drawing: 0 };

/** The best picture for each job: a finished photo, else the latest progress photo, else any image. */
export function jobCovers(files: JobFile[]): Map<string, JobFile> {
  const out = new Map<string, JobFile>();
  for (const f of files) {
    if (!f.jobId || f.deletedAt || !f.previewable || !f.mimeType.startsWith("image/")) continue;
    const cur = out.get(f.jobId);
    const better = !cur || (RANK[f.category] ?? 0) > (RANK[cur.category] ?? 0) || ((RANK[f.category] ?? 0) === (RANK[cur.category] ?? 0) && f.createdAt > cur.createdAt);
    if (better) out.set(f.jobId, f);
  }
  return out;
}

export function useJobCovers(files: JobFile[]) {
  return React.useMemo(() => jobCovers(files), [files]);
}

/** A job's cover photo, or a flat neutral tile with a small type-of-work mark. */
export function JobCover({ job, file, className, large, small, children }: { job: Pick<Job, "kind" | "title">; file?: JobFile; className?: string; large?: boolean; small?: boolean; children?: React.ReactNode }) {
  const [broken, setBroken] = React.useState(false);
  const Icon = KIND_ICON[job.kind] ?? Hammer;
  const label = file?.description?.startsWith("Illustrative") ? "Illustrative image" : file?.description?.startsWith("Demo photo") ? "Demo photo" : null;
  return (
    <div className={cn("relative overflow-hidden bg-[#efede8]", className)}>
      {file && !broken ? (
        // eslint-disable-next-line @next/next/no-img-element -- private, authenticated file route; sized by the container
        <img
          src={fileUrl(file.id, { thumb: file.hasThumb && !large })}
          alt={file.title || job.title}
          loading="lazy"
          decoding="async"
          onError={() => setBroken(true)}
          className="absolute inset-0 size-full object-cover"
        />
      ) : (
        <div aria-hidden className="absolute inset-0 grid place-items-center bg-[#efede8]">
          <Icon className={cn("text-[#aeaaa1]", large ? "size-10" : small ? "size-[15px]" : "size-7")} strokeWidth={1.5} />
        </div>
      )}
      {label && !broken && !small ? (
        <span className="absolute bottom-2 right-2 rounded bg-black/45 px-1.5 py-0.5 text-[10px] font-medium text-white/90 backdrop-blur-sm">{label}</span>
      ) : null}
      {children}
    </div>
  );
}
