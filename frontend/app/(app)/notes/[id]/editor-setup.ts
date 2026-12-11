import { autocompletion, completionStatus } from "@codemirror/autocomplete";
import { defaultKeymap, history, historyKeymap } from "@codemirror/commands";
import { markdown, markdownLanguage } from "@codemirror/lang-markdown";
import { EditorView, keymap, type ViewUpdate } from "@codemirror/view";

import { suggestLinks } from "../actions";
import { toggleInline } from "./format";
import { linkCompletion, linkField } from "./links";
import { livePreview } from "./live-preview";
import { proposalView } from "./proposal-view";
import { slashCompletion } from "./slash";

// CodeMirror's own styles are not in a CSS layer, so they beat ours in globals.css (layered). The editor's look is
// set here instead, in the reading font (docs/DESIGN.md section 4.2), with our tokens.
const noteTheme = EditorView.theme({
  "&": { color: "var(--foreground)", backgroundColor: "transparent" },
  "&.cm-focused": { outline: "none" },
  ".cm-scroller": { fontFamily: "var(--font-atkinson), system-ui, sans-serif", fontSize: "1rem", lineHeight: "1.75" },
  ".cm-content": { padding: "0", caretColor: "var(--link)" },
  ".cm-line": { padding: "0" },
  ".cm-cursor, .cm-dropCursor": { borderLeft: "2px solid var(--link)" },
  "&.cm-focused > .cm-scroller > .cm-selectionLayer .cm-selectionBackground, .cm-selectionBackground, .cm-content ::selection":
    { backgroundColor: "color-mix(in srgb, var(--link) 25%, transparent)" },
  ".cm-tooltip": {
    fontFamily: "var(--font-manrope), system-ui, sans-serif",
    color: "var(--foreground)",
    backgroundColor: "var(--surface-raised)",
    border: "1px solid var(--border)",
    borderRadius: "10px",
    overflow: "hidden",
  },
  ".cm-tooltip.cm-tooltip-autocomplete > ul": { fontFamily: "inherit" },
  ".cm-tooltip-autocomplete ul li": { padding: "0.35rem 0.6rem" },
  ".cm-tooltip-autocomplete ul li[aria-selected]": { color: "var(--foreground)", backgroundColor: "var(--surface)" },
  ".cm-completionDetail": { color: "var(--muted-foreground)", marginLeft: "0.5rem", fontStyle: "normal" },
});

// Everything the Note's editor is built with; what the screen does about a change or a key is passed in.
export const noteExtensions = ({
  toggleFocus,
  escape,
  update,
}: {
  toggleFocus: () => void;
  escape: (menuOpen: boolean) => void;
  update: (update: ViewUpdate) => void;
}) => [
  history(),
  // Ahead of the default keys, which use Ctrl+I to select the parent syntax node.
  keymap.of([
    { key: "Mod-b", run: toggleInline("bold") },
    { key: "Mod-i", run: toggleInline("italic") },
    { key: "Mod-Shift-f", run: () => (toggleFocus(), true) },
    ...defaultKeymap,
    ...historyKeymap,
  ]),
  markdown({ base: markdownLanguage }),
  linkField,
  livePreview,
  proposalView,
  autocompletion({ override: [linkCompletion(suggestLinks), slashCompletion] }),
  EditorView.lineWrapping,
  noteTheme,
  EditorView.contentAttributes.of({ "aria-label": "Note content" }),
  EditorView.domEventHandlers({
    keydown: (event, editor) => {
      if (event.key === "Escape") escape(completionStatus(editor.state) !== null);
      return false;
    },
  }),
  EditorView.updateListener.of(update),
];
