import { type RefObject, useEffect, useRef } from "react";

import { type LoadedNote, noteIfNewer } from "../actions";
import { changedNotice, externalChange } from "./external";
import type { Notice, Status } from "./note-status";
import { same, type Text } from "./text";

// How often an open Note asks whether it was changed elsewhere (an Agent, another tab).
const POLL_MS = 10_000;

export function useExternalChanges({
  id,
  show,
  version,
  saved,
  latest,
  saving,
  conflict,
  setNotice,
  setConflictBy,
  setStatus,
}: {
  id: string;
  show: (theirs: LoadedNote) => void;
  version: RefObject<number>;
  saved: RefObject<Text>;
  latest: RefObject<Text>;
  saving: RefObject<boolean>;
  conflict: RefObject<boolean>;
  setNotice: (notice: Notice) => void;
  setConflictBy: (by: string | null) => void;
  setStatus: (status: Status) => void;
}) {
  const polling = useRef(false);

  // Asks every POLL_MS while the tab is visible, and again when it becomes visible, whether the Note was changed
  // elsewhere (an Agent, another tab). With nothing unsaved the new text is loaded; with unsaved text the conflict
  // opens now instead of at the next save.
  useEffect(() => {
    const check = async () => {
      if (document.hidden || saving.current || conflict.current || polling.current) return;
      polling.current = true;
      try {
        const asked = version.current;
        const theirs = await noteIfNewer(id, asked).catch(() => null);
        // Saved, or changed by something else, while the answer was on its way: it is about an older state.
        if (!theirs || version.current !== asked || saving.current || conflict.current) return;
        const change = externalChange(theirs.version, {
          version: version.current,
          unsaved: !same(latest.current, saved.current),
        });
        if (change === "load") {
          show(theirs);
          setNotice({ before: changedNotice(theirs.editedBy) });
        } else if (change === "conflict") {
          conflict.current = true;
          setConflictBy(theirs.editedBy);
          setStatus("conflict");
        }
      } finally {
        polling.current = false;
      }
    };
    const timer = setInterval(() => void check(), POLL_MS);
    const whenVisible = () => void check();
    document.addEventListener("visibilitychange", whenVisible);
    return () => {
      clearInterval(timer);
      document.removeEventListener("visibilitychange", whenVisible);
    };
  }, [id, show, version, saved, latest, saving, conflict, setNotice, setConflictBy, setStatus]);
}
