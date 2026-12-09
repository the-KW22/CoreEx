import { readFile } from "node:fs/promises";

import { expect, test } from "@playwright/test";

import { expectNoViolations, openNewResume, signIn } from "./helpers";

test("Resumes lists Resumes, and a Resume is created blank or with sample content, renamed and duplicated", async ({ page }) => {
  await signIn(page);
  const stamp = Date.now();
  const blank = `Blank ${stamp}`;
  const sample = `Sample ${stamp}`;

  await page.goto("/career/resumes");
  await expect(page.getByRole("heading", { name: "Resumes", level: 1 })).toBeVisible();
  await expectNoViolations(page);

  const create = async (name: string, withSample: boolean) => {
    await page.getByRole("button", { name: "New Resume", exact: true }).click();
    const dialog = page.getByRole("dialog", { name: "New Resume" });
    await dialog.getByLabel("Name").fill(name);
    if (withSample) await dialog.getByLabel("Start with sample content").check();
    await dialog.getByRole("button", { name: "Create Resume" }).click();
    await expect(dialog).toHaveCount(0);
  };
  await create(blank, false);
  await create(sample, true);
  const rows = page.getByRole("list", { name: "Resumes" });
  await expect(rows.getByText(blank, { exact: true })).toBeVisible();
  await expect(rows.getByText(sample, { exact: true })).toBeVisible();
  await expectNoViolations(page);

  // Rename.
  await page.getByRole("button", { name: `Rename ${blank}` }).click();
  const rename = page.getByRole("dialog", { name: "Rename Resume" });
  await expectNoViolations(page);
  await rename.getByLabel("Name").fill(`Renamed ${stamp}`);
  await rename.getByRole("button", { name: "Save name" }).click();
  await expect(rows.getByText(`Renamed ${stamp}`, { exact: true })).toBeVisible();
  await expect(rows.getByText(blank, { exact: true })).toHaveCount(0);

  // Duplicate keeps the original and adds "(copy)".
  await page.getByRole("button", { name: `Duplicate ${sample}` }).click();
  await expect(rows.getByText(`${sample} (copy)`, { exact: true })).toBeVisible();
  await expect(rows.getByText(sample, { exact: true })).toBeVisible();

  // The Career panel keeps the entry, and it is the current page.
  await expect(page.getByRole("navigation", { name: "Career" }).getByRole("link", { name: "Resumes", exact: true })).toHaveAttribute(
    "aria-current",
    "page",
  );
});

test("Resume downloads Word, Markdown and a JSON backup", async ({ page, context }) => {
  await signIn(page);
  await openNewResume(page, `Downloads ${Date.now()}`);
  await page.getByLabel("Name", { exact: true }).fill("Download Person");
  await page.getByRole("region", { name: "Private notes" }).locator("textarea").fill("private backup note");
  await expect(page.getByRole("status").filter({ hasText: /^Saved$/ })).toBeVisible();
  const preview = page.getByRole("region", { name: "Page preview" });
  for (const [label, extension] of [["Word", "docx"], ["Markdown", "md"], ["JSON", "json"]] as const) {
    await preview.getByRole("button", { name: "Download", exact: true }).click();
    const [download] = await Promise.all([page.waitForEvent("download"), page.getByRole("menuitem", { name: `Download ${label}` }).click()]);
    expect(download.suggestedFilename()).toMatch(new RegExp(`\\.${extension}$`));
    const bytes = await readFile(await download.path());
    if (extension === "docx") {
      const zip = await (await import("jszip")).default.loadAsync(bytes);
      const xml = await zip.file("word/document.xml")!.async("string");
      expect(xml).toContain("Download Person");
      expect(xml).not.toContain("private backup note");
    }
    else if (extension === "md") expect(bytes.toString()).toContain("Download Person");
    else expect(JSON.parse(bytes.toString()).privateNotes).toBe("private backup note");
  }
  await expectNoViolations(page);
  const other = await context.newPage();
  await other.goto(page.url());
  await other.getByLabel("Name", { exact: true }).fill("Changed elsewhere");
  await expect(other.getByRole("status").filter({ hasText: /^Saved$/ })).toBeVisible();
  await preview.getByRole("button", { name: "Download", exact: true }).click();
  await page.getByRole("menuitem", { name: "Download Markdown" }).click();
  await expect(preview.getByRole("alert")).toContainText("Could not download");
  await other.close();
});

test("the Resume editor saves contact details and the summary as you type, and shows Not saved with Retry when offline", async ({ page }) => {
  await signIn(page);
  const name = `Editor ${Date.now()}`;
  await openNewResume(page, name);
  const status = page.getByRole("status").filter({ hasText: /^(Saved|Saving…|Unsaved changes|Not saved)$/ });
  await expectNoViolations(page);

  await page.getByLabel("Name", { exact: true }).fill("Ada Lovelace");
  await page.getByRole("textbox", { name: "Summary" }).fill("Builds engines.");
  await page.getByRole("button", { name: "Bold" }).click();
  await expect(status).not.toHaveText("Saved");
  await expect(status).toHaveText("Saved");
  await page.reload();
  await expect(page.getByLabel("Name", { exact: true })).toHaveValue("Ada Lovelace");
  await expect(page.getByRole("textbox", { name: "Summary" })).toContainText("Builds engines.");

  // Offline: the save fails, and Retry saves once the connection is back.
  await page.context().setOffline(true);
  await page.getByLabel("Headline").fill("Analyst");
  await expect(status).toHaveText("Not saved");
  await page.context().setOffline(false);
  await page.getByRole("button", { name: "Retry" }).click();
  await expect(status).toHaveText("Saved");
  await page.reload();
  await expect(page.getByLabel("Headline")).toHaveValue("Analyst");
});

test("a save from another tab makes a (mine) copy and loads the stored Resume", async ({ page, context }) => {
  await signIn(page);
  const name = `Conflict ${Date.now()}`;
  await openNewResume(page, name);
  const other = await context.newPage();
  await other.goto(page.url());
  await other.getByLabel("Name", { exact: true }).fill("Bee");
  const otherStatus = other.getByRole("status").filter({ hasText: /^(Saved|Saving…|Unsaved changes|Not saved)$/ });
  await expect(otherStatus).not.toHaveText("Saved");
  await expect(otherStatus).toHaveText("Saved");
  await other.close();

  await page.getByLabel("Headline").fill("Mine");
  await expect(page.getByText("This Resume was changed in another tab.")).toBeVisible();
  await expect(page.getByLabel("Name", { exact: true })).toHaveValue("Bee");
  await expect(page.getByLabel("Headline")).toHaveValue("");
  await expectNoViolations(page);

  await page.goto("/career/library");
  await expect(page.getByRole("list", { name: "Resumes" }).getByText(`${name} (mine)`, { exact: true })).toBeVisible();
});

test("text typed but not saved before the tab closed is offered again on reopening", async ({ page, context }) => {
  await signIn(page);
  await openNewResume(page, `Recover ${Date.now()}`);
  const url = page.url();
  await context.setOffline(true);
  await page.getByLabel("Headline").fill("Unsaved headline");
  await expect(page.getByRole("status").filter({ hasText: "Not saved" })).toBeVisible();
  await page.close();
  await context.setOffline(false);

  const again = await context.newPage();
  await again.goto(url);
  await expect(again.getByText("Unsaved text from your last visit was put back.")).toBeVisible();
  await expect(again.getByLabel("Headline")).toHaveValue("Unsaved headline");
});

test("the Resume preview shows the page at real size, follows typing, zooms, and downloads the same PDF", async ({ page }) => {
  await signIn(page);
  const name = `Preview ${Date.now()}`;
  await page.goto("/career/library");
  await page.getByRole("button", { name: "New Resume", exact: true }).click();
  const dialog = page.getByRole("dialog", { name: "New Resume" });
  await dialog.getByLabel("Name").fill(name);
  await dialog.getByLabel("Start with sample content").check();
  await dialog.getByRole("button", { name: "Create Resume" }).click();
  await page.getByRole("link", { name }).click();

  const preview = page.getByRole("region", { name: "Page preview" });
  const sheet = preview.getByRole("img", { name: "Page 1 of 1" });
  await expect(sheet).toBeVisible({ timeout: 30_000 });
  // The page opens fitted to the width of its column; Reset zoom goes to 100%, where A4 is 595 points wide, about 794 CSS pixels.
  await preview.getByRole("button", { name: "Reset zoom" }).click();
  await expect(preview.getByRole("button", { name: "Reset zoom" })).toHaveText("100%");
  const before = (await sheet.boundingBox())!;
  expect(Math.round(before.width)).toBeGreaterThan(780);
  expect(Math.round(before.width)).toBeLessThan(810);
  await expectNoViolations(page);

  // Typing changes the page without waiting for it: the field answers at once, the page follows.
  const status = preview.getByRole("status");
  await page.getByLabel("Name", { exact: true }).fill("Grace Hopper");
  await expect(page.getByLabel("Name", { exact: true })).toHaveValue("Grace Hopper");
  await expect(status).toHaveText("1 page", { timeout: 30_000 });

  await preview.getByRole("button", { name: "Zoom in" }).click();
  await expect(preview.getByRole("button", { name: "Reset zoom" })).toHaveText("125%");
  await expect(async () => {
    expect((await preview.getByRole("img", { name: "Page 1 of 1" }).boundingBox())!.width).toBeGreaterThan(before.width * 1.2);
  }).toPass();
  await preview.getByRole("button", { name: "Reset zoom" }).click();

  // The download is a PDF named after the Resume, with real text in it.
  await preview.getByRole("button", { name: "Download", exact: true }).click();
  const [download] = await Promise.all([page.waitForEvent("download"), page.getByRole("menuitem", { name: "Download PDF" }).click()]);
  expect(download.suggestedFilename()).toBe(`${name}.pdf`);
  const path = await download.path();
  const { readFile } = await import("node:fs/promises");
  const bytes = await readFile(path);
  expect(bytes.subarray(0, 5).toString()).toBe("%PDF-");
  expect(bytes.byteLength).toBeGreaterThan(5000);
});

test("sections and entries are added, reordered, hidden and printed in one date format, and they survive a reload", async ({ page }) => {
  await signIn(page);
  await openNewResume(page, `Sections ${Date.now()}`);
  const status = page.getByRole("status").filter({ hasText: /^(Saved|Saving…|Unsaved changes|Not saved)$/ });

  // A section of a chosen kind starts with that kind's name.
  await page.getByRole("button", { name: "Add section" }).click();
  const experience = page.getByRole("region", { name: "Experience", exact: true });
  await experience.getByRole("button", { name: "Add an entry" }).click();
  await experience.getByRole("button", { name: "Add an entry" }).click();
  const rows = experience.getByRole("list", { name: "Entries of Experience" }).getByRole("listitem").filter({ has: page.getByLabel("Title", { exact: true }) });
  await rows.nth(0).getByLabel("Title", { exact: true }).fill("Engineer");
  await rows.nth(1).getByLabel("Title", { exact: true }).fill("Designer");
  await rows.nth(0).getByLabel("Start").fill("2021-03");
  await rows.nth(0).getByLabel("Present").check();
  await rows.nth(0).getByRole("button", { name: "Add a role" }).click();
  await rows.nth(0).getByLabel("Role title").fill("Lead");
  await expectNoViolations(page);

  // A second section, of another kind, goes below; the date format is one setting for the whole Resume.
  await page.getByLabel("Kind of section").selectOption("EDUCATION");
  await page.getByRole("button", { name: "Add section" }).click();
  await expect(page.getByRole("region", { name: "Education", exact: true })).toBeVisible();
  await page.getByLabel("Date format").selectOption("MM_YYYY");

  // Reorder an entry with its buttons, hide the other, and move the Education section above Experience.
  await page.getByRole("button", { name: "Move Designer up" }).click();
  await expect(rows.nth(0).getByLabel("Title", { exact: true })).toHaveValue("Designer");
  await page.getByRole("button", { name: "Hide Engineer" }).click();
  await page.getByRole("button", { name: "Move Education up" }).click();
  await expect(status).not.toHaveText("Saved");
  await expect(status).toHaveText("Saved");

  await page.reload();
  const names = page.getByRole("textbox", { name: "Section name" });
  await expect(names.nth(0)).toHaveValue("Education");
  await expect(names.nth(1)).toHaveValue("Experience");
  // Entries come back as one line each after a reload: open them to read their fields.
  const listed = page.getByRole("region", { name: "Experience", exact: true }).getByRole("list", { name: "Entries of Experience" }).getByRole("listitem");
  await listed.nth(0).getByRole("button", { name: /^Designer/ }).click();
  await listed.nth(1).getByRole("button", { name: /^Engineer/ }).click();
  const again = listed.filter({ has: page.getByLabel("Title", { exact: true }) });
  await expect(again.nth(0).getByLabel("Title", { exact: true })).toHaveValue("Designer");
  await expect(again.nth(1).getByLabel("Title", { exact: true })).toHaveValue("Engineer");
  await expect(page.getByRole("button", { name: "Show Engineer" })).toBeVisible();
  await expect(again.nth(1).getByLabel("Present").first()).toBeChecked();
  await expect(page.getByLabel("Date format")).toHaveValue("MM_YYYY");
  await expectNoViolations(page);
});

test("Undo takes back a whole typed sentence in one step, and Redo puts it back; a delete offers Undo", async ({ page }) => {
  await signIn(page);
  await openNewResume(page, `Undo ${Date.now()}`);
  const headline = page.getByLabel("Headline");
  await headline.pressSequentially("Staff engineer");
  await expect(headline).toHaveValue("Staff engineer");

  await page.getByRole("button", { name: "Undo" }).click();
  await expect(headline).toHaveValue("");
  await page.getByRole("button", { name: "Redo" }).click();
  await expect(headline).toHaveValue("Staff engineer");
  // The keys do the same.
  await headline.press("Control+z");
  await expect(headline).toHaveValue("");

  // A deleted section can be brought back from the toast.
  await page.getByRole("button", { name: "Add section" }).click();
  await page.getByRole("button", { name: "Remove Experience" }).click();
  await expect(page.getByRole("region", { name: "Experience", exact: true })).toHaveCount(0);
  await page.getByRole("button", { name: "Undo", exact: true }).last().click();
  await expect(page.getByRole("region", { name: "Experience", exact: true })).toBeVisible();
});

test("a locked Resume cannot be edited until unlocked, and private notes are kept", async ({ page }) => {
  await signIn(page);
  await openNewResume(page, `Lock ${Date.now()}`);
  const status = page.getByRole("status").filter({ hasText: /^(Saved|Saving…|Unsaved changes|Not saved)$/ });

  await page.getByLabel("Only you see these").fill("Sent to Acme on Monday");
  await page.getByLabel("Headline").fill("Analyst");
  await expect(status).not.toHaveText("Saved");
  await expect(status).toHaveText("Saved");

  await page.getByRole("button", { name: "Lock" }).click();
  await expect(page.getByText("This Resume is locked.")).toBeVisible();
  await expect(page.getByLabel("Headline")).toBeDisabled();
  await expectNoViolations(page);
  await page.reload();
  await expect(page.getByLabel("Headline")).toBeDisabled();
  await expect(page.getByLabel("Only you see these")).toHaveValue("Sent to Acme on Monday");

  await page.getByRole("button", { name: "Unlock" }).click();
  await expect(page.getByLabel("Headline")).toBeEnabled();
  await page.getByLabel("Headline").fill("Senior analyst");
  await expect(status).not.toHaveText("Saved");
  await expect(status).toHaveText("Saved");
});
