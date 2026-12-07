"use client";

import { BookOpenIcon, BriefcaseBusinessIcon, CalendarCheckIcon, FileUserIcon, IdCardIcon, MailIcon, HandshakeIcon } from "lucide-react";
import Link from "next/link";
import { usePathname } from "next/navigation";

import { SHOW } from "@/lib/career/career-entries";
import { cn } from "@/lib/utils";

import { itemLink } from "../kb-panel";

// The Career entries of docs/DESIGN.md section 3.4.
const ENTRIES = [
  { href: "/career", label: "Today", icon: CalendarCheckIcon, show: SHOW.today },
  { href: "/career/applications", label: "Applications", icon: BriefcaseBusinessIcon, show: true },
  { href: "/career/cv", label: "CV", icon: IdCardIcon, show: true },
  { href: "/career/resumes", label: "Resumes", icon: FileUserIcon, IdCardIcon, MailIcon, show: true },
  { href: "/career/cover-letters", label: "Cover Letters", icon: MailIcon, show: true },
  { href: "/career/knowledge", label: "Knowledge", icon: BookOpenIcon, show: true },
  { href: "/career/offers", label: "Offers", icon: HandshakeIcon, show: SHOW.offers },
];

export function CareerPanel() {
  const pathname = usePathname();
  return (
    <div className="flex h-full w-full flex-col gap-4 overflow-y-auto p-4">
      <h2 className="text-sm font-semibold">Career</h2>
      <nav aria-label="Career">
        <ul className="grid gap-0.5">
          {ENTRIES.filter(({ show }) => show).map(({ href, label, icon: Icon }) => {
            // Today is /career itself, so only an exact match counts for it.
            const current = pathname === href || (href !== "/career" && pathname.startsWith(`${href}/`));
            return (
              <li key={href}>
                <Link
                  href={href}
                  aria-current={current ? "page" : undefined}
                  className={cn(itemLink, current && "bg-surface font-medium text-foreground")}
                >
                  <Icon aria-hidden className="size-4 shrink-0" />
                  {label}
                </Link>
              </li>
            );
          })}
        </ul>
      </nav>
    </div>
  );
}
