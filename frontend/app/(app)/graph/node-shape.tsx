import type { CanvasNode } from "@/lib/graph/graph-tree";

// The shape only Folders have.
const hexagon = (r: number) =>
  [0, 1, 2, 3, 4, 5].map((i) => `${r * Math.cos((i * Math.PI) / 3)},${r * Math.sin((i * Math.PI) / 3)}`).join(" ");
// A circle for a Note, a diamond for an Application, a hexagon for a Folder and a square for everything else.
export function NodeShape({ type, r, ...shapeProps }: { type: CanvasNode["type"]; r: number } & React.SVGAttributes<SVGElement>) {
  return type === "FOLDER" ? (
    <polygon points={hexagon(r)} {...shapeProps} />
  ) : type === "NOTE" ? (
    <circle r={r} {...shapeProps} />
  ) : type === "APPLICATION" ? (
    <polygon points={`0,${-r} ${r},0 0,${r} ${-r},0`} {...shapeProps} />
  ) : (
    <rect x={-r} y={-r} width={2 * r} height={2 * r} rx={r / 3} {...shapeProps} />
  );
}
