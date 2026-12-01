"use client";

import * as React from "react";
import { Loader2, Square, Volume2, VolumeX } from "lucide-react";
import { useBob } from "@/lib/bob/provider";
import type { BobMessage } from "@/lib/bob/types";
import type { ComposerNotice, ComposerPhase } from "@/lib/voice/use-voice-composer";
import { prime, speakReply, spokenSummary, stopSpeaking, useSpeechOutput } from "@/lib/voice/speech-output";
import { cn } from "@/lib/utils";
import { useStore } from "@/lib/store/store";

/** One line under the mic button that says exactly what's happening. */
export function ComposerStatus({
  phase,
  interim,
  error,
  notice,
  supported,
  dark,
}: {
  phase: ComposerPhase;
  interim: string;
  error: string | null;
  notice: ComposerNotice;
  supported: boolean;
  dark?: boolean;
}) {
  let body: React.ReactNode = null;
  let tone: "muted" | "live" | "warn" = "muted";
  if (phase === "starting") body = "Allow the microphone if your phone asks.";
  else if (phase === "listening") {
    tone = "live";
    body = interim ? (
      <>
        <span className="opacity-60">Hearing: </span>“{interim}”
      </>
    ) : (
      "Speak now. Pause when you're done and I'll send it — or tap Stop to check it first."
    );
  } else if (phase === "stopping") body = "Getting the last of what you said…";
  else if (phase === "sending") {
    tone = "live";
    body = "Sending to Bob…";
  } else if (error) {
    tone = "warn";
    body = `${error} Typing still works.`;
  } else if (notice) {
    tone = notice.tone === "error" ? "warn" : "muted";
    body = notice.text;
  } else if (!supported) body = "Voice isn't available in this browser. Typing works the same.";
  if (!body) return null;
  return (
    <p
      role="status"
      aria-live="polite"
      className={cn(
        "mt-2 px-0.5 text-[15px] leading-snug",
        tone === "live" && (dark ? "text-white" : "text-foreground"),
        tone === "muted" && (dark ? "text-white/70" : "text-muted-foreground"),
        tone === "warn" && "text-warn-fg",
      )}
    >
      {body}
    </p>
  );
}

/** "Speak replies to voice requests" — typed requests always stay silent. */
export function SpeakRepliesToggle({ className, withLabel = true }: { className?: string; withLabel?: boolean }) {
  const { speakReplies, setSpeakReplies } = useBob();
  const out = useSpeechOutput();
  if (!out.supported) return null;
  return (
    <button
      type="button"
      role="switch"
      aria-checked={speakReplies}
      aria-label="Speak replies to voice requests"
      title="Speak replies to voice requests"
      onClick={() => {
        if (!speakReplies) prime();
        setSpeakReplies(!speakReplies);
      }}
      className={cn(
        withLabel
          ? cn("inline-flex h-9 shrink-0 items-center gap-1.5 rounded-lg px-2.5 text-[14px] font-medium ring-1 transition", speakReplies ? "bg-copper-500/12 text-accent-fg ring-copper-500/40" : "text-muted-foreground ring-line-strong hover:text-foreground")
          : cn("grid size-11 shrink-0 place-items-center rounded-full transition hover:bg-surface-3", speakReplies ? "text-[#FAF9F6]" : "text-white/45"),
        className,
      )}
    >
      {speakReplies ? <Volume2 className={withLabel ? "size-4" : "size-6"} strokeWidth={withLabel ? 2 : 1.7} /> : <VolumeX className={withLabel ? "size-4" : "size-6"} strokeWidth={withLabel ? 2 : 1.7} />}
      {withLabel ? <span>{speakReplies ? "Speak replies: on" : "Speak replies: off"}</span> : null}
    </button>
  );
}

/** Read aloud / Stop speaking for one of Bob's replies, and which voice played it. */
export function ReadAloudButton({ message, request }: { message: BobMessage; request?: string }) {
  const out = useSpeechOutput();
  // Technical voice details (provider errors) are for Cresaro support only.
  const diagnostics = !!useStore().data.mode.platformAdmin;
  if (!out.supported) return null;
  const loading = out.loadingId === message.id;
  const speaking = out.speakingId === message.id;
  const text = spokenSummary([message], request);
  if (!text) return null;
  const played = out.lastVoice?.id === message.id ? out.lastVoice.engine : null;
  return (
    <div className="mt-1.5 flex flex-wrap items-center gap-x-2 gap-y-1">
      <button
        type="button"
        onClick={() => {
          if (speaking || loading) stopSpeaking();
          else {
            prime();
            speakReply(message.id, text);
          }
        }}
        className={cn(
          "inline-flex h-9 items-center gap-1.5 rounded-lg px-2 text-[14.5px] font-medium transition",
          speaking || loading ? "bg-copper-500/12 text-accent-fg" : "text-subtle hover:text-foreground",
        )}
      >
        {loading ? <Loader2 className="size-4 animate-spin" /> : speaking ? <Square className="size-3.5 fill-current" /> : <Volume2 className="size-4" />}
        {loading ? "Getting Bob's voice…" : speaking ? "Stop speaking" : "Read aloud"}
      </button>
      {played ? (
        <span data-voice={played} className={cn("rounded-md px-1.5 py-0.5 text-[13px] font-medium", played === "elevenlabs" ? "bg-copper-500/12 text-accent-fg" : "bg-surface-3 text-subtle")}>
          {played === "elevenlabs" ? "Bob's voice" : "Device voice (fallback)"}
        </span>
      ) : null}
      {played === "browser" && out.fallbackReason ? <span className="w-full text-[13px] text-subtle">Why: {diagnostics ? out.fallbackReason : "Bob's voice wasn't available just now, so this device read it."}</span> : null}
    </div>
  );
}

/** What the server is set up to speak with — for the Ask Bob menu. */
export function useTtsStatus() {
  const [status, setStatus] = React.useState<{ configured: boolean; voiceId?: string } | null>(null);
  React.useEffect(() => {
    let live = true;
    fetch("/api/tts", { credentials: "same-origin" })
      .then((r) => (r.ok ? r.json() : null))
      .then((j) => live && setStatus(j))
      .catch(() => live && setStatus(null));
    return () => {
      live = false;
    };
  }, []);
  return status;
}
