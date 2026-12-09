"use client";

import type { EditorView } from "@codemirror/view";
import { FileTextIcon, ImageIcon } from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";

import { linkPreview } from "../actions";
import { type LinkTarget, linkField } from "./links";
import { linkAt } from "./text";

const PREVIEW_DELAY_MS = 300;

type Preview = { id: string; target: LinkTarget; left: number; top: number; by: "mouse" | "caret" };

// The card that previews a Link, under the mouse or the caret.
export function useLinkPreview() {
  const [preview, setPreview] = useState<Preview | null>(null);
  const [previewText, setPreviewText] = useState<Record<string, string | null>>({});
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  useEffect(() => () => clearTimeout(timer.current), []);

  // Shows the preview for the Link at `pos`, placed under its start; nothing when it is not a resolved Link.
  const showPreview = useCallback((editor: EditorView, pos: number, by: Preview["by"]) => {
    // Only the caret's line: copying a big Note on every caret move would make typing stutter.
    const line = editor.state.doc.lineAt(pos);
    const onLine = linkAt(line.text, pos - line.from);
    const link = onLine && { ...onLine, from: onLine.from + line.from };
    const target = link ? editor.state.field(linkField)[link.id] : null;
    const at = link && target ? editor.coordsAtPos(link.from) : null;
    if (!link || !target || !at) {
      setPreview((p) => (p?.by === by ? null : p));
      return;
    }
    setPreview({ id: link.id, target, by, left: Math.min(at.left, window.innerWidth - 336), top: at.bottom + 6 });
  }, []);

  // The preview's first lines, loaded once per Link target.
  const previewId = preview?.id;
  const previewType = preview?.target.type;
  useEffect(() => {
    if (!previewId || !previewType || previewId in previewText) return;
    let current = true;
    void linkPreview(previewId, previewType).then((text) => {
      if (current) setPreviewText((all) => ({ ...all, [previewId]: text }));
    });
    return () => {
      current = false;
    };
  }, [previewId, previewType, previewText]);

  // The preview is placed for where the page is now; scrolling moves the Link away, so the preview goes.
  useEffect(() => {
    if (!preview) return;
    const hide = () => setPreview(null);
    window.addEventListener("scroll", hide, { capture: true, once: true });
    return () => window.removeEventListener("scroll", hide, { capture: true });
  }, [preview]);

  // The mouse is over something in the editor: after a moment, preview the Link there.
  const hover = (editor: EditorView | null, over: HTMLElement) => {
    const link = over.closest(".cm-wikilink, .cm-wikilink-raw");
    clearTimeout(timer.current);
    if (!editor || !link) return;
    const pos = editor.posAtDOM(link);
    timer.current = setTimeout(() => showPreview(editor, pos, "mouse"), PREVIEW_DELAY_MS);
  };
  const leave = () => {
    clearTimeout(timer.current);
    timer.current = setTimeout(() => setPreview((p) => (p?.by === "mouse" ? null : p)), 150);
  };

  return { preview, previewText, setPreview, showPreview, timer, hover, leave };
}

export function LinkPreview({ preview, previewText, setPreview, timer }: ReturnType<typeof useLinkPreview>) {
  const PreviewIcon = preview?.target.type === "ASSET" ? ImageIcon : FileTextIcon;
  return (
    <>
      {/* Always mounted: screen readers only announce changes to a live region that already exists. */}
      <p aria-live="polite" className="sr-only">
        {preview &&
          `Link to ${preview.target.type === "NOTE" ? "Note" : "Asset"} ${preview.target.title || "Untitled"}, in ${
            preview.target.folderPath ?? "the top level"
          }. ${previewText[preview.id] ?? ""}`}
      </p>
      {preview && (
        <div
          aria-hidden
          data-link-preview
          className="fixed z-50 grid w-80 gap-1.5 rounded-[10px] border border-border bg-popover p-3 text-sm shadow-lg"
          style={{ left: Math.max(8, preview.left), top: preview.top }}
          onMouseEnter={() => clearTimeout(timer.current)}
          onMouseLeave={() => setPreview((p) => (p?.by === "mouse" ? null : p))}
        >
          <span className="flex items-center gap-2 font-semibold">
            <PreviewIcon aria-hidden className="size-4 shrink-0 text-muted-foreground" />
            <span className="truncate">{preview.target.title || "Untitled"}</span>
          </span>
          <span className="text-xs text-muted-foreground">
            {preview.target.type === "NOTE" ? "Note" : "Asset"} · {preview.target.folderPath ?? "Top level"}
          </span>
          <span className="line-clamp-3 text-muted-foreground">
            {!(preview.id in previewText)
              ? "Loading…"
              : previewText[preview.id] === null
                ? ""
                : previewText[preview.id] || "Nothing written yet."}
          </span>
        </div>
      )}
    </>
  );
}
