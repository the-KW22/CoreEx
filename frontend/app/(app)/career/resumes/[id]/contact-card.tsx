import { PlusIcon, XIcon } from "lucide-react";

import { Button } from "@/components/ui/button";

import { EditorCard } from "./cards";
import type { Action, ResumeDocument } from "./store";

const input = "h-9 w-full rounded-lg border border-border bg-surface px-3";

const CONTACT = [
  { field: "name", label: "Name", autoComplete: "name" },
  { field: "headline", label: "Headline", autoComplete: "organization-title" },
  { field: "email", label: "Email", autoComplete: "email" },
  { field: "phone", label: "Phone", autoComplete: "tel" },
  { field: "location", label: "Location", autoComplete: "address-level2" },
  { field: "website", label: "Website", autoComplete: "url" },
] as const;

export function ContactCard({
  basics,
  dispatch,
  act,
}: {
  basics: ResumeDocument["basics"];
  dispatch: (action: Action) => void;
  // Edits that can be undone from a toast.
  act: (action: Action) => void;
}) {
  return (
    <EditorCard cardKey="card:contact" label="Contact details" title={<h2 className="min-w-0 flex-1 text-lg font-semibold">Contact details</h2>}>
      <div className="grid gap-3 sm:grid-cols-2">
        {CONTACT.map(({ field, label, autoComplete }) => (
          <label key={field} className="grid gap-1 text-sm font-medium">
            {label}
            <input
              data-field={`basics.${field}`}
              value={basics[field]}
              autoComplete={autoComplete}
              maxLength={200}
              onChange={(e) => dispatch({ type: "basic", field, value: e.target.value })}
              className={input}
            />
          </label>
        ))}
      </div>
      <ul className="grid gap-2" aria-label="Custom details">
        {basics.customFields.map((f, i) => (
          <li key={i} className="flex items-end gap-2">
            <label className="grid flex-1 gap-1 text-sm font-medium">
              Label
              <input
                value={f.label}
                maxLength={100}
                onChange={(e) => dispatch({ type: "field", index: i, part: "label", value: e.target.value })}
                className={input}
              />
            </label>
            <label className="grid flex-1 gap-1 text-sm font-medium">
              Value
              <input
                value={f.value}
                maxLength={200}
                onChange={(e) => dispatch({ type: "field", index: i, part: "value", value: e.target.value })}
                className={input}
              />
            </label>
            <Button type="button" variant="outline" size="icon" aria-label={`Remove custom detail ${i + 1}`} onClick={() => act({ type: "removeField", index: i })}>
              <XIcon aria-hidden />
            </Button>
          </li>
        ))}
      </ul>
      <div>
        <Button type="button" variant="outline" size="sm" onClick={() => dispatch({ type: "addField" })}>
          <PlusIcon aria-hidden />
          Add a detail
        </Button>
      </div>
    </EditorCard>
  );
}
