import { typeName, where } from "@/lib/graph/graph";
import type { CanvasNode } from "@/lib/graph/graph-tree";

// The card beside a hovered, focused or long-pressed node. The node's name already says all of it.
export function GraphCard({
  node,
  left,
  top,
  tree,
  links,
  backlinks,
  coloured,
  tags,
}: {
  node: CanvasNode;
  left: number;
  top: number;
  tree: boolean;
  links: number;
  backlinks: number;
  coloured: boolean;
  tags?: string[];
}) {
  return (
    <div
      aria-hidden
      className="pointer-events-none absolute grid w-max max-w-64 gap-0.5 rounded-[10px] border border-border bg-popover p-3 text-sm shadow-lg"
      style={{ left, top }}
    >
      <p className="font-medium">{node.title}</p>
      {node.type === "FOLDER" ? (
        <p className="text-muted-foreground">Folder · {node.children} inside</p>
      ) : tree ? (
        <p className="text-muted-foreground">
          {typeName(node.type)} · {where(node)}
        </p>
      ) : (
        <>
          <p className="text-muted-foreground">
            {typeName(node.type)} · {links} Links ·{" "}
            {backlinks} Backlinks
          </p>
          {(node.stub || coloured) && <p className="text-muted-foreground">{where(node)}</p>}
        </>
      )}
      {tags?.length ? <p className="text-muted-foreground">Tags: {tags.join(", ")}</p> : null}
    </div>
  );
}
