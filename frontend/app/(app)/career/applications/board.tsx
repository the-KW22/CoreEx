"use client";

import {
  DndContext,
  DragOverlay,
  MouseSensor,
  TouchSensor,
  useSensor,
  useSensors,
  type DragEndEvent,
  type DragStartEvent,
} from "@dnd-kit/core";
import { PlusIcon } from "lucide-react";
import { useRef, useState } from "react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { CLOSE_REASONS, STAGES, stageLabel, type CloseReason, type Stage } from "@/lib/career/applications";
import { matches, type Card } from "@/lib/career/board";

import { moveOnBoard } from "./actions";
import { CardPreview, DraggableCard } from "./board-card";
import { Column } from "./board-column";
import { NewApplication } from "./new-application";

const UNDO_MS = 5000;

// The Board: one column per Stage. A card is dragged to another column (or moved with its ⋯ menu), the card
// shows there at once, and the write is sent when the Undo toast closes. The write names the Stage the card was seen
// in, so a move made elsewhere meanwhile wins and the card snaps back to where it now is.
// shortcut: a move still inside its Undo window is lost if the tab closes, flush it on pagehide when that bites.
export function Board({
  cards: rows,
  tags,
  aiOn,
  initial,
}: {
  cards: Card[];
  tags: { id: string; name: string }[];
  aiOn: boolean;
  initial: { q: string; tag: string };
}) {
  const [search, setSearch] = useState(initial.q);
  const [tagId, setTagId] = useState(initial.tag);
  // Kept in the address so a reload or a shared link shows the same cards. The server ignores both.
  const remember = (q: string, tag: string) => {
    const url = new URL(window.location.href);
    for (const [key, value] of [["q", q], ["tag", tag]]) {
      if (value) url.searchParams.set(key, value);
      else url.searchParams.delete(key);
    }
    window.history.replaceState(null, "", url);
  };
  const server = Object.fromEntries(rows.map((r) => [r.id, r.stage])) as Record<string, Stage>;
  // Where the User put a card, until the server has it there (or refused).
  const [placed, setPlaced] = useState<Record<string, Stage>>({});
  const queue = useRef<Promise<unknown>>(Promise.resolve());
  const [closing, setClosing] = useState<{ id: string; title: string } | null>(null);
  const [reason, setReason] = useState<CloseReason>("NOT_SELECTED");
  const [dragging, setDragging] = useState<string | null>(null);
  const [closedOpen, setClosedOpen] = useState(false);

  const stageOf = (id: string) => placed[id] ?? server[id];
  const without = (all: Record<string, Stage>, id: string) => Object.fromEntries(Object.entries(all).filter(([key]) => key !== id));

  function place(id: string, title: string, to: Stage, closeReason?: CloseReason) {
    const from = stageOf(id);
    if (from === to) return;
    let cancelled = false;
    let sent = false;
    setPlaced((all) => ({ ...all, [id]: to }));
    const send = () => {
      if (cancelled || sent) return;
      sent = true;
      queue.current = queue.current.then(async () => {
        // Moves of one card are sent in the order made, so the Stage it was seen in is the one it was dragged from.
        // A failed call must not break the queue for the moves behind it.
        const answer = await moveOnBoard(id, from, to, closeReason).catch(() => "error" as const);
        // A later move of the same card keeps its own place; the page already shows this one.
        setPlaced((all) => (answer === "saved" && all[id] !== to ? all : without(all, id)));
        if (answer === "saved") return;
        toast.error(
          answer === "conflict"
            ? `${title} was moved somewhere else, so your move was not made. The board shows where it is now.`
            : `Could not move ${title}. Try again.`,
        );
      });
    };
    toast(`Moved ${title} to ${stageLabel(to)}`, {
      duration: UNDO_MS,
      action: {
        label: "Undo",
        onClick: () => {
          cancelled = true;
          setPlaced((all) => (from === server[id] ? without(all, id) : { ...all, [id]: from }));
        },
      },
      onDismiss: send,
      onAutoClose: send,
    });
  }

  function request(id: string, title: string, to: Stage) {
    if (stageOf(id) === to) return;
    if (to === "CLOSED") setClosing({ id, title });
    else place(id, title, to);
  }

  // A mouse drags after a few pixels; a finger only after a short hold, so a swipe still scrolls the board.
  const sensors = useSensors(
    useSensor(MouseSensor, { activationConstraint: { distance: 6 } }),
    useSensor(TouchSensor, { activationConstraint: { delay: 250, tolerance: 8 } }),
  );
  const drop = (e: DragEndEvent) => {
    setDragging(null);
    const row = rows.find((r) => r.id === e.active.id);
    if (row && e.over) request(row.id, row.title, e.over.id as Stage);
  };
  const lifted = rows.find((r) => r.id === dragging);

  return (
    <DndContext
      sensors={sensors}
      onDragStart={(e: DragStartEvent) => setDragging(String(e.active.id))}
      onDragEnd={drop}
      onDragCancel={() => setDragging(null)}
    >
      <Dialog open={closing !== null} onOpenChange={(open) => !open && setClosing(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Close Application</DialogTitle>
            <DialogDescription>{closing?.title}</DialogDescription>
          </DialogHeader>
          <label className="grid gap-2 text-sm">
            Why did {closing?.title} close?
            <select
              value={reason}
              onChange={(e) => setReason(e.target.value as CloseReason)}
              className="h-9 rounded-lg border border-border bg-surface px-3"
            >
              {CLOSE_REASONS.map((r) => (
                <option key={r.reason} value={r.reason}>
                  {r.label}
                </option>
              ))}
            </select>
          </label>
          <DialogFooter>
            <Button type="button" variant="ghost" onClick={() => setClosing(null)}>
              Cancel
            </Button>
            <Button
              type="button"
              onClick={() => {
                if (closing) place(closing.id, closing.title, "CLOSED", reason);
                setClosing(null);
              }}
            >
              Close Application
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <div className="mb-3 flex flex-wrap gap-2">
        <input
          type="search"
          aria-label="Search company or role"
          placeholder="Search company or role"
          value={search}
          onChange={(e) => {
            setSearch(e.target.value);
            remember(e.target.value, tagId);
          }}
          className="h-9 min-w-48 flex-1 rounded-lg border border-border bg-surface px-3"
        />
        <select
          aria-label="Filter by Tag"
          value={tagId}
          onChange={(e) => {
            setTagId(e.target.value);
            remember(search, e.target.value);
          }}
          className="h-9 rounded-lg border border-border bg-surface px-3"
        >
          <option value="">All Tags</option>
          {tags.map((t) => (
            <option key={t.id} value={t.id}>
              {t.name}
            </option>
          ))}
        </select>
      </div>
      <div className="flex items-start gap-3 overflow-x-auto pb-2">
        {STAGES.map(({ stage, label }) => {
          const cards = rows.filter((r) => stageOf(r.id) === stage && matches(r, search, tagId));
          const collapsed = stage === "CLOSED" && !closedOpen;
          return (
            <Column
              key={stage}
              stage={stage}
              label={label}
              count={cards.length}
              collapsed={collapsed}
              onToggle={stage === "CLOSED" ? () => setClosedOpen(!closedOpen) : undefined}
              add={
                stage === "CLOSED" ? undefined : (
                  <NewApplication
                    aiOn={aiOn}
                    stage={stage}
                    trigger={
                      <button
                        type="button"
                        aria-label={`Add to ${label}`}
                        className="rounded-md p-1 text-muted-foreground hover:bg-surface hover:text-foreground"
                      >
                        <PlusIcon className="size-4" aria-hidden="true" />
                      </button>
                    }
                  />
                )
              }
            >
              {cards.map((row) => (
                <DraggableCard key={row.id} card={{ ...row, stage }} onMove={(to) => request(row.id, row.title, to)} />
              ))}
            </Column>
          );
        })}
      </div>
      <DragOverlay>{lifted && <CardPreview card={lifted} />}</DragOverlay>
    </DndContext>
  );
}
