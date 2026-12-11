"use client";

import { useDroppable } from "@dnd-kit/core";
import type { ReactNode } from "react";

import type { Stage } from "@/lib/career/applications";
import { cn } from "@/lib/utils";

import { STAGE_DOT } from "./board-card";

// One Stage's column. Closed can fold to a narrow strip and still takes a dropped card.
export function Column({
  stage,
  label,
  count,
  collapsed,
  onToggle,
  add,
  children,
}: {
  stage: Stage;
  label: string;
  count: number;
  collapsed: boolean;
  onToggle?: () => void;
  add?: ReactNode;
  children: ReactNode;
}) {
  const { setNodeRef, isOver } = useDroppable({ id: stage });
  return (
    <section
      ref={setNodeRef}
      aria-labelledby={`column-${stage}`}
      className={cn(
        "grid content-start gap-2 rounded-[14px] bg-panel p-2 ring-2 ring-transparent transition-colors",
        collapsed ? "sticky right-0 z-10 w-12 shrink-0 self-stretch" : "min-w-52 flex-1",
        isOver && "bg-surface ring-(--link)",
      )}
    >
      <h2 id={`column-${stage}`} className="flex items-center gap-2 px-1 text-sm font-medium">
        {collapsed ? (
          <button
            type="button"
            aria-expanded={false}
            onClick={onToggle}
            className="mx-auto py-1 text-muted-foreground [writing-mode:vertical-rl]"
          >
            {label} · {count}
          </button>
        ) : (
          <>
            <span aria-hidden="true" className="size-2 rounded-full" style={{ background: STAGE_DOT[stage] }} />
            {label}
            <span className="font-mono text-xs font-normal text-muted-foreground">{count}</span>
            {add && <span className="ml-auto">{add}</span>}
            {onToggle && (
              <button
                type="button"
                aria-expanded
                onClick={onToggle}
                className="ml-auto text-xs font-normal text-muted-foreground hover:text-foreground"
              >
                Hide
              </button>
            )}
          </>
        )}
      </h2>
      {!collapsed && (
        <ul className="grid grid-cols-1 max-h-[calc(100vh-18rem)] min-h-16 content-start gap-2 overflow-y-auto overflow-x-hidden">
          {count === 0 && <li className="px-1 py-2 text-sm text-muted-foreground">No Applications</li>}
          {children}
        </ul>
      )}
    </section>
  );
}
