import { expect, test } from "@playwright/test";

import {
  PIXEL,
  chooseFolder,
  deleteTag,
  expectNoViolations,
  expectSaved,
  newNote,
  noteWithTag,
  signIn,
  trashedNote,
  trashFolder,
} from "./helpers";

test("an Item's row menu moves, tags, trashes and undoes", async ({ page }) => {
  await signIn(page);
  const stamp = Date.now();
  const title = `List probe ${stamp}`;
  const folderName = `Probe folder ${stamp}`;
  const tagName = `probe-${stamp}`;
  await newNote(page, title);

  // A Folder to move into, from the panel (a Note opens it on its Notes tab).
  await page.getByRole("radio", { name: "Folders" }).click();
  await page.getByRole("button", { name: "New Folder" }).click();
  await page.getByLabel("Folder name").fill(folderName);
  await page.getByRole("button", { name: "Create Folder" }).click();

  await page.goto("/items");
  const row = page.getByRole("row").filter({ hasText: title });
  const moveButton = row.getByRole("button", { name: `Move ${title} to a Folder` });
  const trashButton = row.getByRole("button", { name: `Move ${title} to the Trash` });
  await expectNoViolations(page);

  await moveButton.click();
  const move = page.getByRole("dialog", { name: "Move to Folder" });
  await chooseFolder(page, move, "Folder", folderName);
  await move.getByRole("button", { name: "Move" }).click();
  await expect(row.getByRole("cell", { name: folderName })).toBeVisible();
  await expect(moveButton).toBeFocused();

  // The right-click menu has the same actions.
  await row.click({ button: "right" });
  await page.getByRole("menuitem", { name: "Add Tag…" }).click();
  const tag = page.getByRole("dialog", { name: "Add a Tag" });
  await tag.getByLabel("Tag name").fill(tagName);
  await tag.getByRole("button", { name: "Add Tag" }).click();
  await expect(page.getByText(`Tagged "${title}"`)).toBeVisible();

  const [tab] = await Promise.all([
    page.waitForEvent("popup"),
    (async () => {
      await row.click({ button: "right" });
      await page.getByRole("menuitem", { name: "Open in new tab" }).click();
    })(),
  ]);
  await expect(tab).toHaveURL(/\/notes\//);
  await tab.close();

  await trashButton.click();
  await page.getByRole("alertdialog").getByRole("button", { name: "Move to Trash" }).click();
  await expect(row).toHaveCount(0);
  await page.getByRole("button", { name: "Undo" }).click();
  await expect(row).toBeVisible();

  // The Tag page lists it, in the same layout.
  await page.goto("/tags");
  await page.getByRole("main").getByRole("link", { name: tagName }).click();
  await expect(page.getByRole("heading", { name: tagName, level: 1 })).toBeVisible();
  await expect(page.getByRole("row").filter({ hasText: title })).toBeVisible();

  // Tidy up: the Note and the Folder go to the Trash, the Tag is deleted.
  await deleteTag(page, tagName);
  await page.goto("/items");
  await trashButton.click();
  await page.getByRole("alertdialog").getByRole("button", { name: "Move to Trash" }).click();
  await expect(row).toHaveCount(0);
  await page.getByRole("main").getByRole("link", { name: folderName }).click();
  await trashFolder(page, folderName);
  // A top-level Folder goes back to All Items.
  await expect(page).toHaveURL(/\/items$/);
});

test("on a phone Item rows stack and the page does not scroll sideways", async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 812 });
  await signIn(page);
  const title = `Phone probe ${Date.now()}`;
  await newNote(page, title);
  await page.goto("/items");
  const row = page.getByRole("row").filter({ hasText: title });
  await expect(row.getByRole("button", { name: `Move ${title} to the Trash` })).toBeVisible();
  await expect(page.getByRole("columnheader", { name: "Title" })).toBeHidden();
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(375);
  await expectNoViolations(page);

  await row.getByRole("button", { name: `Move ${title} to the Trash` }).click();
  await page.getByRole("alertdialog").getByRole("button", { name: "Move to Trash" }).click();
  await expect(row).toHaveCount(0);
});

test("the Tags page sets a colour, renames, refuses a taken name and deletes after a confirm", async ({ page }) => {
  await signIn(page);
  const stamp = Date.now();
  const title = `Tag colour probe ${stamp}`;
  const one = `colour-one-${stamp}`;
  const two = `colour-two-${stamp}`;
  await noteWithTag(page, title, one);
  await page.getByRole("button", { name: "Tag", exact: true }).click();
  await page.getByPlaceholder("Find or create a Tag").fill(two);
  await page.getByRole("option", { name: `Create “${two}”` }).click();
  await expect(page.getByRole("list", { name: "Tags" }).getByRole("link", { name: two })).toBeVisible();

  await page.goto("/tags");
  const row = (name: string) => page.getByRole("row").filter({ hasText: name });
  await expect(row(one)).toContainText("1");

  // A picked colour shows on the pill here and on the Note, and Automatic goes back.
  await page.getByRole("button", { name: `Colour of ${one}` }).click();
  await page.getByRole("radio", { name: "teal" }).click();
  await expect(row(one).locator("[data-colour=teal]").first()).toBeVisible();
  await page.goto("/tags");
  await page.getByRole("button", { name: `Colour of ${one}` }).click();
  await expect(page.getByRole("radio", { name: "teal" })).toBeChecked();
  await page.getByRole("radio", { name: "Automatic" }).click();
  // Not "no teal on the row": the colour taken from the name can be teal too.
  await page.getByRole("button", { name: `Colour of ${one}` }).click();
  await expect(page.getByRole("radio", { name: "Automatic" })).toBeChecked();
  await page.keyboard.press("Escape");

  // A name another Tag has is refused inside the Dialog; a free one renames.
  await page.getByRole("button", { name: `Rename ${one}` }).click();
  const dialog = page.getByRole("dialog", { name: "Rename Tag" });
  await dialog.getByLabel("Name").fill(two.toUpperCase());
  await dialog.getByRole("button", { name: "Rename" }).click();
  await expect(dialog.getByRole("alert")).toContainText("already have a Tag");
  await dialog.getByLabel("Name").fill(`${one}-renamed`);
  await dialog.getByRole("button", { name: "Rename" }).click();
  await expect(dialog).toHaveCount(0);
  await expect(row(`${one}-renamed`)).toBeVisible();

  // Cancel keeps the Tag; the confirm deletes it from the Tag's own page and lands on the Tags page.
  await page.getByRole("button", { name: `Delete ${two}` }).click();
  await page.getByRole("alertdialog").getByRole("button", { name: "Cancel" }).click();
  await expect(row(two)).toBeVisible();
  await row(two).getByRole("link", { name: two }).click();
  await expect(page.getByRole("heading", { name: two, level: 1 })).toBeVisible();
  await deleteTag(page, two);
  await expect(page).toHaveURL(/\/tags$/);
  await expect(row(two)).toHaveCount(0);

  // Tidy up.
  await page.getByRole("button", { name: `Delete ${one}-renamed` }).click();
  await page.getByRole("alertdialog").getByRole("button", { name: "Delete Tag" }).click();
  await page.goto("/items");
  await page.getByRole("button", { name: `Move ${title} to the Trash` }).click();
  await page.getByRole("alertdialog").getByRole("button", { name: "Move to Trash" }).click();
});

test("the Trash shows days left, restores, and deletes for good after a confirm", async ({ page }) => {
  await signIn(page);
  const title = `Trash probe ${Date.now()}`;
  await trashedNote(page, title);

  await page.goto("/trash");
  const row = page.getByRole("row").filter({ hasText: title });
  await expect(row).toContainText(/\d+ days left/);

  // Restore brings it back to All Items, and the list stays put.
  await row.getByRole("button", { name: `Restore ${title}` }).click();
  await expect(page.getByText(`Restored "${title}"`)).toBeVisible();
  await expect(row).toHaveCount(0);
  await page.goto("/items");
  const item = page.getByRole("row").filter({ hasText: title });
  await expect(item).toBeVisible();

  // Trash it again from the row menu; Cancel keeps it, the confirm deletes it.
  await item.getByRole("button", { name: `Move ${title} to the Trash` }).click();
  await page.getByRole("alertdialog").getByRole("button", { name: "Move to Trash" }).click();
  await page.goto("/trash");
  await row.getByRole("button", { name: `Delete forever: ${title}` }).click();
  await page.getByRole("alertdialog").getByRole("button", { name: "Cancel" }).click();
  await expect(row).toBeVisible();
  await row.getByRole("button", { name: `Delete forever: ${title}` }).click();
  await page.getByRole("alertdialog").getByRole("button", { name: "Delete forever" }).click();
  await expect(page.getByText(`Deleted "${title}" for good`)).toBeVisible();
  await expect(row).toHaveCount(0);
});

test("Empty Trash asks first, then leaves the empty state", async ({ page }) => {
  await signIn(page);
  await trashedNote(page, `Empty probe ${Date.now()}`);
  await page.goto("/trash");

  await page.getByRole("button", { name: "Empty Trash" }).click();
  await page.getByRole("alertdialog").getByRole("button", { name: "Cancel" }).click();
  await expect(page.getByRole("row")).not.toHaveCount(0);

  await page.getByRole("button", { name: "Empty Trash" }).click();
  await page.getByRole("alertdialog").getByRole("button", { name: "Empty Trash" }).click();
  await expect(page.getByText("Trash is empty", { exact: true })).toBeVisible();
  await expect(page.getByRole("button", { name: "Empty Trash" })).toHaveCount(0);
});

test("a Note card previews whole lines of its text, and an empty Note shows its icon", async ({ page }) => {
  await signIn(page);
  const stamp = Date.now();
  const empty = `Card empty ${stamp}`;
  const full = `Card full ${stamp}`;
  await newNote(page, empty);
  await newNote(page, full);
  await page.locator(".cm-content").click();
  await page.keyboard.press("Control+End");
  await page.keyboard.type("words to fill the card ".repeat(7).trim());
  await expectSaved(page);

  await page.goto("/items");
  await page.getByRole("radio", { name: "Grid" }).click();
  const card = (title: string) => page.getByRole("listitem").filter({ hasText: title });
  const preview = card(full).locator("p").first();
  await expect(preview).toContainText("words to fill the card");
  await expect(preview).not.toContainText(full);
  // The text box is a whole number of lines tall, so no line is cut in half at the bottom.
  const lines = await preview.evaluate((el) => {
    const style = getComputedStyle(el);
    const inner = el.clientHeight - Number.parseFloat(style.paddingTop) - Number.parseFloat(style.paddingBottom);
    return inner / Number.parseFloat(style.lineHeight);
  });
  expect(Number.isInteger(lines)).toBe(true);
  // The empty Note has only its title, which the card already shows, so it gets the icon.
  await expect(card(empty).locator("svg.size-8")).toBeVisible();
  await expectNoViolations(page);

  // Tidy up.
  for (const title of [empty, full]) {
    await card(title).getByRole("link", { name: new RegExp(title) }).click();
    await page.getByRole("button", { name: "Move to Trash" }).click();
    await page.getByRole("alertdialog").getByRole("button", { name: "Move to Trash" }).click();
    await expect(page).toHaveURL(/\/items$/);
  }
});

test("a Folder is renamed, given a subfolder, moved, and sent to the Trash from its page", async ({ page }) => {
  await signIn(page);
  const stamp = Date.now();
  const name = `fa${stamp}`;
  const renamed = `fb${stamp}`;
  const child = `fc${stamp}`;
  await page.goto("/items");
  await page.getByRole("button", { name: "New Folder" }).click();
  await page.getByLabel("Folder name").fill(name);
  await page.getByRole("button", { name: "Create Folder" }).click();
  await page.goto("/items");
  await page.getByRole("main").getByRole("link", { name }).click();
  await expect(page.getByRole("heading", { name, level: 1 })).toBeVisible();

  await page.getByRole("button", { name: `Rename ${name}` }).click();
  await page.getByRole("dialog", { name: "Rename Folder" }).getByLabel("Name").fill(renamed);
  await page.getByRole("dialog", { name: "Rename Folder" }).getByRole("button", { name: "Rename" }).click();
  await expect(page.getByRole("heading", { name: renamed, level: 1 })).toBeVisible();

  await page.getByRole("button", { name: `New subfolder in ${renamed}` }).click();
  await page.getByRole("dialog", { name: "New subfolder" }).getByLabel("Name").fill(child);
  await page.getByRole("dialog", { name: "New subfolder" }).getByRole("button", { name: "Create" }).click();
  await expect(page.getByRole("main").getByRole("link", { name: child })).toBeVisible();

  // A Folder cannot go into its own subfolder, so the Move dialog does not offer it.
  await page.getByRole("button", { name: `Move ${renamed}`, exact: true }).click();
  const move = page.getByRole("dialog", { name: "Move Folder" });
  await move.getByRole("combobox", { name: "Move into" }).click();
  await expect(page.getByRole("option", { name: "Top level" })).toBeVisible();
  await expect(page.getByRole("option", { name: child })).toHaveCount(0);
  await page.keyboard.press("Escape");
  await expect(page.getByRole("listbox")).toBeHidden();
  await page.keyboard.press("Escape");
  await expect(move).toBeHidden();

  await trashFolder(page, renamed);
  await expect(page).toHaveURL(/\/items$/);
});

test("Home shows a new Note under Recently edited and Jump back in", async ({ page }) => {
  await signIn(page);
  const title = `Home probe ${Date.now()}`;
  // Opening the Note's page records it as recently opened.
  await newNote(page, title);
  await page.goto("/");

  const edited = page.getByRole("region", { name: "Recently edited" });
  const card = edited.getByRole("link", { name: new RegExp(title) });
  await expect(card).toContainText(/Edited (just now|1 minute ago)/);
  await expect(page.getByRole("region", { name: "Jump back in" }).getByRole("link", { name: new RegExp(title) })).toBeVisible();
  await expect(page.getByRole("meter", { name: "Storage used" })).toBeVisible();
  await expectNoViolations(page);

  // Tidy up.
  await card.click();
  await page.getByRole("button", { name: "Move to Trash" }).click();
  await page.getByRole("alertdialog").getByRole("button", { name: "Move to Trash" }).click();
  await expect(page).toHaveURL(/\/items$/);
});

test("Home truncates a long title inside its Recently edited card, and other lists keep it on screen", async ({ page }) => {
  await signIn(page);
  const word = `overflow${Date.now()}`;
  const title = `Home ${word} ${"a-very-long-unbroken-title-".repeat(6)}end`;
  await newNote(page, title);
  const sizes = [{ width: 1280, height: 800 }, { width: 375, height: 812 }];
  // The truncated title (it carries the full one as a tooltip) ends inside the window.
  const onScreen = async (url: string) => {
    await page.goto(url);
    const name = page.locator("main").getByTitle(title);
    const b = (await name.boundingBox())!;
    expect(b.x + b.width).toBeLessThanOrEqual(page.viewportSize()!.width);
  };

  for (const size of sizes) {
    await page.setViewportSize(size);
    await onScreen(`/search?q=${word}`);
    await onScreen("/items");
    await page.goto("/");
    const card = page.getByRole("region", { name: "Recently edited" }).getByRole("link", { name: new RegExp(title) });
    const name = card.locator("span.truncate").first();
    await expect(name).toHaveAttribute("title", title);
    // The title is cut with an ellipsis, and nothing in the card reaches past its right edge.
    const box = (await card.boundingBox())!;
    for (const part of [name, card.locator("span").last()]) {
      const b = (await part.boundingBox())!;
      expect(b.x + b.width).toBeLessThanOrEqual(box.x + box.width);
    }
    expect(await name.evaluate((el) => el.scrollWidth > el.clientWidth)).toBe(true);
  }

  await page.getByRole("region", { name: "Recently edited" }).getByRole("link", { name: new RegExp(title) }).click();
  await page.getByRole("button", { name: "Move to Trash" }).click();
  await page.getByRole("alertdialog").getByRole("button", { name: "Move to Trash" }).click();
  await expect(page).toHaveURL(/\/items$/);
  for (const size of sizes) {
    await page.setViewportSize(size);
    await onScreen("/trash");
  }
});

test("dropping files anywhere in the Knowledge Base shows the overlay and uploads them", async ({ page }) => {
  await signIn(page);
  await page.goto("/items");
  const name = `Dropped probe ${Date.now()}`;
  const files = await page.evaluateHandle((n) => {
    const data = new DataTransfer();
    data.items.add(new File([`# ${n}`], `${n}.md`, { type: "text/markdown" }));
    return data;
  }, name);
  await page.dispatchEvent("main", "dragenter", { dataTransfer: files });
  await expect(page.getByText("Drop to add to the top level")).toBeVisible();
  await page.dispatchEvent("main", "drop", { dataTransfer: files });
  await expect(page.getByText("Drop to add to the top level")).toBeHidden();
  const dialog = page.getByRole("dialog", { name: "Upload files" });
  await expect(dialog.getByRole("link", { name })).toBeVisible();

  // Tidy up.
  await dialog.getByRole("link", { name }).click();
  await page.getByRole("button", { name: "Move to Trash" }).click();
  await page.getByRole("alertdialog").getByRole("button", { name: "Move to Trash" }).click();
  await expect(page).toHaveURL(/\/items$/);
});

test("an uploaded image opens on the Asset screen, edits in place and downloads", async ({ page }) => {
  await signIn(page);
  await page.goto("/items");
  // The header's button; an empty list shows a second one.
  await page.getByRole("button", { name: "Upload", exact: true }).first().click();
  const dialog = page.getByRole("dialog", { name: "Upload files" });
  const name = `pixel-${Date.now()}.png`;
  await dialog.getByLabel("Choose files").setInputFiles({ name, mimeType: "image/png", buffer: PIXEL });
  await dialog.getByRole("link", { name }).click();
  await expect(page).toHaveURL(/\/assets\//);

  await expect(page.getByRole("img", { name })).toBeVisible();
  await expect(page.getByRole("link", { name: "Download" })).toHaveAttribute("download", "");
  const details = page.getByRole("complementary", { name: "Details" });
  await expect(details.getByText("PNG image")).toBeVisible();

  // Labels sit apart from their fields, and the pencils mark what can be edited.
  const labelBox = await details.getByText("Title", { exact: true }).boundingBox();
  const fieldBox = await details.getByLabel("Title").boundingBox();
  expect(fieldBox!.y - (labelBox!.y + labelBox!.height)).toBeGreaterThanOrEqual(4);
  await expect(details.locator("svg.lucide-pencil")).toHaveCount(2);
  // Dividers separate the details, the organization (Folder, Tags, Backlinks) and the Info block: each section but the
  // last has a line under it.
  const dividers = await details.evaluate((aside) =>
    [...aside.firstElementChild!.children].slice(0, -1).map((el) => getComputedStyle(el).borderBottomWidth),
  );
  expect(dividers).toEqual(["1px", "1px"]);
  // The Folder choice is the site's own listbox, not the browser's.
  await details.getByRole("combobox", { name: "Folder" }).click();
  await expect(page.getByRole("listbox")).toBeVisible();
  await expect(page.getByRole("option", { name: "Top level" })).toBeVisible();
  await page.keyboard.press("Escape");

  for (const colorScheme of ["light", "dark"] as const) {
    await page.emulateMedia({ colorScheme });
    await expectNoViolations(page);
  }

  // The title edits in place; the breadcrumb follows once it is saved. Typing on in the description while that
  // save refreshes the page keeps both the focus and the text.
  const renamed = `Renamed ${name}`;
  await details.getByLabel("Title").fill(renamed);
  await details.getByLabel("Title").press("Tab");
  await page.keyboard.type("A single pixel");
  await expect(page.getByRole("navigation", { name: "Breadcrumb" }).getByText(renamed)).toBeVisible();
  await page.keyboard.type(", for testing.");
  await expect(details.getByLabel("Description")).toBeFocused();
  await expect(details.getByLabel("Description")).toHaveValue("A single pixel, for testing.");

  await page.getByRole("button", { name: "Move to Trash" }).click();

  await page.getByRole("alertdialog").getByRole("button", { name: "Move to Trash" }).click();
  await expect(page).toHaveURL(/\/items$/);
});

test("the Assets page lists Assets only, with no Knowledge Base panel", async ({ page }) => {
  await signIn(page);
  await page.getByRole("navigation", { name: "Main" }).getByRole("link", { name: "Assets" }).click();
  await expect(page.getByRole("heading", { name: "Assets", level: 1 })).toBeVisible();
  await expect(page.getByRole("complementary", { name: "Knowledge Base" })).toHaveCount(0);
  await expect(page.getByRole("button", { name: "New Note" })).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Import" })).toHaveCount(0);

  await page.getByRole("button", { name: "Upload", exact: true }).first().click();
  const dialog = page.getByRole("dialog", { name: "Upload files" });
  const name = `asset-page-${Date.now()}.png`;
  await dialog.getByLabel("Choose files").setInputFiles({ name, mimeType: "image/png", buffer: PIXEL });
  await dialog.getByRole("link", { name }).click();
  await expect(page).toHaveURL(/\/assets\//);
  // An Asset belongs to the Assets module, so its breadcrumb starts there.
  await expect(page.getByRole("navigation", { name: "Breadcrumb" }).getByRole("link", { name: "Assets" })).toBeVisible();
  await page.getByRole("navigation", { name: "Breadcrumb" }).getByRole("link", { name: "Assets" }).click();
  await expect(page.getByRole("link", { name })).toBeVisible();

  await page.getByRole("link", { name }).click();
  await page.getByRole("button", { name: "Move to Trash" }).click();
  await page.getByRole("alertdialog").getByRole("button", { name: "Move to Trash" }).click();
  await expect(page).toHaveURL(/\/items$/);
});

test("the Items open as a grid, the view is chosen and remembered, and a section folds", async ({ page }) => {
  test.slow();
  await signIn(page);
  const title = `gridnote${Date.now()}`;
  await newNote(page, title);

  // With no choice made yet, the Items are a grid of cards.
  await page.context().clearCookies({ name: "view" });
  await page.goto("/items");
  const view = page.getByRole("radiogroup", { name: "View" });
  await expect(view.getByRole("radio", { name: "Grid" })).toBeChecked();
  const cards = page.getByRole("list", { name: "Items, most recently updated first" });
  await expect(cards.getByRole("link", { name: title })).toBeVisible();
  await expect(page.getByRole("table")).toHaveCount(0);
  await expectNoViolations(page);

  // The list is a table, and the choice survives a reload.
  await view.getByRole("radio", { name: "List" }).click();
  await expect(page.getByRole("table")).toBeVisible();
  await page.reload();
  await expect(view.getByRole("radio", { name: "List" })).toBeChecked();
  await expect(page.getByRole("table")).toBeVisible();
  await expectNoViolations(page);

  // The Items section folds away and stays folded after a reload.
  const heading = page.getByRole("button", { name: /^Items \(\d+\)$/ });
  await expect(heading).toHaveAttribute("aria-expanded", "true");
  await heading.click();
  await expect(page.getByRole("table")).toBeHidden();
  await page.reload();
  await expect(heading).toHaveAttribute("aria-expanded", "false");
  await expect(page.getByRole("table")).toBeHidden();
  await heading.click();
  await expect(page.getByRole("table")).toBeVisible();

  // A card has the same menu as a row, and Move to Trash works from it.
  await view.getByRole("radio", { name: "Grid" }).click();
  await page.getByRole("button", { name: `Actions for ${title}` }).click();
  await page.getByRole("menuitem", { name: "Move to Trash" }).click();
  await page.getByRole("alertdialog").getByRole("button", { name: "Move to Trash" }).click();
  await expect(page.getByText(`Moved "${title}" to the Trash`)).toBeVisible();
  await expect(cards.getByRole("link", { name: title })).toHaveCount(0);
});
