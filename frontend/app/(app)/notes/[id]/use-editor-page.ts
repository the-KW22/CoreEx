import { EditorView } from "@codemirror/view";
import { type RefObject, useEffect, useRef } from "react";

export function useScrollToHeading(view: RefObject<EditorView | null>, heading: string | undefined) {
  // Opened from a Chat source: puts the heading the model used at the top. Only the first time, so typing is never moved.
  const scrolledTo = useRef<string | null>(null);
  useEffect(() => {
    const editor = view.current;
    if (!heading || !editor || scrolledTo.current === heading) return;
    scrolledTo.current = heading;
    const plain = (text: string) => text.replace(/[*_`~]/g, "").trim().toLowerCase();
    for (let n = 1; n <= editor.state.doc.lines; n++) {
      const line = editor.state.doc.line(n);
      const match = /^#{1,6}\s+(.*?)\s*#*\s*$/.exec(line.text);
      if (match && plain(match[1]) === plain(heading)) {
        editor.dispatch({ selection: { anchor: line.from }, effects: EditorView.scrollIntoView(line.from, { y: "start", yMargin: 16 }) });
        return;
      }
    }
  }, [view, heading]);
}

export function useInertOutside(focus: boolean, layer: RefObject<HTMLDivElement | null>) {
  // In Focus mode everything outside the writing layer is inert: not clickable, not tabbable, not read out.
  useEffect(() => {
    const top = layer.current;
    if (!focus || !top) return;
    const marked: Element[] = [];
    for (let node: Element = top; node.parentElement; node = node.parentElement) {
      for (const sibling of node.parentElement.children) {
        if (sibling === node || sibling.hasAttribute("inert")) continue;
        sibling.setAttribute("inert", "");
        marked.push(sibling);
      }
    }
    return () => marked.forEach((el) => el.removeAttribute("inert"));
  }, [focus, layer]);
}
