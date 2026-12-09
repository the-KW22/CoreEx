import type { EditorView } from "@codemirror/view";
import { type RefObject, useEffect, useRef, useState } from "react";

import type { Proposal } from "@/lib/chat/proposals";

import { answerProposals } from "../../chat/actions";
import { type LoadedNote, noteIfNewer } from "../actions";
import { smallestEdit } from "./edit";
import type { Notice } from "./note-status";
import { proposalMarks, sameText } from "./proposal-marks";
import { flashRange, showProposal } from "./proposal-view";
import { same, type Text } from "./text";

// How long a just-accepted change stays marked.
const FLASH_MS = 2000;

// Draws a waiting Proposal on the Note's text and sends the User's answer to it.
export function useShownProposal({
  id,
  proposals,
  shown,
  setShown,
  view,
  version,
  saved,
  latest,
  show,
  setNotice,
}: {
  id: string;
  proposals: Proposal[];
  shown: Proposal | null;
  setShown: (proposal: Proposal | null) => void;
  view: RefObject<EditorView | null>;
  version: RefObject<number>;
  saved: RefObject<Text>;
  latest: RefObject<Text>;
  show: (theirs: LoadedNote) => void;
  setNotice: (notice: Notice) => void;
}) {
  const [answering, setAnswering] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // Proposals answered here: the page's list is from before, so they must not be drawn again.
  const answered = useRef(new Set<string>());

  // Draws a waiting Proposal on the text when it was made for exactly this text and nothing here is unsaved. Not while
  // one is shown or being answered. The first fit wins; a Proposal for older text stays in the Chat, where it is stale.
  useEffect(() => {
    const editor = view.current;
    if (!editor || shown || answering || !same(latest.current, saved.current)) return;
    const fit = proposals.find((p) => !answered.current.has(p.id) && p.after != null && sameText(p.before ?? "", editor.state.doc.toString()));
    if (!fit) return;
    editor.dispatch({ effects: showProposal.of(proposalMarks(fit.before ?? "", fit.after!)) });
    setError(null);
    setShown(fit);
  }, [proposals, shown, answering, setShown, view, saved, latest]);

  // The User's answer on the page: the same call as the card in the Chat. Accepting loads the stored Note at once (not
  // in Undo) and marks what changed for a moment.
  async function answerShown(decision: "APPROVE" | "REJECT") {
    const proposal = shown;
    const editor = view.current;
    if (!proposal || !editor) return;
    setAnswering(true);
    setError(null);
    const result = await answerProposals(proposal.chatId, [proposal.id], decision, {}).catch(() => null);
    setAnswering(false);
    if (!result || "error" in result) {
      setError(result?.error ?? "Cannot reach the CoreEx API. Nothing was changed.");
      return;
    }
    answered.current.add(proposal.id);
    editor.dispatch({ effects: showProposal.of(null) });
    setShown(null);
    // The bar (and the button just used) is gone: keep the keyboard in the Note.
    editor.focus();
    if (decision === "REJECT") {
      setNotice({ before: "Proposal rejected. Nothing was changed." });
      return;
    }
    const theirs = await noteIfNewer(id, version.current).catch(() => null);
    if (!theirs) return;
    const edit = smallestEdit(editor.state.doc.toString(), theirs.body);
    show(theirs);
    setNotice({ before: "Proposal accepted. The Note now has the proposed text." });
    editor.dispatch({ effects: flashRange.of({ from: edit.from, to: edit.from + edit.insert.length }) });
    setTimeout(() => view.current?.dispatch({ effects: flashRange.of(null) }), FLASH_MS);
  }

  return { answering, error, answer: answerShown };
}
