import { MaximizeIcon, MinimizeIcon, MinusIcon, PlusIcon, RotateCcwIcon, ScanIcon } from "lucide-react";
import { useSyncExternalStore } from "react";

import { Button } from "@/components/ui/button";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";

// Zoom, fit, full screen and Reset layout, in the canvas's bottom corner.
export function GraphControls({
  full,
  onZoom,
  onFit,
  onFull,
  onReset,
}: {
  full: boolean;
  onZoom: (factor: number) => void;
  onFit: () => void;
  onFull: () => void;
  onReset?: () => void;
}) {
  // shortcut: no fallback where an element cannot go full screen (iPhone Safari), add a fixed overlay if that matters.
  const canFull = useSyncExternalStore(
    () => () => {},
    () => document.fullscreenEnabled,
    () => false,
  );
  return (
    <div className="absolute right-3 bottom-3 flex gap-1">
      <Tip text="Zoom in">
        <Button variant="outline" size="icon" aria-label="Zoom in" onClick={() => onZoom(1.25)}>
          <PlusIcon aria-hidden />
        </Button>
      </Tip>
      <Tip text="Zoom out">
        <Button variant="outline" size="icon" aria-label="Zoom out" onClick={() => onZoom(0.8)}>
          <MinusIcon aria-hidden />
        </Button>
      </Tip>
      <Tip text="Fit the graph">
        <Button variant="outline" size="icon" aria-label="Fit the graph" onClick={onFit}>
          <ScanIcon aria-hidden />
        </Button>
      </Tip>
      {canFull && (
        <Tip text={full ? "Exit full screen" : "Full screen"}>
          <Button
            variant="outline"
            size="icon"
            aria-label={full ? "Exit full screen" : "Full screen"}
            onClick={onFull}
          >
            {full ? <MinimizeIcon aria-hidden /> : <MaximizeIcon aria-hidden />}
          </Button>
        </Tip>
      )}
      {onReset && (
        <Button variant="outline" onClick={onReset}>
          <RotateCcwIcon aria-hidden />
          Reset layout
        </Button>
      )}
    </div>
  );
}

function Tip({ text, children }: { text: string; children: React.ReactElement }) {
  return (
    <Tooltip>
      <TooltipTrigger asChild>{children}</TooltipTrigger>
      <TooltipContent>{text}</TooltipContent>
    </Tooltip>
  );
}
