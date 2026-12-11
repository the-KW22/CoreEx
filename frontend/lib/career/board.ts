import type { components } from "@/lib/api/schema";
import type { TagColour } from "@/lib/tag-colour";

type Application = components["schemas"]["ApplicationResponse"];

const DAY = 86_400_000;

// Whole days since the Application entered its current Stage: the last timeline move into it, else when it was made.
// Timeline dates are noon UTC, so this is day-accurate, not hour-accurate.
export function daysInStage(application: Pick<Application, "stage" | "timeline" | "createdAt">, now: number): number {
  const entered = application.timeline.findLast((e) => e.type === "STAGE" && e.stage === application.stage)?.at ?? application.createdAt;
  return Math.max(0, Math.floor((now - Date.parse(entered)) / DAY));
}

export const inStageText = (days: number) => (days === 0 ? "Today" : days === 1 ? "1 day here" : `${days} days here`);

// A badge only when something is coming (an interview) or due now; everything else is quiet.
export function badgeFor(next: Application["nextStep"]): { tone: "warn" | "accent"; label: string } | null {
  if (next.kind === "INTERVIEW_UPCOMING") return { tone: "accent", label: next.label };
  if (next.due && next.kind !== "CLOSED") return { tone: "warn", label: next.label };
  return null;
}

// The role, unless the User renamed the Application, then their title.
export const cardTitle = (a: Pick<Application, "title" | "role" | "company">) =>
  a.title === `${a.role} at ${a.company}` ? a.role : a.title;

export type Card = {
  id: string;
  stage: Application["stage"];
  title: string;
  // Names the card in toasts, menus and the close Dialog, where two cards may share a role.
  label: string;
  company: string;
  location: string;
  tags: { id: string; name: string; colour?: TagColour | null }[];
  inStage: string | null;
  badge: ReturnType<typeof badgeFor>;
  closeReason: Application["closeReason"];
  next: string;
  due: boolean;
};

export function toCard(a: Application, tags: Card["tags"], now: number): Card {
  return {
    id: a.id,
    stage: a.stage,
    title: cardTitle(a),
    label: `${cardTitle(a)}, ${a.company}`,
    company: a.company,
    location: a.location,
    tags,
    inStage: Number.isNaN(now) ? null : inStageText(daysInStage(a, now)),
    badge: badgeFor(a.nextStep),
    closeReason: a.closeReason,
    next: a.nextStep.label,
    due: a.nextStep.due,
  };
}

// The Board's search and Tag filter: company, role or title contain the words; the card has the Tag.
export function matches(card: Pick<Card, "title" | "company" | "tags">, search: string, tagId: string): boolean {
  const q = search.trim().toLowerCase();
  const text = `${card.title} ${card.company}`.toLowerCase();
  return (!q || text.includes(q)) && (!tagId || card.tags.some((t) => t.id === tagId));
}
