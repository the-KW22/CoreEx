import type { ResumeDocument } from "./store";

// Puts the cursor in the field the reference names, once the form is on screen.
export function focusField(ref: string) {
  const field = document.querySelector<HTMLElement>(`[data-field="${CSS.escape(ref)}"]`);
  if (!field) return;
  field.scrollIntoView({ block: "center" });
  (field.querySelector<HTMLElement>("[contenteditable=true]") ?? field).focus();
}

// The cards and entries a reference sits in: they must be open before its field can be reached.
export function cardsFor(doc: ResumeDocument, ref: string): string[] {
  if (ref.startsWith("basics.")) return ["card:contact"];
  if (ref === "summary") return ["card:summary"];
  if (ref.startsWith("section:")) return [`card:${ref}`];
  const entryId = /^entry:([^:]+)/.exec(ref)?.[1];
  const roleId = /^role:([^:]+)/.exec(ref)?.[1];
  const hit = doc.sections.flatMap((s) => s.entries.map((entry) => ({ section: s, entry }))).find(
    ({ entry }) => entry.id === entryId || entry.roles.some((role) => role.id === roleId),
  );
  return hit ? [`card:section:${hit.section.id}`, `entry:${hit.entry.id}`] : [];
}
