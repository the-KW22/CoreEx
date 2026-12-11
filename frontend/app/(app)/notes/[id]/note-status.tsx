import { TriangleAlertIcon } from "lucide-react";
import Link from "next/link";

import { Button } from "@/components/ui/button";

export type Status = "saved" | "unsaved" | "saving" | "conflict" | "error";
// The line above the title: what just happened, with an optional link in the middle.
export type Notice = { before: string; link?: { href: string; label: string }; after?: string };

export function SaveStatus({ status, savedAt }: { status: Status; savedAt: string }) {
  return (
    <p role="status" className="shrink-0 text-xs text-muted-foreground">
      {status === "saving" && "Saving…"}
      {status === "unsaved" && "Unsaved changes"}
      {status === "saved" && (
        <>
          Saved at{" "}
          <time dateTime={savedAt} suppressHydrationWarning>
            {new Date(savedAt).toLocaleTimeString()}
          </time>
        </>
      )}
      {(status === "conflict" || status === "error") && "Not saved"}
    </p>
  );
}

export function ConflictAlert({
  by,
  error,
  busy,
  onKeepMine,
  onLoadTheirs,
}: {
  by: string | null;
  error: string;
  busy: boolean;
  onKeepMine: () => void;
  onLoadTheirs: () => void;
}) {
  return (
            <div role="alert" className="grid gap-3 rounded-[10px] border border-destructive/50 bg-destructive/10 p-4">
              <p className="flex items-start gap-2 text-sm">
                <TriangleAlertIcon aria-hidden className="mt-0.5 size-4 shrink-0 text-destructive" />
                This Note was changed {by ? `by ${by}` : "somewhere else"} since you opened it. Keep your version, or load the other one?
                Loading the other one keeps your text as a new Note first.
              </p>
              {error && <p className="text-sm">{error}</p>}
              <div className="flex flex-wrap gap-2">
                <Button type="button" size="sm" disabled={busy} onClick={onKeepMine}>
                  Keep mine
                </Button>
                <Button type="button" size="sm" variant="outline" disabled={busy} onClick={onLoadTheirs}>
                  Load theirs
                </Button>
              </div>
            </div>
  );
}

export function NoticeLine({ notice, onDismiss }: { notice: Notice | null; onDismiss: () => void }) {
  return (
    <>
          {/* Always here (and out of the layout): a live region is only announced when it already exists. */}
          <p aria-live="polite" className="sr-only">
            {notice && `${notice.before}${notice.link?.label ?? ""}${notice.after ?? ""}`}
          </p>
          {notice && (
            <p className="flex flex-wrap items-center gap-x-2 rounded-[10px] border border-border bg-surface p-3 text-sm">
              <span>
                {notice.before}
                {notice.link && (
                  <Link href={notice.link.href} className="font-medium underline underline-offset-2">
                    {notice.link.label}
                  </Link>
                )}
                {notice.after}
              </span>
              <Button type="button" size="sm" variant="ghost" onClick={onDismiss}>
                Dismiss
              </Button>
            </p>
          )}
    </>
  );
}

export function SaveError({ message, onRetry }: { message: string; onRetry: () => void }) {
  return (
            <div
              role="alert"
              className="flex flex-wrap items-center gap-3 rounded-[10px] border border-destructive/50 bg-destructive/10 p-4 text-sm"
            >
              <span className="flex-1">{message}</span>
              <Button type="button" size="sm" variant="outline" onClick={onRetry}>
                Try again
              </Button>
            </div>
  );
}

export function NoteInfo({
  createdAt,
  updatedAt,
  editedBy,
  words,
}: {
  createdAt: string;
  updatedAt: string;
  editedBy: string | null;
  words: number;
}) {
  return (
      <section aria-labelledby="info-heading" className="grid gap-2">
        <h2 id="info-heading" className="text-xs font-semibold text-muted-foreground">
          Info
        </h2>
        <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1 text-sm">
          <dt className="text-muted-foreground">Created</dt>
          <dd>
            <time dateTime={createdAt} suppressHydrationWarning>
              {new Date(createdAt).toLocaleString()}
            </time>
          </dd>
          <dt className="text-muted-foreground">Updated</dt>
          <dd>
            <time dateTime={updatedAt} suppressHydrationWarning>
              {new Date(updatedAt).toLocaleString()}
            </time>
          </dd>
          {editedBy && (
            <>
              <dt className="text-muted-foreground">Edited by</dt>
              <dd className="break-words">{editedBy}</dd>
            </>
          )}
          <dt className="text-muted-foreground">Words</dt>
          <dd className="font-mono">{words}</dd>
        </dl>
      </section>
  );
}
