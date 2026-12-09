import { expect, test, type Page } from "@playwright/test";

import {
  chooseFolder,
  deleteTag,
  expectNoViolations,
  expectSaved,
  newNote,
  noteWithTag,
  signIn,
  trashFolder,
  trashRows,
} from "./helpers";

test("an Agent's edit is named in the Details panel until you edit the Note yourself", async ({ page }) => {
  await signIn(page);
  const name = `agent-${Date.now()}`;
  await page.goto("/settings/tokens");
  await page.getByRole("button", { name: "New Access token" }).click();
  await page.getByRole("dialog", { name: "New Access token" }).getByLabel("Name").fill(name);
  await page.getByRole("button", { name: "Create token" }).click();
  const secret = await page.getByRole("dialog", { name: "Copy your Access token" }).getByLabel("Access token").inputValue();
  await page.getByRole("button", { name: "Done" }).click();

  // The Agent writes a Note over MCP, the way Claude Code would.
  const title = `Agent note ${Date.now()}`;
  const api = process.env.API_URL ?? "http://localhost:8080";
  const response = await page.request.post(`${api}/mcp`, {
    headers: { Authorization: `Bearer ${secret}`, Accept: "application/json, text/event-stream" },
    data: {
      jsonrpc: "2.0",
      id: 1,
      method: "tools/call",
      params: { name: "create_note", arguments: { title, markdown: `# ${title}\nWritten by an Agent` } },
    },
  });
  expect(response.ok()).toBeTruthy();
  const created = JSON.parse((await response.json()).result.content[0].text) as { id: string };

  await page.goto(`/notes/${created.id}`);
  const details = page.getByRole("complementary", { name: "Details" });
  await expect(details.getByText("Edited by")).toBeVisible();
  await expect(details.getByText(name)).toBeVisible();

  // Typing in the editor is the User's own change: the next save clears the name.
  await page.getByRole("textbox").last().click();
  await page.keyboard.press("Control+End");
  await page.keyboard.type(" and then me");
  await expectSaved(page);
  await expect(details.getByText("Edited by")).toHaveCount(0);

  // Tidy up.
  await page.getByRole("button", { name: "Move to Trash" }).click();
  await page.getByRole("alertdialog").getByRole("button", { name: "Move to Trash" }).click();
  await expect(page).toHaveURL(/\/items$/);
  await page.goto("/settings/tokens");
  await page.getByRole("row").filter({ hasText: name }).getByRole("button", { name: `Revoke ${name}` }).click();
  await page.getByRole("alertdialog").getByRole("button", { name: "Revoke" }).click();
  await expect(page.getByRole("row").filter({ hasText: name })).toHaveCount(0);
});

test("History keeps the text a save replaced, previews it, and restores it", async ({ page }) => {
  await signIn(page);
  const title = `History ${Date.now()}`;
  await newNote(page, title);
  await page.getByRole("textbox", { name: "Note content" }).click();
  await page.keyboard.press("Control+End");
  await page.keyboard.press("Enter");
  await page.keyboard.type("First draft");
  await expectSaved(page);
  await page.keyboard.type(" and a second thought");
  await expectSaved(page);

  const details = page.getByRole("complementary", { name: "Details" });
  await details.getByRole("button", { name: "History" }).click();
  // The first save replaced the heading alone; the saves close behind it keep nothing more.
  const previews = details.getByRole("button", { name: /^Preview the text from/ });
  await expect(previews).toHaveCount(1);
  await previews.click();
  await expect(details.locator("pre[aria-label^='Text from']")).toHaveText(`# ${title}`);
  await expectNoViolations(page);

  // Restoring brings the heading-only text back, and keeps the text it replaced as a newer version.
  await details.getByRole("button", { name: /^Restore the text from/ }).click();
  await expect(page.getByRole("textbox", { name: "Note content" })).not.toContainText("First draft");
  await expect(previews).toHaveCount(2);
  await previews.first().click();
  await expect(details.locator("pre[aria-label^='Text from']").first()).toContainText("First draft and a second thought");

  // Tidy up.
  await page.getByRole("button", { name: "Move to Trash" }).click();
  await page.getByRole("alertdialog").getByRole("button", { name: "Move to Trash" }).click();
  await expect(page).toHaveURL(/\/items$/);
});

test("Load theirs keeps your text as a (mine) Note in the same Folder with the same Tags", async ({ page }) => {
  test.slow();
  await signIn(page);
  const stamp = Date.now();
  const title = `Conflict ${stamp}`;
  const tagName = `kept-${stamp}`;
  const folderName = `Conflict folder ${stamp}`;
  await page.goto("/items");
  await page.getByRole("button", { name: "New Folder" }).click();
  await page.getByLabel("Folder name").fill(folderName);
  await page.getByRole("button", { name: "Create Folder" }).click();
  await noteWithTag(page, title, tagName);
  await chooseFolder(page, page.getByRole("complementary", { name: "Details" }), "Folder", folderName);
  await expect(page.getByRole("navigation", { name: "Breadcrumb" }).getByRole("link", { name: folderName })).toBeVisible();
  const original = page.url();

  // The Note is changed in another tab, so the next save from this one is a conflict.
  const other = await page.context().newPage();
  await other.goto(original);
  await other.getByRole("textbox", { name: "Note content" }).click();
  await other.keyboard.press("Control+End");
  await other.keyboard.type(" from elsewhere");
  await expectSaved(other);
  await other.close();

  const editor = page.getByRole("textbox", { name: "Note content" });
  await editor.click();
  await page.keyboard.press("Control+End");
  await page.keyboard.type(" my unsaved words");
  await expect(page.getByRole("alert").filter({ hasText: "changed somewhere else" })).toBeVisible();

  await page.getByRole("button", { name: "Load theirs" }).click();
  await expect(editor).toContainText("from elsewhere");
  await expect(editor).not.toContainText("my unsaved words");
  // The Details panel may list the copy too, so look in the message above the title.
  const kept = page.locator("p", { hasText: "Your text is kept in" }).getByRole("link", { name: `${title} (mine)` });
  await expect(kept).toBeVisible();

  // The copy holds the typed text, in the same Folder, with the same Tag.
  await kept.click();
  await expect(page.getByRole("textbox", { name: "Title" })).toHaveValue(`${title} (mine)`);
  await expect(page.getByRole("textbox", { name: "Note content" })).toContainText("my unsaved words");
  await expect(page.getByRole("navigation", { name: "Breadcrumb" }).getByRole("link", { name: folderName })).toBeVisible();
  await expect(page.getByRole("list", { name: "Tags" }).getByRole("link", { name: tagName })).toBeVisible();

  // Tidy up.
  await page.getByRole("button", { name: "Move to Trash" }).click();
  await page.getByRole("alertdialog").getByRole("button", { name: "Move to Trash" }).click();
  await expect(page).toHaveURL(/\/items$/);
  await page.goto(original);
  await page.getByRole("button", { name: "Move to Trash" }).click();
  await page.getByRole("alertdialog").getByRole("button", { name: "Move to Trash" }).click();
  await expect(page).toHaveURL(/\/items$/);
});

// Every save fails, as when the API is asleep: the Note page's server actions are the POSTs that carry Next-Action.
async function blockSaves(page: Page) {
  await page.route("**/notes/**", (route) =>
    route.request().headers()["next-action"] ? route.abort() : route.continue(),
  );
}

test("text typed while the API cannot be reached comes back after a reload, and is saved", async ({ page }) => {
  test.slow();
  await signIn(page);
  await newNote(page, `Recover ${Date.now()}`);
  const editor = page.getByRole("textbox", { name: "Note content" });
  page.on("dialog", (dialog) => void dialog.accept());

  await blockSaves(page);
  await editor.click();
  await page.keyboard.press("Control+End");
  await page.keyboard.press("Enter");
  await page.keyboard.type("typed while offline");
  await expect(page.getByRole("alert").filter({ hasText: "Cannot reach the CoreEx API" })).toBeVisible();

  // The page is left with the text unsaved; the API answers again.
  await page.unroute("**/notes/**");
  await page.reload();
  await expect(editor).toContainText("typed while offline");
  await expect(page.locator("span", { hasText: "Restored changes that were not saved yet." })).toBeVisible();
  await expect(page.getByRole("status").filter({ hasText: /^Saved at/ })).toBeVisible();

  // Saved for good: a reload brings it back from the server, with nothing to restore.
  await page.reload();
  await expect(editor).toContainText("typed while offline");
  await expect(page.locator("span", { hasText: "Restored changes that were not saved yet." })).toHaveCount(0);

  // Tidy up.
  await page.getByRole("button", { name: "Move to Trash" }).click();
  await page.getByRole("alertdialog").getByRole("button", { name: "Move to Trash" }).click();
  await expect(page).toHaveURL(/\/items$/);
});

// Only the saves fail: the check for changes (a server action with two arguments) still gets through.
async function blockOnlySaves(page: Page) {
  await page.route("**/notes/**", (route) => {
    const request = route.request();
    if (!request.headers()["next-action"]) return route.continue();
    let args: unknown = null;
    try {
      args = JSON.parse(request.postData() ?? "");
    } catch {
      // Not a plain list of arguments: let it through.
    }
    return Array.isArray(args) && args.length === 5 ? route.abort() : route.continue();
  });
}

test("a Note changed in another tab shows the change without a reload", async ({ page }) => {
  test.slow();
  await signIn(page);
  await newNote(page, `Live ${Date.now()}`);
  const noteUrl = page.url();
  const editor = page.getByRole("textbox", { name: "Note content" });

  const other = await page.context().newPage();
  await other.goto(noteUrl);
  await other.getByRole("textbox", { name: "Note content" }).click();
  await other.keyboard.press("Control+End");
  await other.keyboard.type(" written in another tab");
  await expectSaved(other);
  await other.close();

  // Nothing unsaved here, so the new text is loaded and says why, within one check (10 seconds).
  await expect(page.locator("span", { hasText: "Changed in another tab or device just now." })).toBeVisible({
    timeout: 25_000,
  });
  await expect(editor).toContainText("written in another tab");
  await expect(page.getByRole("status").filter({ hasText: /^Saved at/ })).toBeVisible();

  // Tidy up.
  await page.getByRole("button", { name: "Move to Trash" }).click();
  await page.getByRole("alertdialog").getByRole("button", { name: "Move to Trash" }).click();
  await expect(page).toHaveURL(/\/items$/);
});

test("unsaved text meeting a change made elsewhere opens the conflict by itself", async ({ page }) => {
  test.slow();
  await signIn(page);
  await newNote(page, `Live conflict ${Date.now()}`);
  const noteUrl = page.url();
  const editor = page.getByRole("textbox", { name: "Note content" });
  page.on("dialog", (dialog) => void dialog.accept());
  const other = await page.context().newPage();
  await other.goto(noteUrl);
  await expect(other.getByRole("textbox", { name: "Note content" })).toBeVisible();

  await blockOnlySaves(page);
  await editor.click();
  await page.keyboard.press("Control+End");
  await page.keyboard.type(" my unsaved words");
  await expect(page.getByRole("alert").filter({ hasText: "Cannot reach the CoreEx API" })).toBeVisible();

  await other.getByRole("textbox", { name: "Note content" }).click();
  await other.keyboard.press("Control+End");
  await other.keyboard.type(" and the other tab");
  await expectSaved(other);
  await other.close();

  // No save is attempted, yet the conflict shows: the check found the newer version.
  await expect(page.getByRole("alert").filter({ hasText: "changed somewhere else" })).toBeVisible({ timeout: 25_000 });
  await expect(editor).toContainText("my unsaved words");

  // Keep mine settles it once saves go through again; then tidy up.
  await page.unroute("**/notes/**");
  await page.getByRole("button", { name: "Keep mine" }).click();
  await expect(page.getByRole("status").filter({ hasText: /^Saved at/ })).toBeVisible();
  await page.getByRole("button", { name: "Move to Trash" }).click();
  await page.getByRole("alertdialog").getByRole("button", { name: "Move to Trash" }).click();
  await expect(page).toHaveURL(/\/items$/);
});

test("logging out removes the unsaved text kept in the browser", async ({ page }) => {
  test.slow();
  await signIn(page);
  await newNote(page, `Recover logout ${Date.now()}`);
  const noteUrl = page.url();
  const kept = () => page.evaluate(() => Object.keys(localStorage).filter((k) => k.startsWith("coreex:unsaved:")).length);
  page.on("dialog", (dialog) => void dialog.accept());

  await blockSaves(page);
  await page.getByRole("textbox", { name: "Note content" }).click();
  await page.keyboard.press("Control+End");
  await page.keyboard.type(" never saved");
  await expect(page.getByRole("alert").filter({ hasText: "Cannot reach the CoreEx API" })).toBeVisible();
  expect(await kept()).toBe(1);

  // Log out is a server action too, so the API must answer again for it. No save is retried by itself.
  await page.unroute("**/notes/**");
  await page.getByRole("button", { name: /^Account/ }).click();
  await page.getByRole("menuitem", { name: "Log out" }).click();
  // Logging out lands on the public marketing page.
  await expect(page).toHaveURL(/\/$/);
  await expect(page.getByRole("heading", { level: 1, name: "Everything you know, connected." })).toBeVisible();
  expect(await kept()).toBe(0);

  // Tidy up.
  await signIn(page);
  await page.goto(noteUrl);
  await page.getByRole("button", { name: "Move to Trash" }).click();
  await page.getByRole("alertdialog").getByRole("button", { name: "Move to Trash" }).click();
  await expect(page).toHaveURL(/\/items$/);
});

test("unsaved text for a Note that changed meanwhile comes back in conflict", async ({ page }) => {
  test.slow();
  await signIn(page);
  await newNote(page, `Recover conflict ${Date.now()}`);
  const original = page.url();
  const editor = page.getByRole("textbox", { name: "Note content" });
  page.on("dialog", (dialog) => void dialog.accept());
  // Another tab opens the Note first: a tab opened later would take this tab's unsaved text.
  const other = await page.context().newPage();
  await other.goto(original);
  await expect(other.getByRole("textbox", { name: "Note content" })).toBeVisible();

  await blockSaves(page);
  await editor.click();
  await page.keyboard.press("Control+End");
  await page.keyboard.press("Enter");
  await page.keyboard.type("my unsaved words");
  await expect(page.getByRole("alert").filter({ hasText: "Cannot reach the CoreEx API" })).toBeVisible();

  // Meanwhile the Note is changed in that tab.
  await other.getByRole("textbox", { name: "Note content" }).click();
  await other.keyboard.press("Control+End");
  await other.keyboard.type(" and elsewhere");
  await expectSaved(other);
  await other.close();

  await page.unroute("**/notes/**");
  await page.reload();
  await expect(page.getByRole("alert").filter({ hasText: "changed somewhere else" })).toBeVisible();
  await expect(editor).toContainText("my unsaved words");

  // Keep mine settles it, and the text is saved.
  await page.getByRole("button", { name: "Keep mine" }).click();
  await expect(page.getByRole("status").filter({ hasText: /^Saved at/ })).toBeVisible();

  // Tidy up.
  await page.getByRole("button", { name: "Move to Trash" }).click();
  await page.getByRole("alertdialog").getByRole("button", { name: "Move to Trash" }).click();
  await expect(page).toHaveURL(/\/items$/);
});

test("the Note screen tags, moves, and remembers hidden Details", async ({ page }) => {
  // Many steps, and the first visit to each page compiles it on the dev server.
  test.slow();
  await signIn(page);
  const stamp = Date.now();
  const tagName = `note-probe-${stamp}`;
  const folderName = `Note folder ${stamp}`;
  await page.goto("/items");
  await page.getByRole("button", { name: "New Folder" }).click();
  await page.getByLabel("Folder name").fill(folderName);
  await page.getByRole("button", { name: "Create Folder" }).click();
  await newNote(page, `Note probe ${stamp}`);

  // + Tag creates a Tag, and the pill's × removes it.
  await page.getByRole("button", { name: "Tag", exact: true }).click();
  await page.getByPlaceholder("Find or create a Tag").fill(tagName);
  await page.getByRole("option", { name: `Create “${tagName}”` }).click();
  const tags = page.getByRole("list", { name: "Tags" });
  await expect(tags.getByRole("link", { name: tagName })).toBeVisible();
  await tags.getByRole("button", { name: `Remove the Tag ${tagName}` }).click();
  await expect(tags.getByRole("link", { name: tagName })).toHaveCount(0);

  // The Details Folder select moves the Note; the breadcrumb follows.
  const details = page.getByRole("complementary", { name: "Details" });
  await chooseFolder(page, details, "Folder", folderName);
  await expect(page.getByRole("navigation", { name: "Breadcrumb" }).getByRole("link", { name: folderName })).toBeVisible();
  await expect(details.getByText("Words")).toBeVisible();

  // Hiding Details is remembered.
  await page.getByRole("button", { name: "Details" }).click();
  await expect(details).toBeHidden();
  await page.reload();
  await expect(page.getByRole("complementary", { name: "Details" })).toBeHidden();
  await page.getByRole("button", { name: "Details" }).click();
  await expect(page.getByRole("complementary", { name: "Details" })).toBeVisible();

  // Tidy up: the Note, the Folder and the Tag.
  await page.getByRole("button", { name: "Move to Trash" }).click();
  await page.getByRole("alertdialog").getByRole("button", { name: "Move to Trash" }).click();
  await expect(page).toHaveURL(/\/items$/);
  await page.getByRole("main").getByRole("link", { name: folderName }).click();
  await trashFolder(page, folderName);
  await page.goto("/tags");
  await page.getByRole("main").getByRole("link", { name: tagName }).click();
  await deleteTag(page, tagName);
});

test("hovering a Link previews its target", async ({ page }) => {
  await signIn(page);
  const stamp = Date.now();
  const target = `Preview target ${stamp}`;
  await newNote(page, target);
  await page.getByRole("textbox", { name: "Note content" }).click();
  await page.keyboard.press("Control+End");
  await page.keyboard.type("The first line of the target.");
  await expectSaved(page);

  await newNote(page, `Preview source ${stamp}`);
  await page.getByRole("textbox", { name: "Note content" }).click();
  await page.keyboard.press("Control+End");
  await page.keyboard.type(`See [[Preview target ${stamp}`);
  await page.getByRole("option", { name: new RegExp(target) }).click();
  // Off the Link's line, it shows as a link.
  await page.keyboard.press("Enter");
  await page.keyboard.type("Next line.");
  const link = page.locator(".cm-wikilink", { hasText: target });
  await link.hover();
  const card = page.locator("[data-link-preview]").filter({ hasText: target });
  await expect(card).toContainText("The first line of the target.");
  await expect(card).toContainText("Note · Top level");
  // Screen readers hear it through a live region that is always there.
  await expect(page.locator("p[aria-live=polite]").filter({ hasText: `Link to Note ${target}` })).toContainText(
    "The first line of the target.",
  );
  await expectNoViolations(page);

  // From the keyboard: the caret inside the Link shows it too, and Escape hides it.
  await page.mouse.move(0, 0);
  await expect(card).toHaveCount(0);
  await page.keyboard.press("ArrowUp");
  await expect(card).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(card).toHaveCount(0);

  // Tidy up both Notes.
  await page.getByRole("button", { name: "Move to Trash" }).click();
  await page.getByRole("alertdialog").getByRole("button", { name: "Move to Trash" }).click();
  await page.goto("/items");
  const row = page.getByRole("row").filter({ hasText: target });
  await row.getByRole("button", { name: `Move ${target} to the Trash` }).click();
  await page.getByRole("alertdialog").getByRole("button", { name: "Move to Trash" }).click();
  await expect(row).toHaveCount(0);
});

test("on a phone the Note's Details open as a bottom Sheet", async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 812 });
  await signIn(page);
  await newNote(page, `Phone note ${Date.now()}`);
  await expect(page.getByRole("complementary", { name: "Details" })).toBeHidden();
  await page.getByRole("button", { name: "Details" }).click();
  const sheet = page.getByRole("dialog", { name: "Details" });
  await expect(sheet.getByText("Words")).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(375);
  await page.keyboard.press("Escape");
  await expect(sheet).toBeHidden();
  await page.getByRole("button", { name: "Move to Trash" }).click();
  await page.getByRole("alertdialog").getByRole("button", { name: "Move to Trash" }).click();
  await expect(page).toHaveURL(/\/items$/);
});

test("the editor toolbar formats text, shows where the caret is, and moves with the arrow keys", async ({ page }) => {
  test.slow();
  await signIn(page);
  await newNote(page, `toolbar${Date.now()}`);
  const body = page.getByRole("textbox", { name: "Note content" });
  await body.click();
  await page.keyboard.press("Control+End");
  await page.keyboard.type("plain");
  const toolbar = page.getByRole("toolbar", { name: "Formatting" });
  const bold = toolbar.getByRole("button", { name: "Bold" });
  await expect(bold).toHaveAttribute("aria-pressed", "false");

  // A button wraps the selected words, and the same button (or Ctrl+B) takes it off again.
  await page.keyboard.press("Shift+Home");
  await bold.click();
  await expect(bold).toHaveAttribute("aria-pressed", "true");
  await expect(body).toBeFocused();
  await page.keyboard.press("Control+b");
  await expect(bold).toHaveAttribute("aria-pressed", "false");

  // Lists and headings follow the caret too.
  await toolbar.getByRole("button", { name: "Bulleted list" }).click();
  await expect(toolbar.getByRole("button", { name: "Bulleted list" })).toHaveAttribute("aria-pressed", "true");
  await toolbar.getByRole("button", { name: "Bulleted list" }).click();
  await toolbar.getByRole("button", { name: "Heading" }).click();
  await page.getByRole("menuitem", { name: "Heading 2" }).click();
  await expect(toolbar.getByRole("button", { name: "Heading" })).toHaveAttribute("aria-pressed", "true");
  await expectSaved(page);

  // Arrow keys move between the buttons.
  await toolbar.getByRole("button", { name: "Heading" }).focus();
  await page.keyboard.press("ArrowRight");
  await expect(bold).toBeFocused();

  for (const colorScheme of ["light", "dark"] as const) {
    await page.emulateMedia({ colorScheme });
    await expectNoViolations(page);
  }

  await page.getByRole("button", { name: "Move to Trash" }).click();

  await page.getByRole("alertdialog").getByRole("button", { name: "Move to Trash" }).click();
  await expect(page).toHaveURL(/\/items$/);
});

test("a Note's first-line heading and its title stay in step, both ways", async ({ page }) => {
  test.slow();
  await signIn(page);
  const stamp = Date.now();
  const title = `step${stamp}`;
  await newNote(page, title);
  const titleField = page.getByRole("textbox", { name: "Title" });
  const lines = page.locator(".cm-line");
  const body = page.getByRole("textbox", { name: "Note content" });

  // The title typed in its field is the first line, as a heading.
  await expect(lines.first()).toContainText(title);

  // Typing in that heading changes the title.
  await body.click();
  await page.keyboard.press("Control+Home");
  await page.keyboard.press("End");
  await page.keyboard.type(" edited");
  await expect(titleField).toHaveValue(`${title} edited`);
  await expect(page.getByRole("navigation", { name: "Breadcrumb" }).getByText(`${title} edited`)).toBeVisible();
  await expectSaved(page);

  // Changing the title rewrites the heading, and the saved Note has no conflict after a reload.
  await titleField.fill(`renamed${stamp}`);
  await expect(lines.first()).toContainText(`renamed${stamp}`);
  await expectSaved(page);
  await page.reload();
  await expect(titleField).toHaveValue(`renamed${stamp}`);
  await expect(page.getByText("changed somewhere else")).toHaveCount(0);

  // A Note that starts with plain text gets its heading put in front when it is titled, and keeps its text.
  await newNote(page, `plain${stamp}`);
  await page.getByRole("textbox", { name: "Title" }).fill("");
  await expectSaved(page);
  await page.getByRole("textbox", { name: "Note content" }).click();
  await page.keyboard.press("Control+End");
  await page.keyboard.press("Control+a");
  await page.keyboard.type("Just text");
  await expect(page.getByRole("textbox", { name: "Title" })).toHaveValue("");
  await page.getByRole("textbox", { name: "Title" }).fill(`named${stamp}`);
  await expect(page.locator(".cm-line").first()).toContainText(`named${stamp}`);
  await expect(page.locator(".cm-line").nth(1)).toContainText("Just text");
  await expectSaved(page);

  // Tidy up.
  await page.getByRole("button", { name: "Move to Trash" }).click();
  await page.getByRole("alertdialog").getByRole("button", { name: "Move to Trash" }).click();
  await expect(page).toHaveURL(/\/items$/);
  await page.getByRole("button", { name: /^Move renamed.* to the Trash$/ }).first().click();
  await page.getByRole("alertdialog").getByRole("button", { name: "Move to Trash" }).click();
});

test("a Note lists plain mentions of it, and Link it makes them a Backlink", async ({ page }) => {
  test.setTimeout(60_000);
  await signIn(page);
  const stamp = Date.now();
  const target = `Mentioned ${stamp}`;
  const other = `Mentioner ${stamp}`;
  await newNote(page, other);
  await page.getByRole("textbox", { name: "Note content" }).click();
  await page.keyboard.press("Control+End");
  await page.keyboard.type(`I wrote about ${target} today`);
  await expectSaved(page);
  await newNote(page, target);

  const section = page.getByRole("region", { name: /Mentioned without a Link/ });
  await page.reload();
  await expect(section.getByRole("link", { name: other })).toBeVisible();
  await expect(section.locator("mark")).toHaveText(target);
  await expectNoViolations(page);

  await section.getByRole("button", { name: `Link it in ${other}` }).click();
  await expect(section.getByText("No other Note mentions this title.")).toBeVisible();
  await expect(page.getByRole("region", { name: "Backlinks" }).getByRole("link", { name: other })).toBeVisible();

  await page.goto("/items");
  await trashRows(page, [other, target]);
});

test("a Note's Connections show its Links as a small graph and a list, kept current as you type", async ({ page }) => {
  await signIn(page);
  const stamp = Date.now();
  const target = `Connect target ${stamp}`;
  const source = `Connect source ${stamp}`;
  await newNote(page, target);
  const connections = page.getByRole("region", { name: "Connections" });
  await expect(connections.getByText("No Links yet. Type [[ in the Note to link it.")).toBeVisible();

  // A Link typed in the Note shows up in its Connections without a reload.
  await newNote(page, source);
  await page.getByRole("textbox", { name: "Note content" }).click();
  await page.keyboard.press("Control+End");
  await page.keyboard.type(`See [[${target}`);
  await page.getByRole("option", { name: new RegExp(target) }).click();
  await page.keyboard.press("Enter");
  await expectSaved(page);
  await expect(connections.getByRole("list", { name: "Links to" }).getByRole("link", { name: target })).toBeVisible();
  const targetNode = connections.getByRole("link", { name: new RegExp(`^${target}, Note`) });
  await expect(targetNode).toBeVisible();
  await expect(connections.getByRole("link", { name: "Open in Graph" })).toHaveAttribute("href", "/graph");
  await expectNoViolations(page);
  await connections.getByRole("link", { name: "2 Links away" }).click();
  await expect(page).toHaveURL(/depth=2/);
  await expect(connections.getByRole("link", { name: "2 Links away" })).toHaveAttribute("aria-current", "true");

  // A node opens its Item, whose Connections show the Note linking to it.
  await targetNode.locator("circle").last().click();
  await expect(page.getByRole("textbox", { name: "Title" })).toHaveValue(target);
  await expect(connections.getByRole("link", { name: new RegExp(`^${source}, Note, links to 1`) })).toBeVisible();

  // Tidy up both Notes.
  await trashRows(page, [source, target]);
});
