"use client";

import { useDraggable } from "@dnd-kit/core";
import { MoreHorizontalIcon } from "lucide-react";
import Link from "next/link";
import type { ReactNode } from "react";

import { TagBadge } from "@/components/tag-badge";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { STAGES, closeReasonLabel, type Stage } from "@/lib/career/applications";
import type { Card } from "@/lib/career/board";
import { cn } from "@/lib/utils";

// Stage colours reuse the Tag colour tokens (DESIGN.md 4.4), so both themes and their contrast come for free.
export const STAGE_DOT: Record<Stage, string> = {
  SAVED: "var(--tag-gray)",
  APPLIED: "var(--tag-blue)",
  SCREENING: "var(--tag-teal)",
  INTERVIEW: "var(--tag-yellow)",
  OFFER: "var(--tag-green)",
  CLOSED: "var(--tag-gray)",
};

// Written out in full: Tailwind finds class names by reading the source, not by running it.
const BADGE = {
  warn: "text-(--tag-yellow) bg-[color-mix(in_srgb,var(--tag-yellow)_var(--tag-tint),transparent)]",
  accent: "text-(--tag-blue) bg-[color-mix(in_srgb,var(--tag-blue)_var(--tag-tint),transparent)]",
};

// What one card shows. The title link covers the whole card; anything clickable on top of it needs `relative`.
export function CardFace({ card, menu }: { card: Card; menu?: ReactNode }) {
  const shown = card.tags.slice(0, 2);
  return (
    <>
      <div className="flex items-center gap-2">
        <span
          aria-hidden="true"
          className="grid size-6 shrink-0 place-items-center rounded-md bg-surface text-xs font-semibold"
        >
          {card.company.charAt(0).toUpperCase()}
        </span>
        <span className="min-w-0 flex-1 truncate text-xs text-muted-foreground">{card.company}</span>
        {menu}
      </div>
      <Link
        href={`/career/applications/${card.id}`}
        draggable={false}
        className="font-medium leading-snug after:absolute after:inset-0 after:content-['']"
      >
        {card.title}
      </Link>
      {card.location && <p className="truncate text-xs text-muted-foreground">{card.location}</p>}
      {card.badge && (
        <p className={cn("w-fit max-w-full truncate rounded-md px-2 py-0.5 text-xs font-medium", BADGE[card.badge.tone])}>
          {card.badge.label}
        </p>
      )}
      {shown.length > 0 && (
        <p className="flex flex-wrap gap-1">
          {shown.map((t) => (
            <TagBadge key={t.id} name={t.name} colour={t.colour} className="px-2 py-0 text-[11px]" />
          ))}
          {card.tags.length > shown.length && (
            <span className="text-xs text-muted-foreground">+{card.tags.length - shown.length}</span>
          )}
        </p>
      )}
      <p className="text-xs text-muted-foreground">
        {card.stage === "CLOSED" && card.closeReason ? closeReasonLabel(card.closeReason) : card.inStage}
      </p>
    </>
  );
}

// The accessible way to move a card, and the only one on a keyboard: the drag itself is pointer and touch.
function CardMenu({ card, onMove }: { card: Card; onMove: (to: Stage) => void }) {
  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        aria-label={`Actions for ${card.label}`}
        className="relative z-10 -m-1 rounded-md p-1 text-muted-foreground hover:bg-surface hover:text-foreground"
      >
        <MoreHorizontalIcon className="size-4" aria-hidden="true" />
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end">
        <DropdownMenuLabel>Move to</DropdownMenuLabel>
        {STAGES.filter((s) => s.stage !== card.stage).map((s) => (
          <DropdownMenuItem key={s.stage} onSelect={() => onMove(s.stage)}>
            {s.label}
          </DropdownMenuItem>
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

// No role or tabindex from dnd-kit: the card already holds a link and a menu, and a draggable button around them
// would be a nested control. Keyboard users move cards with the menu.
export function DraggableCard({ card, onMove }: { card: Card; onMove: (to: Stage) => void }) {
  const { setNodeRef, listeners, isDragging } = useDraggable({ id: card.id });
  return (
    <li
      ref={setNodeRef}
      {...listeners}
      className={cn(
        "relative grid cursor-grab gap-2 rounded-[10px] border border-border bg-background p-3 hover:border-muted-foreground",
        isDragging && "opacity-40",
      )}
    >
      <CardFace card={card} menu={<CardMenu card={card} onMove={onMove} />} />
    </li>
  );
}

// What follows the pointer: three facts at most.
export function CardPreview({ card }: { card: Card }) {
  return (
    <div className="grid w-60 cursor-grabbing gap-1 rounded-[10px] border border-border bg-surface-raised p-3 shadow-lg">
      <span className="truncate text-xs text-muted-foreground">{card.company}</span>
      <span className="font-medium leading-snug">{card.title}</span>
      <span className="text-xs text-muted-foreground">{card.location || card.inStage}</span>
    </div>
  );
}
