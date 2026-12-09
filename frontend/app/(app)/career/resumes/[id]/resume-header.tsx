import { ChevronDownIcon, ChevronLeftIcon, LockIcon, LockOpenIcon, Redo2Icon, Undo2Icon } from "lucide-react";
import Link from "next/link";
import { useState } from "react";

import { Button } from "@/components/ui/button";
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "@/components/ui/collapsible";
import { cn } from "@/lib/utils";

import type { init } from "./store";

const MODES = ["write", "design", "check", "history"] as const;
export type Mode = (typeof MODES)[number];

// The name, save status, Undo, Redo, Lock, Details and the mode tabs.
export function ResumeHeader({
  kind,
  state,
  locked,
  notice,
  mode,
  organise,
  backlinks,
  onTitle,
  onRetry,
  onUndo,
  onRedo,
  onToggleLock,
  onMode,
}: {
  kind: "RESUME" | "CV";
  state: ReturnType<typeof init>;
  locked: boolean;
  notice: string;
  mode: Mode;
  organise: React.ReactNode;
  backlinks: React.ReactNode;
  onTitle: (value: string) => void;
  onRetry: () => void;
  onUndo: () => void;
  onRedo: () => void;
  onToggleLock: () => void;
  onMode: (mode: Mode) => void;
}) {
  // The Folder, Tags and Backlinks, folded away until asked for.
  const [details, setDetails] = useState(false);
  const unsavedLabel = state.status === "error" ? "Not saved" : state.status === "saving" ? "Saving…" : state.status === "unsaved" ? "Unsaved changes" : "Saved";

  return (
    <header className="grid gap-3 border-b border-border pb-4">
      <Link href={kind === "CV" ? "/career/cv" : "/career/resumes"} className="inline-flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground">
        <ChevronLeftIcon aria-hidden className="size-4" />
        {kind === "CV" ? "CV" : "Resumes"}
      </Link>
      <div className="flex flex-wrap items-center gap-3">
        <label className="min-w-0 flex-1">
          <span className="sr-only">{kind === "CV" ? "CV name" : "Resume name"}</span>
          <input
            value={state.title}
            disabled={locked}
            maxLength={200}
            onChange={(e) => onTitle(e.target.value)}
            className="h-11 w-full rounded-lg border border-transparent bg-transparent px-2 text-2xl font-semibold tracking-tight hover:border-border focus:border-link"
          />
        </label>
        <p role="status" className="text-sm text-muted-foreground">
          {unsavedLabel}
        </p>
        {state.status === "error" && (
          <Button type="button" variant="outline" size="sm" onClick={onRetry}>
            Retry
          </Button>
        )}
        <Button type="button" variant="outline" size="icon" aria-label="Undo" disabled={locked || state.past.length === 0} onClick={onUndo}>
          <Undo2Icon aria-hidden />
        </Button>
        <Button type="button" variant="outline" size="icon" aria-label="Redo" disabled={locked || state.future.length === 0} onClick={onRedo}>
          <Redo2Icon aria-hidden />
        </Button>
        <Button type="button" variant="outline" size="sm" onClick={onToggleLock}>
          {locked ? <LockOpenIcon aria-hidden /> : <LockIcon aria-hidden />}
          {locked ? "Unlock" : "Lock"}
        </Button>
      </div>
      {locked && (
        <p className="rounded-lg border border-border bg-surface px-3 py-2 text-sm">
          This Resume is locked. Unlock it to change it.
        </p>
      )}
      <Collapsible open={details} onOpenChange={setDetails} className="grid gap-3">
        <div>
          <CollapsibleTrigger asChild>
            <Button type="button" variant="ghost" size="sm">
              <ChevronDownIcon aria-hidden className={cn("transition-transform", !details && "-rotate-90")} />
              Details
            </Button>
          </CollapsibleTrigger>
        </div>
        <CollapsibleContent className="grid gap-3">
          <section aria-label="Folder and Tags" className="flex flex-wrap items-start gap-x-8 gap-y-3 text-sm">
            {organise}
          </section>
          {backlinks}
        </CollapsibleContent>
      </Collapsible>
      {notice && (
        <p role="status" className="rounded-lg border border-border bg-surface px-3 py-2 text-sm">
          {notice}
        </p>
      )}
      <nav aria-label="Mode" className="-mb-px flex gap-1 text-sm">
        {MODES.map((m) => (
          <button
            key={m}
            type="button"
            aria-current={mode === m ? "page" : undefined}
            onClick={() => onMode(m)}
            className={cn(
              "-mb-px border-b-2 px-3 py-2 text-muted-foreground hover:text-foreground",
              mode === m ? "border-link font-medium text-foreground" : "border-transparent",
            )}
          >
            {m === "write" ? "Write" : m === "design" ? "Design" : m === "check" ? "Check" : "History"}
          </button>
        ))}
      </nav>
    </header>
  );
}
