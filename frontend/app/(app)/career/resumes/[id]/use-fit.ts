import { useState } from "react";

import { fitToPage, intendedPages, LIMITS } from "@/lib/resume/fit";
import { createMeasurer } from "@/lib/resume/measure";

import type { Action, ResumeDocument } from "./store";

export function useFit(doc: ResumeDocument, photoSrc: string | null, dispatch: (action: Action) => void, setNotice: (notice: string) => void) {
  const [fitting, setFitting] = useState(false);
  // Why Fit to page could not fit the Resume. It is shown in the overflow banner beside the page, not up here.
  const [fitNote, setFitNote] = useState("");

  // Squeezes the Resume back onto the pages it means to have, within limits, or says it cannot and changes nothing.
  async function fit() {
    setFitting(true);
    setNotice("");
    setFitNote("");
    const measurer = createMeasurer(photoSrc);
    try {
      const pages = intendedPages(doc);
      const result = await fitToPage(doc, measurer.pagesFor);
      if (!result) {
        setFitNote(
          `This Resume does not fit on ${pages === 1 ? "one page" : `${pages} pages`} even with compact density, ${LIMITS.margin} pt margins and ${LIMITS.fontSize} pt text, so nothing was changed. Add a page, or shorten the text.`,
        );
      } else if (Object.keys(result.patch).length > 0) {
        dispatch({ type: "design", patch: result.patch });
        const { density, margin, fontSize } = result.patch;
        setNotice(
          `Fitted to ${pages === 1 ? "one page" : `${pages} pages`}: ${[density && "compact density", margin !== undefined && `${margin} pt margins`, fontSize !== undefined && `${fontSize} pt text`].filter(Boolean).join(", ")}.`,
        );
      }
    } catch {
      setNotice("Could not fit the page. Try again.");
    } finally {
      measurer.close();
      setFitting(false);
    }
  }

  return { fit, fitting, fitNote };
}
