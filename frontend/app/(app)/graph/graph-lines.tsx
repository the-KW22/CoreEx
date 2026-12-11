import type { GraphEdge, Point } from "@/lib/graph/graph";
import type { CanvasNode } from "@/lib/graph/graph-tree";

import { fade } from "./fade";

// Class strings are fixed up front: this runs for every node and Link on every frame.
const LINK_ON = `stroke-link ${fade}`;
const LINK_OFF = `stroke-muted-foreground ${fade}`;
// The Links, and under them the faint dashes between Notes close in meaning.
export function GraphLines({
  edges,
  similar,
  pos,
  byId,
  radius,
  active,
  lit,
  dimmed,
  k,
  arrowId,
}: {
  edges: GraphEdge[];
  similar?: GraphEdge[];
  pos: Map<string, Point>;
  byId: Map<string, CanvasNode>;
  radius: (node: CanvasNode) => number;
  active: string | null;
  /** Something is lit up, so the other lines step back. */
  lit: boolean;
  dimmed?: Set<string>;
  k: number;
  arrowId: string;
}) {
  return (
    <>
      {similar?.map((e) => {
        const a = pos.get(e.source);
        const b = pos.get(e.target);
        if (!a || !b) return null;
        const on = active === e.source || active === e.target;
        return (
          <line
            key={`similar-${e.source}-${e.target}`}
            aria-hidden
            x1={a.x}
            y1={a.y}
            x2={b.x}
            y2={b.y}
            className={`pointer-events-none ${LINK_OFF}`}
            strokeWidth={0.8 / k}
            strokeDasharray={`${2 / k} ${5 / k}`}
            style={{ strokeOpacity: on ? 0.8 : lit ? 0.08 : 0.3 }}
          />
        );
      })}
      {edges.map((e) => {
        const a = pos.get(e.source)!;
        const b = pos.get(e.target)!;
        const on = active !== null && (e.source === active || e.target === active);
        const stub = byId.get(e.source)!.stub || byId.get(e.target)!.stub;
        // End the line at the target's edge so its arrow stays visible.
        const gap = (radius(byId.get(e.target)!) + 3) / (Math.hypot(b.x - a.x, b.y - a.y) || 1);
        return (
          <line
            key={`${e.source}-${e.target}`}
            x1={a.x}
            y1={a.y}
            x2={b.x - (b.x - a.x) * gap}
            y2={b.y - (b.y - a.y) * gap}
            className={on ? LINK_ON : LINK_OFF}
            strokeWidth={(on ? 1.6 : 0.8) / k}
            strokeDasharray={stub ? `${4 / k} ${4 / k}` : undefined}
            style={{ strokeOpacity: on ? 1 : lit || dimmed?.has(e.source) || dimmed?.has(e.target) ? 0.12 : 0.35 }}
            markerEnd={on ? `url(#${arrowId})` : undefined}
          />
        );
      })}
    </>
  );
}
