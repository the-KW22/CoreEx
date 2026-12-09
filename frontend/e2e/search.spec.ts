import { expect, test } from "@playwright/test";

import { deleteTag, expectNoViolations, expectSaved, newNote, noteWithTag, openPalette, signIn } from "./helpers";

test("the command palette finds a Note by title and searches all text", async ({ page }) => {
  await signIn(page);
  const palette = await openPalette(page);
  const search = palette.getByRole("combobox");

  // A Note with a title nobody else has, made from the palette.
  const title = `Palette probe ${Date.now()}`;
  await palette.getByRole("option", { name: "New Note" }).click();
  await expect(page).toHaveURL(/\/notes\//);
  // The page being left stays on screen for a moment after the address changes: wait for the new, empty Note.
  const field = page.getByRole("textbox", { name: "Title" });
  await expect(field).toHaveCount(1);
  await expect(field).toHaveValue("");
  await field.fill(title);
  await expectSaved(page);

  await openPalette(page);
  await search.fill(title);
  await expect(palette.getByRole("option", { name: title, exact: true })).toBeVisible();
  await page.keyboard.press("ArrowDown");
  await page.keyboard.press("Enter");
  await expect(page).toHaveURL(/\/search\?q=Palette/);
  // While it animates shut it still looks open, and openPalette would take it for an open one.
  await expect(palette).toBeHidden();

  // Tidy up: the probe Note goes to the Trash.
  await openPalette(page);
  await search.fill(title);
  await palette.getByRole("option", { name: title, exact: true }).click();
  await expect(page).toHaveURL(/\/notes\//);
  await page.getByRole("button", { name: "Move to Trash" }).click();
  await page.getByRole("alertdialog").getByRole("button", { name: "Move to Trash" }).click();
  await expect(page).not.toHaveURL(/\/notes\//);
});

test("Import Markdown from the command palette adds the Note and says so", async ({ page }) => {
  await signIn(page);
  const palette = await openPalette(page);
  await palette.getByRole("option", { name: "Import Markdown" }).click();
  const dialog = page.getByRole("dialog", { name: "Import Markdown" });
  const title = `Imported probe ${Date.now()}`;
  // The dialog's file input; the file picker itself is the browser's, so set the file directly.
  await dialog.getByLabel("Choose files").setInputFiles({
    name: `${title}.md`,
    mimeType: "text/markdown",
    buffer: Buffer.from(`# ${title}\n\nMade by the end-to-end test.`),
  });
  // The dialog lists it as added, and a toast says so too.
  await expect(dialog.getByRole("list", { name: "Files" }).getByRole("img", { name: "Added" })).toBeVisible();
  await expectNoViolations(page);
  await page.keyboard.press("Escape");
  const added = page.getByRole("listitem").filter({ hasText: `Added ${title}` });
  await expect(added).toBeVisible();

  // Tidy up through the toast's Open button.
  await added.getByRole("button", { name: "Open" }).click();
  await expect(page).toHaveURL(/\/notes\//);
  await page.getByRole("button", { name: "Move to Trash" }).click();
  await page.getByRole("alertdialog").getByRole("button", { name: "Move to Trash" }).click();
  await expect(page).not.toHaveURL(/\/notes\//);
});

test("the command palette says it is searching while the answer is on its way", async ({ page }) => {
  await signIn(page);
  const palette = await openPalette(page);
  // Hold the title lookup back, as a slow connection would.
  let release = () => {};
  const held = new Promise<void>((heard) =>
    page.route(/\/quick\?q=./, async (route) => {
      heard();
      await new Promise<void>((resolve) => (release = resolve));
      await route.continue();
    }),
  );
  await palette.getByRole("combobox").fill("anything");
  await held;
  await expect(palette.getByText("Searching…", { exact: true }).first()).toBeVisible();
  release();
  await expect(palette.getByText("Searching…", { exact: true })).toHaveCount(0);
});

test("Search highlights the match, filters by type and says when nothing matches", async ({ page }) => {
  await signIn(page);
  const word = `zq${Date.now()}`;
  const title = `Search probe ${word}`;
  await newNote(page, title);
  await page.locator(".cm-content").click();
  // The title is the body's first line, and a click in the middle of the editor lands on it.
  await page.keyboard.press("Control+End");
  await page.keyboard.type(`a line about ${word} here`);
  await expectSaved(page);

  await page.goto("/search");
  await expect(page.getByText("Type something to search")).toBeVisible();
  await page.getByRole("searchbox", { name: "Search for" }).fill(word);
  await page.getByRole("main").getByRole("button", { name: "Search", exact: true }).click();
  await expect(page).toHaveURL(new RegExp(`q=${word}`));
  await expect(page.getByText(`1 result for "${word}"`)).toBeVisible();
  const hit = page.getByRole("listitem").filter({ hasText: title });
  // The word is in the heading line and in the line below it.
  await expect(hit.locator("mark")).toHaveText([word, word]);
  await expect(hit).toContainText("Edited");

  // An Asset-only filter finds nothing, and says so.
  await page.goto(`/search?q=${word}&type=ASSET`);
  await expect(page.getByText(`Nothing matches "${word}"`)).toBeVisible();

  // Tidy up.
  await page.goto(`/search?q=${word}`);
  await hit.getByRole("link").click();
  await page.getByRole("button", { name: "Move to Trash" }).click();
  await page.getByRole("alertdialog").getByRole("button", { name: "Move to Trash" }).click();
  await expect(page).toHaveURL(/\/items$/);
});

test("a long Tag name keeps the Search filters inside the window", async ({ page }) => {
  await signIn(page);
  const stamp = Date.now();
  const tagName = `long-filter-tag-${stamp}-keeps-going`;
  await noteWithTag(page, `Filter probe ${stamp}`, tagName);
  const note = page.url();

  for (const width of [1280, 640]) {
    await page.setViewportSize({ width, height: 800 });
    await page.goto("/search");
    const box = (await page.getByRole("combobox", { name: "Tag" }).boundingBox())!;
    expect(box.x + box.width).toBeLessThanOrEqual(width);
  }

  // Tidy up.
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.goto(note);
  await page.getByRole("button", { name: "Move to Trash" }).click();
  await page.getByRole("alertdialog").getByRole("button", { name: "Move to Trash" }).click();
  await expect(page).toHaveURL(/\/items$/);
  await page.goto("/tags");
  await deleteTag(page, tagName);
});
