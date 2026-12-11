import { describe, expect, it } from "vitest";

import { badgeFor, cardTitle, daysInStage, inStageText, matches } from "./board";

const day = (n: number) => `2026-12-${String(n).padStart(2, "0")}T12:00:00Z`;
const now = Date.parse(day(10));
const next = (kind: string, due: boolean, label = "x") => ({ kind, due, label, dueAt: null }) as never;

describe("daysInStage", () => {
  it("counts from the last move into the current Stage", () => {
    const timeline = [
      { type: "STAGE", stage: "APPLIED", at: day(1) },
      { type: "NOTE", stage: null, at: day(8) },
      { type: "STAGE", stage: "SCREENING", at: day(4) },
    ] as never;
    expect(daysInStage({ stage: "SCREENING", timeline, createdAt: day(1) }, now)).toBe(6);
  });

  it("falls back to when it was made, and never goes below zero", () => {
    expect(daysInStage({ stage: "SAVED", timeline: [], createdAt: day(9) }, now)).toBe(1);
    expect(daysInStage({ stage: "SAVED", timeline: [], createdAt: day(12) }, now)).toBe(0);
  });

  it("words it", () => {
    expect([0, 1, 5].map(inStageText)).toEqual(["Today", "1 day here", "5 days here"]);
  });
});

describe("badgeFor", () => {
  it("shows a coming interview, a due step, and nothing else", () => {
    expect(badgeFor(next("INTERVIEW_UPCOMING", false, "Interview Mar 5, 17:30"))).toEqual({ tone: "accent", label: "Interview Mar 5, 17:30" });
    expect(badgeFor(next("NO_REPLY", true, "Follow up"))).toEqual({ tone: "warn", label: "Follow up" });
    expect(badgeFor(next("WAITING", false))).toBeNull();
    expect(badgeFor(next("CLOSED", true))).toBeNull();
  });
});

describe("cardTitle and matches", () => {
  it("shows the role unless the title was renamed", () => {
    expect(cardTitle({ title: "Dev at Acme", role: "Dev", company: "Acme" })).toBe("Dev");
    expect(cardTitle({ title: "My dream job", role: "Dev", company: "Acme" })).toBe("My dream job");
  });

  it("filters by words and Tag together", () => {
    const card = { title: "Backend dev", company: "Acme Cloud", tags: [{ id: "t1", name: "Java" }] };
    expect(matches(card, "acme", "")).toBe(true);
    expect(matches(card, "kite", "")).toBe(false);
    expect(matches(card, "", "t1")).toBe(true);
    expect(matches(card, "acme", "t2")).toBe(false);
  });
});
