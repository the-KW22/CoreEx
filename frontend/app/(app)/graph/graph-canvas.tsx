"use client";

import { useReducedMotion } from "motion/react";
import { useRouter } from "next/navigation";
import { useEffect, useId, useMemo, useRef, useState } from "react";

import { Button } from "@/components/ui/button";
import { centreOn, clampZoom, fit, isArrow, labelOpacity, linkMaps, nodeLabel, nodeRadius, pinchView, step, visibleLabels, where, type GraphEdge, type Point, type View } from "@/lib/graph/graph";
import { treeLabel, type CanvasNode } from "@/lib/graph/graph-tree";
import { itemHref } from "@/lib/items";
import type { TagColour } from "@/lib/tag-colour";

import { fade } from "./fade";
import { GraphCard } from "./graph-card";
import { GraphControls } from "./graph-controls";
import { GraphLines } from "./graph-lines";
import { NodeShape } from "./node-shape";
import { useLayout } from "./use-layout";

type Gesture =
  | { kind: "pan"; from: Point; view: View }
  | { kind: "node"; id: string; from: Point; moved: boolean; held: boolean }
  | { kind: "pinch"; was: [Point, Point]; view: View };

const LONG_PRESS_MS = 500;
// A finger never holds quite still, so a tap may wander this far and still be a tap.
const TAP_SLOP = 6;

const PAN_MS = 300;

const NODE = `cursor-pointer outline-none ${fade}`;
const SHAPE = {
  stub: `fill-background stroke-muted-foreground ${fade}`,
  stubColoured: `fill-background stroke-(--tag) ${fade}`,
  active: `fill-foreground ${fade}`,
  idle: `fill-muted-foreground ${fade}`,
  coloured: `fill-(--tag) ${fade}`,
};
// Labels have no transition: their opacity already follows the zoom, and they are only drawn while visible.
const LABEL = "pointer-events-none fill-foreground";

const FOLDER_RADIUS = 11;
// The simulation gets these in Tree mode, where the positions come from the tree.
const NO_NODES: CanvasNode[] = [];
const NO_EDGES: GraphEdge[] = [];

// The picture of a graph that the Graph page and an Item's Connections share: pan, zoom, hover cards, keyboard, and
// dragging nodes. `onDrop` saves where a node was left and `onReset` adds Reset layout; the local graph has neither.
// `tree` is the Tree mode: its nodes stay where the tree puts them, and a Folder opens or shuts instead of being a link.
export function GraphCanvas({
  nodes,
  edges,
  label,
  className,
  centre,
  onDrop,
  onReset,
  tree,
  dimmed,
  colours,
  tagNames,
  legend,
  highlight,
  focusOn,
  onBackgroundClick,
  expand,
  similar,
}: {
  nodes: CanvasNode[];
  edges: GraphEdge[];
  /** The canvas's accessible name. */
  label: string;
  /** The panel's size. */
  className: string;
  /** The open Item, drawn larger. */
  centre?: string;
  onDrop?: (id: string, x: number, y: number) => void;
  onReset?: () => Promise<boolean>;
  tree?: { pos: Map<string, Point>; onToggle: (id: string) => void };
  /** Nodes a filter leaves out: faded, and still reachable by keyboard. */
  dimmed?: Set<string>;
  /** Node colours, from the Colour by control. Without one a node is grey. */
  colours?: Map<string, TagColour>;
  /** Each node's Tags, for its name and hover card, so a colour is never the only sign of one. */
  tagNames?: Map<string, string[]>;
  /** Drawn in the top-left corner, so it stays with the canvas at full screen. */
  legend?: React.ReactNode;
  /** Items to light up as a hovered node lights its neighbours, until hover or focus takes over. */
  highlight?: string[];
  /** A node to bring to the middle. A new object moves there again; `move` also puts keyboard focus on it. */
  focusOn?: { id: string; move: boolean } | null;
  /** The background was clicked rather than dragged. */
  onBackgroundClick?: () => void;
  /** Load its neighbours: offered for the node last hovered or focused, when `can` says there may be more. */
  expand?: { can: (id: string) => boolean; run: (id: string) => void; busy: boolean };
  /** Notes close in meaning, drawn as faint dashes. They are not Links: not in the layout, the keyboard or the names. */
  similar?: GraphEdge[];
}) {
  const router = useRouter();
  const arrowId = useId();
  const byId = useMemo(() => new Map(nodes.map((n) => [n.id, n])), [nodes]);
  const titles = useMemo(() => new Map(nodes.map((n) => [n.id, n.title])), [nodes]);
  const { out, into } = useMemo(() => linkMaps(edges), [edges]);
  const names = useMemo(
    () =>
      new Map(
        nodes.map((n) => [
          n.id,
          tree || n.type === "FOLDER"
            ? treeLabel(n)
            : // A colour is never the only sign of the Folder it stands for.
              `${nodeLabel(n, titles, out.get(n.id) ?? [], into.get(n.id) ?? [], tagNames?.get(n.id))}${colours && !n.stub ? `, ${where(n)}` : ""}`,
        ]),
      ),
    [nodes, titles, out, into, tree, tagNames, colours],
  );
  const reduceMotion = !!useReducedMotion();
  const layout = useLayout(tree ? NO_NODES : nodes, tree ? NO_EDGES : edges, reduceMotion);
  const pos = tree?.pos ?? layout.pos;
  const layoutKey = tree?.pos ?? layout.key;
  const [size, setSize] = useState<{ w: number; h: number }>();
  const [view, setView] = useState<View>();
  const [refit, setRefit] = useState(false);
  // A server action refreshes the page with new data (lib/refresh.ts), which lays the graph out again.
  const [laidOut, setLaidOut] = useState<unknown>(layoutKey);
  if (laidOut !== layoutKey) {
    setLaidOut(layoutKey);
    // After Reset layout, show the fresh layout whole. A local graph has no saved layout, so it always does.
    if ((refit || !onReset) && size) {
      setRefit(false);
      setView(fit(pos, size.w, size.h));
    }
  }
  const [hovered, setHovered] = useState<string | null>(null);
  const [focused, setFocused] = useState<string | null>(null);
  // Stays after the pointer leaves, so the pointer can reach the button that acts on it.
  const [picked, setPicked] = useState<string | null>(null);
  const svgRef = useRef<SVGSVGElement>(null);
  const panelRef = useRef<HTMLDivElement>(null);
  const refitOnResize = useRef(false);
  const [full, setFull] = useState(false);
  useEffect(() => {
    const onChange = () => {
      refitOnResize.current = true;
      setFull(document.fullscreenElement === panelRef.current);
    };
    document.addEventListener("fullscreenchange", onChange);
    return () => document.removeEventListener("fullscreenchange", onChange);
  }, []);
  const nodeRefs = useRef(new Map<string, SVGGElement>());
  const gesture = useRef<Gesture | null>(null);
  const fingers = useRef(new Map<number, Point>());
  const pressTimer = useRef<ReturnType<typeof setTimeout>>(undefined);
  // The hover card has no hover on a touch screen: a long press shows it, until the background is tapped.
  const [pressed, setPressed] = useState<string | null>(null);

  const neighboursOf = (id: string) => [...(out.get(id) ?? []), ...(into.get(id) ?? [])];
  const active = hovered ?? focused ?? pressed;
  const lit = active ? new Set([active, ...neighboursOf(active)]) : highlight ? new Set(highlight) : null;

  // The SVG's user units are its pixels, so text and strokes keep their size whatever the window.
  useEffect(() => {
    const svg = svgRef.current;
    if (!svg) return;
    const observer = new ResizeObserver(([entry]) => {
      const { width: w, height: h } = entry.contentRect;
      setSize({ w, h });
      // The first time the graph has a size, fit it in.
      setView((v) => (v && !refitOnResize.current ? v : fit(pos, w, h)));
      refitOnResize.current = false;
    });
    observer.observe(svg);
    return () => observer.disconnect();
    // eslint-disable-next-line react-hooks/exhaustive-deps -- only the first fit reads pos
  }, []);

  // React's onWheel is passive, and zooming must stop the page from scrolling.
  useEffect(() => {
    const svg = svgRef.current;
    if (!svg) return;
    // Wheel events can outnumber frames, so they are added up and applied once per frame.
    let frame = 0;
    let wheel = 0;
    let at: Point = { x: 0, y: 0 };
    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      const rect = svg.getBoundingClientRect();
      at = { x: e.clientX - rect.left, y: e.clientY - rect.top };
      wheel += e.deltaY;
      frame ||= requestAnimationFrame(() => {
        zoomAt(at, Math.exp(-wheel * 0.0015));
        frame = 0;
        wheel = 0;
      });
    };
    svg.addEventListener("wheel", onWheel, { passive: false });
    return () => {
      svg.removeEventListener("wheel", onWheel);
      cancelAnimationFrame(frame);
    };
  }, []);

  // Pans to a found node once the canvas has a size. The layout may still be settling, so it reads the latest place.
  const latest = useRef({ pos, view });
  useEffect(() => {
    latest.current = { pos, view };
  });
  const sized = size !== undefined;
  useEffect(() => {
    if (!focusOn || !size) return;
    const at = latest.current.pos.get(focusOn.id);
    const from = latest.current.view;
    if (!at || !from) return;
    if (focusOn.move) nodeRefs.current.get(focusOn.id)?.focus({ preventScroll: true });
    const to = centreOn(at, size.w, size.h, from.k);
    if (reduceMotion) {
      setView(to);
      return;
    }
    const start = performance.now();
    let frame = requestAnimationFrame(function tick(now) {
      const t = Math.min((now - start) / PAN_MS, 1);
      const ease = 1 - (1 - t) ** 3;
      setView({ k: from.k + (to.k - from.k) * ease, x: from.x + (to.x - from.x) * ease, y: from.y + (to.y - from.y) * ease });
      if (t < 1) frame = requestAnimationFrame(tick);
    });
    return () => cancelAnimationFrame(frame);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- only a new focusOn, or the first size, moves the view
  }, [focusOn, sized]);

  function zoomAt(at: Point, factor: number) {
    setView((v) => {
      if (!v) return v;
      const k = clampZoom(v.k * factor);
      return { k, x: at.x - ((at.x - v.x) * k) / v.k, y: at.y - ((at.y - v.y) * k) / v.k };
    });
  }

  function pointer(e: React.PointerEvent): Point {
    const rect = svgRef.current!.getBoundingClientRect();
    return { x: e.clientX - rect.left, y: e.clientY - rect.top };
  }

  function onPointerDown(e: React.PointerEvent, id?: string) {
    e.stopPropagation();
    svgRef.current?.setPointerCapture(e.pointerId);
    const at = pointer(e);
    fingers.current.set(e.pointerId, at);
    clearTimeout(pressTimer.current);
    if (fingers.current.size === 2 && view) {
      gesture.current = { kind: "pinch", was: [...fingers.current.values()] as [Point, Point], view };
      return;
    }
    if (fingers.current.size > 2) return;
    if (id) {
      const g: Gesture = { kind: "node", id, from: at, moved: false, held: false };
      gesture.current = g;
      if (e.pointerType === "touch") {
        pressTimer.current = setTimeout(() => {
          g.held = true;
          setPressed(id);
          setPicked(id);
        }, LONG_PRESS_MS);
      }
    } else {
      gesture.current = view ? { kind: "pan", from: at, view } : null;
    }
  }

  function onPointerMove(e: React.PointerEvent) {
    const g = gesture.current;
    if (!g || !view) return;
    const at = pointer(e);
    if (fingers.current.has(e.pointerId)) fingers.current.set(e.pointerId, at);
    if (g.kind === "pinch") {
      setView(pinchView(g.view, g.was, [...fingers.current.values()] as [Point, Point]));
    } else if (g.kind === "pan") {
      setView({ ...g.view, x: g.view.x + at.x - g.from.x, y: g.view.y + at.y - g.from.y });
    } else if (g.moved || Math.hypot(at.x - g.from.x, at.y - g.from.y) >= TAP_SLOP) {
      g.moved = true;
      clearTimeout(pressTimer.current);
      if (!tree) layout.place(g.id, { x: (at.x - view.x) / view.k, y: (at.y - view.y) / view.k });
    }
  }

  function onPointerUp(e: React.PointerEvent) {
    const g = gesture.current;
    fingers.current.delete(e.pointerId);
    clearTimeout(pressTimer.current);
    if (g?.kind === "pinch") {
      // The finger left behind carries on as a pan from the View the pinch reached.
      const [left] = [...fingers.current.values()];
      gesture.current = left && view ? { kind: "pan", from: left, view } : null;
      return;
    }
    gesture.current = null;
    if (g?.kind === "pan") {
      const at = pointer(e);
      if (Math.hypot(at.x - g.from.x, at.y - g.from.y) < 4) {
        setPicked(null);
        setPressed(null);
        onBackgroundClick?.();
      }
    }
    if (g?.kind !== "node" || g.held || e.type === "pointercancel") return;
    if (!g.moved) {
      open(byId.get(g.id)!);
      return;
    }
    if (tree) return;
    // From the pointer itself: the last move may not have rendered yet.
    const at = pointer(e);
    const x = (at.x - view!.x) / view!.k;
    const y = (at.y - view!.y) / view!.k;
    layout.place(g.id, { x, y });
    onDrop?.(g.id, x, y);
  }

  async function reset() {
    setRefit(true);
    if (!(await onReset!())) setRefit(false);
  }

  function open(node: CanvasNode) {
    if (node.type === "FOLDER") tree?.onToggle(node.id);
    else router.push(itemHref(node));
  }

  function onKeyDown(e: React.KeyboardEvent, node: CanvasNode) {
    // A Folder is a button, and a button answers to Space as well.
    if (e.key === "Enter" || (e.key === " " && node.type === "FOLDER")) {
      e.preventDefault();
      open(node);
    } else if (e.key.toLowerCase() === "e" && expand?.can(node.id)) {
      expand.run(node.id);
    } else if (isArrow(e.key)) {
      e.preventDefault();
      const from = pos.get(node.id)!;
      const next = step(from, e.key, neighboursOf(node.id).map((id) => ({ id, at: pos.get(id)! })));
      if (next) nodeRefs.current.get(next)?.focus();
    }
  }

  const radius = (n: CanvasNode) => (n.type === "FOLDER" ? FOLDER_RADIUS : nodeRadius(n.linkCount) * (n.id === centre ? 1.5 : 1));
  // A local graph is small enough to name every node, so its labels never fade.
  const labels = centre ? 1 : view ? labelOpacity(view.k) : 0;
  // A local graph is small enough for every label, and its labels stay put.
  const labelled = !centre && labels > 0 && view && size ? visibleLabels(nodes, pos, view, size.w, size.h) : null;
  const offer = picked && expand?.can(picked) ? byId.get(picked) : undefined;
  const card = active && view ? byId.get(active) : undefined;
  const cardAt = card && view ? pos.get(card.id)! : undefined;

  return (
    <div ref={panelRef} className={`relative ${full ? "bg-background" : className} overflow-hidden rounded-[14px] border border-border bg-[radial-gradient(var(--border)_1px,transparent_1px)] bg-size-[20px_20px]`}>
      <svg
        ref={svgRef}
        role="group"
        aria-label={label}
        className="size-full touch-none select-none [-webkit-touch-callout:none]"
        // A long press is ours: the phone's own menu would cover the card.
        onContextMenu={(e) => (e.nativeEvent as PointerEvent).pointerType === "touch" && e.preventDefault()}
        onPointerDown={(e) => onPointerDown(e)}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerUp}
        onPointerCancel={onPointerUp}
      >
        <defs>
          <marker id={arrowId} viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto">
            <path d="M0 0L10 5L0 10z" className="fill-link" />
          </marker>
        </defs>
        {view && (
          <g transform={`translate(${view.x} ${view.y}) scale(${view.k})`}>
            <GraphLines edges={edges} similar={similar} pos={pos} byId={byId} radius={radius} active={active} lit={lit !== null} dimmed={dimmed} k={view.k} arrowId={arrowId} />
            {nodes.map((n) => {
              const p = pos.get(n.id)!;
              const r = radius(n);
              const filtered = dimmed?.has(n.id) ?? false;
              const dim = lit ? !lit.has(n.id) : filtered;
              const colour = colours?.get(n.id);
              const shape = n.stub ? (colour ? SHAPE.stubColoured : SHAPE.stub) : n.id === active ? SHAPE.active : colour ? SHAPE.coloured : SHAPE.idle;
              const shapeProps = { className: shape, strokeWidth: 1.2 / view.k, strokeDasharray: n.stub ? `${3 / view.k} ${3 / view.k}` : undefined };
              return (
                <g
                  key={n.id}
                  ref={(el) => {
                    if (el) nodeRefs.current.set(n.id, el);
                    else nodeRefs.current.delete(n.id);
                  }}
                  role={n.type === "FOLDER" ? "button" : "link"}
                  aria-expanded={n.type === "FOLDER" && n.children > 0 ? !n.collapsed : undefined}
                  tabIndex={0}
                  aria-label={filtered ? `${names.get(n.id)}, not in the filter` : names.get(n.id)}
                  data-colour={colour}
                  transform={`translate(${p.x} ${p.y})`}
                  className={`${NODE} ${dim ? "opacity-25" : "opacity-100"}`}
                  onPointerDown={(e) => onPointerDown(e, n.id)}
                  onPointerEnter={() => {
                    setHovered(n.id);
                    setPicked(n.id);
                  }}
                  onPointerLeave={() => setHovered(null)}
                  onFocus={() => {
                    setFocused(n.id);
                    setPicked(n.id);
                  }}
                  onBlur={() => setFocused(null)}
                  onKeyDown={(e) => onKeyDown(e, n)}
                >
                  {/* A bigger target than a small dot, for a finger. */}
                  <circle r={12 / view.k} className="hidden fill-transparent pointer-coarse:block" />
                  {focused === n.id && <circle r={r + 5 / view.k} className="fill-none stroke-ring" strokeWidth={2 / view.k} />}
                  <NodeShape type={n.type} r={r} {...shapeProps} />
                  {n.type === "FOLDER" && n.collapsed && (
                    <text textAnchor="middle" dominantBaseline="central" aria-hidden className="pointer-events-none fill-background font-medium" fontSize={r * 0.85}>
                      {n.children}
                    </text>
                  )}
                  {/* The node's name already says it all, so the label is only for the eye. */}
                  {(centre || labelled?.has(n.id) || lit?.has(n.id)) && (
                    <text
                      y={r + 14 / view.k}
                      textAnchor="middle"
                      aria-hidden
                      className={LABEL}
                      style={{ opacity: lit?.has(n.id) ? 1 : labels }}
                      fontSize={12 / view.k}
                    >
                      {n.title}
                    </text>
                  )}
                </g>
              );
            })}
          </g>
        )}
      </svg>

      {card && cardAt && view && (
        <GraphCard
          node={card}
          left={cardAt.x * view.k + view.x + 16}
          top={cardAt.y * view.k + view.y + 16}
          tree={!!tree}
          links={out.get(card.id)?.length ?? 0}
          backlinks={into.get(card.id)?.length ?? 0}
          coloured={!!colours}
          tags={tagNames?.get(card.id)}
        />
      )}

      {legend}

      {offer && expand && (
        <Button
          variant="outline"
          size="sm"
          disabled={expand.busy}
          className="absolute top-3 right-3 max-w-[60%]"
          onClick={() => expand.run(offer.id)}
        >
          <span className="truncate">Load neighbours of {offer.title}</span>
        </Button>
      )}

      <GraphControls
        full={full}
        onZoom={(factor) => size && zoomAt({ x: size.w / 2, y: size.h / 2 }, factor)}
        onFit={() => size && setView(fit(pos, size.w, size.h))}
        onFull={() => (full ? document.exitFullscreen() : panelRef.current?.requestFullscreen())}
        onReset={onReset && reset}
      />
    </div>
  );
}
