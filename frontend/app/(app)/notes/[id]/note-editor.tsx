"use client";

import { startCompletion } from "@codemirror/autocomplete";
import { EditorState, type StateCommand, Transaction } from "@codemirror/state";
import { EditorView } from "@codemirror/view";
import { MinimizeIcon } from "lucide-react";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useRef, useState } from "react";

import { Button } from "@/components/ui/button";
import { MAX_SELECTION, recordAction, setOpenItem, setSelection } from "@/lib/chat/chat-context";
import type { Proposal } from "@/lib/chat/proposals";

import { AskChatIcon } from "../../chat/ask-chat";
import { ItemFrame } from "@/components/items/item-frame";
import {
  deleteNote,
  type LoadedNote,
  keepCopyAndLoad,
  resolveLinks,
  restoreVersion,
  saveNote,
} from "../actions";
import { smallestEdit } from "./edit";
import { activeFormats } from "./format";
import { copyOf } from "./conflict";
import { restoreBlocker } from "./history";
import { clearUnsaved, recoveryAction, storeUnsaved, takeNewestUnsaved } from "./recovery";
import { NoteHistory } from "./note-history";
import { linkField, linkIds, setLinks } from "./links";
import { ProposalBar } from "./proposal-bar";
import { noteExtensions } from "./editor-setup";
import { LinkPreview, useLinkPreview } from "./link-preview";
import { ConflictAlert, type Notice, NoteInfo, NoticeLine, SaveError, SaveStatus, type Status } from "./note-status";
import { same, type Text, titleFromBody, withHeading, wordCount } from "./text";
import { useInertOutside, useScrollToHeading } from "./use-editor-page";
import { useExternalChanges } from "./use-external-changes";
import { useShownProposal } from "./use-shown-proposal";
import { EditorToolbar } from "./toolbar";

const DEBOUNCE_MS = 1000;
const LINK_LOOKUP_MS = 500;
const TITLE_MAX = 200;
const STORE_MS = 500;

// The Note screen (docs/DESIGN.md section 6.3): the writing column inside the shared Item frame. `tags` and
// `details` come rendered from the server; this adds the save status, Info and the Link preview.
export function NoteEditor({
  id,
  initial,
  crumbs,
  tags,
  details,
  detailsCookie,
  heading,
  proposals = [],
}: {
  /** Chat Proposals still waiting for this Note: one is drawn on the text when it was made for the text as it is now. */
  proposals?: Proposal[];
  id: string;
  initial: { title: string; body: string; version: number; createdAt: string; updatedAt: string; editedBy: string | null };
  crumbs: { href: string; label: string }[];
  tags: React.ReactNode;
  details: React.ReactNode;
  /** The remembered Details choice, or null to follow the screen width. */
  detailsCookie: "open" | "closed" | null;
  /** A heading to scroll to on opening (a Chat source opens its Note at the piece the model used). */
  heading?: string;
}) {
  const [title, setTitle] = useState(initial.title);
  const [status, setStatus] = useState<Status>("saved");
  // Chat is told the title as it is now, not as it was when the page opened.
  useEffect(() => setOpenItem({ kind: "NOTE", id, title: title || "Untitled" }), [id, title]);
  const [message, setMessage] = useState("");
  // "Load theirs" in progress, why it failed, and the copy of the User's text it made.
  const [copyBusy, setCopyBusy] = useState(false);
  const [copyError, setCopyError] = useState("");
  // The line above the title that says what just happened: a copy kept, text put back, or a change loaded.
  const [notice, setNotice] = useState<Notice | null>(null);
  // Who changed the Note, when the open conflict was found by the check for changes and not by a save.
  const [conflictBy, setConflictBy] = useState<string | null>(null);
  // This tab's id for the copy of the unsaved text kept in the browser.
  // Not crypto.randomUUID: that is missing on a plain-http address, and this only has to differ between tabs.
  const [session] = useState(() => Math.random().toString(36).slice(2));
  const [savedAt, setSavedAt] = useState(initial.updatedAt);
  // The Access token behind the latest change, or null when it was this User; their own save always clears it.
  const [editedBy, setEditedBy] = useState(initial.editedBy);
  const [words, setWords] = useState(() => wordCount(initial.body));
  const link = useLinkPreview();
  const { setPreview, showPreview } = link;
  // What the caret is inside (bold, a list...), as a space-separated list, for the toolbar's pressed buttons.
  const [active, setActive] = useState("");
  // Focus mode: the writing column fills the window and the rest of the page is out of reach.
  const [focus, setFocus] = useState(false);
  // The Proposal drawn on the text now. Any change to the text ends it.
  const [shown, setShown] = useState<Proposal | null>(null);

  const host = useRef<HTMLDivElement>(null);
  const layer = useRef<HTMLDivElement>(null);
  const view = useRef<EditorView | null>(null);
  const version = useRef(initial.version);
  const saved = useRef<Text>({ title: initial.title, body: initial.body });
  const latest = useRef<Text>({ title: initial.title, body: initial.body });
  const saving = useRef(false);
  const conflict = useRef(false);
  const external = useRef(false);
  const router = useRouter();
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const linkTimer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const storeTimer = useRef<ReturnType<typeof setTimeout>>(undefined);
  // Writes the text that is not saved yet to the browser now, when there is any.
  const rememberNow = useCallback(() => {
    clearTimeout(storeTimer.current);
    storeTimer.current = undefined;
    if (same(latest.current, saved.current)) return;
    storeUnsaved(id, session, { ...latest.current, version: version.current, storedAt: Date.now() });
  }, [id, session]);
  // The text is saved, or was handed over to a copy: nothing is waiting in the browser any more.
  const forget = useCallback(() => {
    clearTimeout(storeTimer.current);
    storeTimer.current = undefined;
    clearUnsaved(id, session);
  }, [id, session]);
  // The text the editor opened with. A later re-render of the page (after adding a Tag, say) brings a newer body
  // in `initial`, which must not rebuild the editor and drop the cursor and what was typed since.
  const initialBody = useRef(initial.body);

  // One save at a time. Text typed while a save is in flight is picked up by the next loop turn.
  // shortcut: back-to-back saves while someone types without pause, add a minimum gap if API load matters.
  const flush = useCallback(
    async (overwrite = false) => {
      if (saving.current || (conflict.current && !overwrite)) return;
      saving.current = true;
      // Overwriting settles the conflict even when the text turns out to match what was last saved.
      if (overwrite) {
        conflict.current = false;
        setConflictBy(null);
      }
      try {
        for (;;) {
          const snapshot = { ...latest.current };
          // Counted here, at most once a second, rather than on every key press.
          setWords(wordCount(snapshot.body));
          if (same(snapshot, saved.current)) {
            setStatus("saved");
            forget();
            return;
          }
          setStatus("saving");
          const result = await saveNote(id, snapshot.title, snapshot.body, version.current, overwrite);
          overwrite = false;
          if (result.status === "saved") {
            // Saving does not refresh the page, so the Connections are reloaded when the Links changed.
            if (linkIds(saved.current.body).sort().join() !== linkIds(result.body).sort().join()) router.refresh();
            conflict.current = false;
            recordAction({ action: "EDITED", kind: "NOTE", id, title: snapshot.title || "Untitled" });
            version.current = result.version;
            saved.current = snapshot;
            setSavedAt(result.updatedAt);
            setEditedBy(null);
            // The server may have turned a hand-typed [[Exact Title]] into a Link. Show that, unless more was typed.
            const editor = view.current;
            if (editor && result.body !== snapshot.body && latest.current.body === snapshot.body) {
              external.current = true;
              editor.dispatch({ changes: smallestEdit(snapshot.body, result.body) });
              external.current = false;
              latest.current.body = result.body;
              saved.current = { title: snapshot.title, body: result.body };
            }
          } else if (result.status === "conflict") {
            conflict.current = true;
            setStatus("conflict");
            return;
          } else {
            setMessage(result.message);
            setStatus("error");
            return;
          }
        }
      } catch {
        // The action itself failed (API asleep or down, network drop): say so, and let "Try again" retry.
        setMessage("Cannot reach the CoreEx API. Your changes are not saved yet.");
        setStatus("error");
      } finally {
        saving.current = false;
      }
    },
    [id, router, forget],
  );

  const changed = useCallback(() => {
    // Kept in the browser until saved, even during a conflict, when nothing is sent.
    // At most one write per STORE_MS: the whole text is written, which a big Note must not do on every key press.
    storeTimer.current ??= setTimeout(rememberNow, STORE_MS);
    if (conflict.current) return;
    setStatus("unsaved");
    clearTimeout(timer.current);
    timer.current = setTimeout(() => void flush(), DEBOUNCE_MS);
  }, [flush, rememberNow]);

  // Looks up the Links in the text that are not known yet, and tells the editor what they point at.
  const lookUpLinks = useCallback(async () => {
    const editor = view.current;
    if (!editor) return;
    const known = editor.state.field(linkField);
    const missing = linkIds(editor.state.doc.toString()).filter((linkId) => !(linkId in known));
    for (let i = 0; i < missing.length; i += 100) {
      const batch = missing.slice(i, i + 100);
      const found = await resolveLinks(batch);
      // A failed lookup says nothing: leave those Links alone rather than call them unresolved.
      if (!found || view.current !== editor) return;
      const byId = new Map(found.map((target) => [target.id, target]));
      editor.dispatch({
        effects: setLinks.of(Object.fromEntries(batch.map((linkId) => [linkId, byId.get(linkId) ?? null]))),
      });
    }
  }, []);

  useEffect(() => {
    const editor = new EditorView({
      parent: host.current!,
      state: EditorState.create({
        doc: initialBody.current,
        extensions: noteExtensions({
          toggleFocus: () => setFocus((on) => !on),
          escape: (menuOpen) => {
            setPreview(null);
            // Escape closes an open menu first; with none open it leaves Focus mode.
            if (!menuOpen) setFocus(false);
          },
          update: (update) => {
            if (update.docChanged) {
              // The preview drops itself in the editor (proposal-view.ts); the bar goes with it.
              setShown(null);
              clearTimeout(linkTimer.current);
              linkTimer.current = setTimeout(() => void lookUpLinks(), LINK_LOOKUP_MS);
            }
            // The caret inside a Link previews it, so the keyboard and touch screens get it too.
            if (update.selectionSet || update.focusChanged || update.docChanged) {
              const { main } = update.state.selection;
              if (update.view.hasFocus && main.empty) showPreview(update.view, main.head, "caret");
              else setPreview((p) => (p?.by === "caret" ? null : p));
            }
            if (update.selectionSet || update.docChanged) setActive([...activeFormats(update.state)].sort().join(" "));
            // What the User has selected goes to Chat with their next message (docs/DESIGN.md section 6.14).
            if (update.selectionSet || update.docChanged) {
              const { from, to } = update.state.selection.main;
              setSelection(from === to ? "" : update.state.sliceDoc(from, Math.min(to, from + MAX_SELECTION)));
            }
            if (!update.docChanged || external.current) return;
            latest.current.body = update.state.doc.toString();
            // The first line as "# Heading" is the Note's title: typing in it changes the title too. Only when that
            // line was touched, so an older Note whose title differs keeps it until its heading is edited.
            if (update.changes.touchesRange(0, update.startState.doc.line(1).to)) {
              const heading = titleFromBody(latest.current.body)?.slice(0, TITLE_MAX);
              if (heading !== undefined && heading !== latest.current.title) {
                latest.current.title = heading;
                setTitle(heading);
              }
            }
            changed();
          },
        }),
      }),
    });
    view.current = editor;
    void lookUpLinks();
    return () => {
      clearTimeout(linkTimer.current);
      editor.destroy();
      view.current = null;
    };
  }, [changed, lookUpLinks, setPreview, showPreview]);

  useScrollToHeading(view, heading);

  // Opening the Note: text typed before and never saved (a closed tab, a crash, an unreachable API) comes back.
  // On the stored version it is saved again; on an older one the Note starts in conflict, so the User chooses.
  useEffect(() => {
    const entry = takeNewestUnsaved(id, Date.now());
    const editor = view.current;
    if (!entry || !editor) return;
    const action = recoveryAction(entry, { ...saved.current, version: version.current });
    if (action === "none") return;
    latest.current = { title: entry.title, body: entry.body };
    setTitle(entry.title);
    external.current = true;
    editor.dispatch({ changes: { from: 0, to: editor.state.doc.length, insert: entry.body } });
    external.current = false;
    setWords(wordCount(entry.body));
    setNotice({ before: "Restored changes that were not saved yet." });
    // The entry was taken out of the browser, so it goes back under this tab at once.
    rememberNow();
    if (action === "conflict") {
      conflict.current = true;
      setStatus("conflict");
    } else {
      changed();
    }
  }, [id, changed, rememberNow]);

  // Closing or leaving the tab writes what the last half second would have missed.
  useEffect(() => {
    window.addEventListener("pagehide", rememberNow);
    return () => window.removeEventListener("pagehide", rememberNow);
  }, [rememberNow]);

  // Leaving the page sends what is still waiting to be saved.
  useEffect(() => {
    return () => {
      clearTimeout(timer.current);
      void flush();
    };
  }, [flush]);

  useEffect(() => {
    if (status === "saved") return;
    const warn = (event: BeforeUnloadEvent) => event.preventDefault();
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [status]);

  useInertOutside(focus, layer);

  // "Load theirs": the text typed here is first kept as a "(mine)" Note beside this one. If that fails, nothing is
  // loaded and the conflict stays, so nothing typed is lost.
  async function loadTheirs() {
    setCopyBusy(true);
    setCopyError("");
    const mine = { ...latest.current };
    const result = await keepCopyAndLoad(id, copyOf(mine)).catch(() => null);
    setCopyBusy(false);
    if (result?.status !== "loaded") {
      setCopyError(result?.message ?? "Cannot reach the CoreEx API, so nothing was changed.");
      return;
    }
    setNotice({
      before: "Your text is kept in ",
      link: { href: `/notes/${result.copy.id}`, label: result.copy.title },
      after: result.tagsCopied ? "." : ". Its Tags could not be copied.",
    });
    // More was typed while the copy was made. Loading now would overwrite it, so the conflict stays open.
    if (!same(latest.current, mine)) {
      setCopyError("You kept typing, so the other version was not loaded. Choose again to keep the rest.");
      return;
    }
    show(result.note);
  }

  // Puts a stored Note in the editor in place of what it holds, and treats it as saved.
  const show = useCallback(
    (theirs: LoadedNote) => {
    // What was typed is no longer waiting: it was kept in a copy, or replaced on purpose.
    forget();
    version.current = theirs.version;
    saved.current = { title: theirs.title, body: theirs.body };
    latest.current = { title: theirs.title, body: theirs.body };
    conflict.current = false;
    setConflictBy(null);
    setTitle(theirs.title);
    setSavedAt(theirs.updatedAt);
    setEditedBy(theirs.editedBy);
    external.current = true;
    const editor = view.current!;
    // Only what differs, so the caret and scroll stay put, and not in Undo: undoing a change from elsewhere would
    // save the old text over it.
    editor.dispatch({
      changes: smallestEdit(editor.state.doc.toString(), theirs.body),
      annotations: Transaction.addToHistory.of(false),
    });
    external.current = false;
    setWords(wordCount(theirs.body));
    setStatus("saved");
    },
    [forget],
  );

  const proposal = useShownProposal({ id, proposals, shown, setShown, view, version, saved, latest, show, setNotice });

  useExternalChanges({ id, show, version, saved, latest, saving, conflict, setNotice, setConflictBy, setStatus });

  // Brings an earlier text back. What is typed goes to the server first, so the copy the restore keeps includes it.
  // Returns why nothing was restored, or null.
  async function restore(versionId: string) {
    clearTimeout(timer.current);
    await flush();
    const blocker = restoreBlocker({
      conflict: conflict.current,
      saving: saving.current,
      unsaved: !same(latest.current, saved.current),
    });
    if (blocker) return blocker;
    const result = await restoreVersion(id, versionId, version.current);
    if (result.status === "restored") {
      show(result.note);
      router.refresh();
      return null;
    }
    if (result.status === "conflict") {
      conflict.current = true;
      setStatus("conflict");
      return "This Note was changed somewhere else, so nothing was restored.";
    }
    return result.message;
  }

  // A toolbar button: runs its command on the editor, keeps the editor focused, and opens the Link suggestions for [[ ]].
  const run = useCallback((command: StateCommand, id?: string) => {
    const editor = view.current;
    if (!editor) return;
    command({ state: editor.state, dispatch: (tr) => editor.dispatch(tr) });
    editor.focus();
    if (id === "wikilink") startCompletion(editor);
  }, []);

  const detailsBody = (
    <>
      {details}
      <NoteHistory noteId={id} onRestore={restore} />
      <NoteInfo createdAt={initial.createdAt} updatedAt={savedAt} editedBy={editedBy} words={words} />
    </>
  );
  const saveStatus = <SaveStatus status={status} savedAt={savedAt} />;
  // Turning Focus mode on or off keeps the editor (and its caret) where it is, then puts the keyboard back in it.
  const setFocusMode = (on: boolean) => {
    setFocus(on);
    requestAnimationFrame(() => view.current?.focus());
  };

  return (
    <ItemFrame
      crumbs={crumbs}
      current={title || "Untitled"}
      status={saveStatus}
      extra={<AskChatIcon label="Ask Chat about this Note" text={`About my Note "${title || "Untitled"}": `} />}
      trash={{ id, action: deleteNote }}
      detailsCookie={detailsCookie}
      details={detailsBody}
    >
      {/* Always here, so the editor is not rebuilt when Focus mode starts: only its look changes. */}
      <div ref={layer} className={focus ? "fixed inset-0 z-50 overflow-y-auto bg-background" : "contents"}>
        {focus && (
          <div className="sticky top-0 z-10 flex items-center justify-between gap-4 bg-background/90 px-4 py-2 backdrop-blur">
            {saveStatus}
            <Button type="button" size="sm" variant="outline" onClick={() => setFocusMode(false)}>
              <MinimizeIcon aria-hidden />
              Exit Focus mode
            </Button>
          </div>
        )}
        <div className="mx-auto grid w-full max-w-[700px] content-start gap-5 px-4 py-8 md:px-0">
          {status === "conflict" && (
            <ConflictAlert by={conflictBy} error={copyError} busy={copyBusy} onKeepMine={() => void flush(true)} onLoadTheirs={() => void loadTheirs()} />
          )}
          <NoticeLine notice={notice} onDismiss={() => setNotice(null)} />
          {shown && <ProposalBar label={shown.label} chatId={shown.chatId} busy={proposal.answering} error={proposal.error} onAnswer={(d) => void proposal.answer(d)} />}
          {status === "error" && <SaveError message={message} onRetry={() => void flush()} />}

          <label>
            <span className="sr-only">Title</span>
            <input
              value={title}
              maxLength={TITLE_MAX}
              placeholder="Untitled"
              onChange={(event) => {
                const value = event.target.value;
                setTitle(value);
                latest.current.title = value;
                // The title is the first line too: rewrite that line (or put a heading in front), as an outside edit
                // so the editor does not echo it back into the title.
                const editor = view.current;
                const next = withHeading(latest.current.body, value);
                if (editor && next !== latest.current.body) {
                  external.current = true;
                  editor.dispatch({ changes: smallestEdit(latest.current.body, next) });
                  external.current = false;
                  latest.current.body = next;
                }
                changed();
              }}
              className="w-full bg-transparent p-0 text-3xl font-semibold tracking-tight placeholder:text-muted-foreground focus-visible:outline-none md:text-4xl"
            />
          </label>
          <div className={focus ? "hidden" : "contents"}>{tags}</div>
          <div className={focus ? "hidden" : "contents"}>
            <EditorToolbar run={run} active={active} onFocusMode={() => setFocusMode(true)} />
          </div>
          {/* Mouse previews are heard here: CodeMirror leaves events inside a Link widget to the widget. */}
          <div
            ref={host}
            className="note-editor"
            onMouseOver={(event) => link.hover(view.current, event.target as HTMLElement)}
            onMouseLeave={link.leave}
          />
        </div>

      <LinkPreview {...link} />
      </div>
    </ItemFrame>
  );
}
