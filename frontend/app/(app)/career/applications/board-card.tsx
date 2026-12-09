import Link from "next/link";
import type { ReactNode } from "react";

import { TagBadge } from "@/components/tag-badge";
import { closeReasonLabel, type Stage } from "@/lib/career/applications";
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
