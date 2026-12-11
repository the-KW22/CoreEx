import { expect, test } from "@playwright/test";

import { deleteTag, expectNoViolations, expectSaved, newNote, signIn } from "./helpers";

test("the phone menu closes on Escape, gives focus back and keeps Tab inside", async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 812 });
  await signIn(page);
  const menuButton = page.getByRole("button", { name: "Open the menu" });
  const menu = page.getByRole("dialog", { name: "Menu" });
  // Opening focuses the Sheet itself, so one Escape closes it.
  await menuButton.click();
  await expect(menu.getByRole("navigation", { name: "Main" })).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(menu).toBeHidden();
  await expect(menuButton).toBeFocused();

  await menuButton.click();
  await expect(menu).toBeVisible();
  for (let i = 0; i < 25; i++) {
    await page.keyboard.press("Tab");
    await expect(menu.locator(":focus")).toHaveCount(1);
  }
});

test("on a tablet the Knowledge Base panel is in the rail, and a collapsed rail opens it in a Sheet", async ({ page }) => {
  await page.setViewportSize({ width: 1024, height: 768 });
  await signIn(page);
  await page.goto("/items");
  await expect(page.getByRole("complementary", { name: "Knowledge Base" }).getByRole("radio", { name: "Folders" })).toBeVisible();
  await page.getByRole("button", { name: "Collapse sidebar" }).click();
  await page.getByRole("button", { name: "Show the Knowledge Base panel" }).click();
  await expect(page.getByRole("dialog", { name: "Knowledge Base" }).getByRole("radio", { name: "Folders" })).toBeVisible();
});

test("the account menu opens from the keyboard and closes on Escape", async ({ page }) => {
  await signIn(page);
  const account = page.getByRole("button", { name: /^Account/ });
  await account.focus();
  await page.keyboard.press("Enter");
  await expect(page.getByRole("menuitem", { name: "Log out" })).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(page.getByRole("menu")).toBeHidden();
  await expect(account).toBeFocused();
});

test("a picked theme overrides the OS and survives a reload", async ({ page }) => {
  await page.emulateMedia({ colorScheme: "dark" });
  await signIn(page);
  await page.getByRole("button", { name: /^Theme: System/ }).click();
  await expect(page.locator("html")).toHaveAttribute("data-theme", "light");
  await page.reload();
  await expect(page.locator("html")).toHaveAttribute("data-theme", "light");
  await expect(page.locator("body")).toHaveCSS("background-color", "rgb(255, 255, 255)");
});

test("the rail tells Quick find (Ctrl+K) from Search, above Trash", async ({ page }) => {
  await signIn(page);
  const rail = page.getByRole("navigation", { name: "Main" });
  const quick = rail.getByRole("button", { name: "Quick find" });
  const search = rail.getByRole("link", { name: "Search", exact: true });
  const trash = rail.getByRole("link", { name: "Trash" });
  await expect(quick).toHaveAttribute("aria-keyshortcuts", "Control+K Meta+K");
  const [q, s, t] = await Promise.all([quick, search, trash].map((entry) => entry.boundingBox()));
  expect(q!.y).toBeLessThan(s!.y);
  expect(s!.y).toBeLessThan(t!.y);

  // Quick find is the palette, which matches titles and says so; its last row is the way to the Search page.
  await quick.click();
  const palette = page.getByRole("dialog", { name: "Command palette" });
  await expect(palette).toBeVisible();
  await palette.getByRole("combobox").fill("zq9xnothing");
  await expect(palette.getByText(/No titles match/)).toBeVisible();
  await expect(palette.getByRole("option", { name: /Search all text for/ })).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(palette).toBeHidden();

  // Search is the page, and the only entry that shows as current there.
  await search.click();
  await expect(page).toHaveURL(/\/search$/);
  await expect(search).toHaveAttribute("aria-current", "page");
  await expect(rail.getByRole("link", { name: "Knowledge Base" })).not.toHaveAttribute("aria-current", "page");

  // Collapsed, both stay (icons with names).
  await page.keyboard.press("Control+\\");
  await expect(rail.getByRole("button", { name: "Quick find" })).toBeVisible();
  await expect(rail.getByRole("link", { name: "Search", exact: true })).toBeVisible();
});

test("the phone menu has Search, and Quick find is the icon in the header", async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 812 });
  await signIn(page);
  await page.getByRole("button", { name: "Open the menu" }).click();
  const menu = page.getByRole("dialog");
  await expect(menu.getByRole("button", { name: "Quick find" })).toHaveCount(0);
  await menu.getByRole("link", { name: "Search", exact: true }).click();
  await expect(page).toHaveURL(/\/search$/);
});

test("on a phone the Quick find icon opens a full-screen palette", async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 812 });
  await signIn(page);
  await page.getByRole("banner").getByRole("button", { name: "Quick find", exact: true }).click();
  const palette = page.getByRole("dialog", { name: "Command palette" });
  await expect(palette.getByRole("combobox")).toBeFocused();
  // Polled: it zooms in when it opens.
  await expect.poll(() => palette.boundingBox()).toMatchObject({ x: 0, y: 0, width: 375, height: 812 });
});

test("the rail shows its labels, collapses to icons and remembers the choice", async ({ page }) => {
  await signIn(page);
  const rail = page.getByRole("navigation", { name: "Main" });
  for (const label of ["Home", "Knowledge Base", "Assets", "Trash"]) {
    await expect(rail.getByRole("link", { name: label }).getByText(label, { exact: true })).toBeVisible();
  }
  await expectNoViolations(page);

  await rail.getByRole("button", { name: "Collapse sidebar" }).click();
  await expect(rail.getByText("Knowledge Base", { exact: true })).toBeHidden();
  await expect(rail.getByRole("link", { name: "Knowledge Base" })).toBeVisible();
  await expectNoViolations(page);

  // The cookie is read on the server, so the choice is there from the first paint.
  await page.reload();
  await expect(rail.getByRole("button", { name: "Expand sidebar" })).toBeVisible();
  await expect(rail.getByText("Knowledge Base", { exact: true })).toBeHidden();
  await rail.getByRole("button", { name: "Expand sidebar" }).click();
  await expect(rail.getByText("Knowledge Base", { exact: true })).toBeVisible();
});

test("the rail resizes by dragging and by keyboard, within its limits, and remembers its width", async ({ page }) => {
  await signIn(page);
  const rail = page.getByRole("navigation", { name: "Main" });
  const handle = rail.getByRole("separator", { name: "Resize sidebar" });
  const width = async () => (await rail.boundingBox())!.width;
  const dragTo = async (x: number) => {
    const box = (await handle.boundingBox())!;
    await page.mouse.move(box.x + box.width / 2, 300);
    await page.mouse.down();
    await page.mouse.move(x, 300, { steps: 5 });
    await page.mouse.up();
  };
  await expect(rail).toHaveCSS("width", "224px");

  await dragTo(300);
  expect(await width()).toBe(300);
  await expectNoViolations(page);

  // The server's own HTML has the width, so the first paint is right, with no jump once the page's code runs.
  expect(await (await page.request.get("/")).text()).toContain('style="width:300px"');
  await page.reload();
  await expect(rail).toHaveCSS("width", "300px");

  // It cannot go outside its limits.
  await dragTo(900);
  expect(await width()).toBe(320);
  await dragTo(150);
  expect(await width()).toBe(192);

  // Dragged well below the minimum it collapses, and opens again at the width from before that drag.
  await dragTo(260);
  await dragTo(80);
  expect(await width()).toBe(64);
  await expect(rail.getByText("Knowledge Base", { exact: true })).toBeHidden();
  await page.reload();
  expect(await width()).toBe(64);
  await rail.getByRole("button", { name: "Expand sidebar" }).click();
  expect(await width()).toBe(260);
  await dragTo(80);
  await dragTo(150);
  expect(await width()).toBe(260);

  // The keyboard does the same.
  await handle.focus();
  await page.keyboard.press("ArrowRight");
  expect(await width()).toBe(276);
  await page.keyboard.press("Home");
  expect(await width()).toBe(192);
  await page.keyboard.press("ArrowLeft");
  expect(await width()).toBe(64);
  await page.keyboard.press("ArrowRight");
  expect(await width()).toBe(192);
  await page.keyboard.press("End");
  expect(await width()).toBe(320);

  // The shortcut toggles it from anywhere, and the theme and account stay on screen at every width.
  await page.keyboard.press("Control+\\");
  expect(await width()).toBe(64);
  await expect(rail.getByRole("button", { name: /^Account/ })).toBeInViewport();
  await page.keyboard.press("Control+\\");
  expect(await width()).toBe(320);
  await expect(rail.getByRole("button", { name: /^Theme/ })).toBeInViewport();
});

test("Ctrl+B is still bold in the Note editor, not the rail", async ({ page }) => {
  await signIn(page);
  const title = `Bold probe ${Date.now()}`;
  await newNote(page, title);
  const rail = page.getByRole("navigation", { name: "Main" });
  const before = (await rail.boundingBox())!.width;
  await page.locator(".cm-content").click();
  await page.keyboard.press("Control+End");
  await page.keyboard.press("Control+B");
  await page.keyboard.type("x");
  await expect(page.locator(".cm-content")).toContainText("**x**");
  expect((await rail.boundingBox())!.width).toBe(before);

  await expectSaved(page);
  await page.getByRole("button", { name: "Move to Trash" }).click();
  await page.getByRole("alertdialog").getByRole("button", { name: "Move to Trash" }).click();
  await expect(page).toHaveURL(/\/items$/);
});

test("the Knowledge Base panel shows on Knowledge Base pages only", async ({ page }) => {
  await signIn(page);
  const panel = page.getByRole("complementary", { name: "Knowledge Base" });
  for (const path of ["/", "/trash", "/assets"]) {
    await page.goto(path);
    await expect(page.getByRole("navigation", { name: "Main" })).toBeVisible();
    await expect(panel).toHaveCount(0);
  }
  await page.goto("/items");
  await expect(panel).toBeVisible();
});

test("the panel has Notes, Folders and Tags tabs, a plus that follows them, and a filter", async ({ page }) => {
  test.slow();
  await signIn(page);
  const stamp = Date.now();
  const title = `panelnote${stamp}`;
  const tagName = `paneltag${stamp}`;
  await page.goto("/items");
  const panel = page.getByRole("complementary", { name: "Knowledge Base" });
  for (const tab of ["Notes", "Folders", "Tags"]) await expect(panel.getByRole("radio", { name: tab })).toBeVisible();

  // The plus button is New Folder on Folders, New Tag on Tags and New Note on Notes.
  await expect(panel.getByRole("button", { name: "New Folder" })).toBeVisible();
  await panel.getByRole("radio", { name: "Tags" }).click();
  await expect(panel.getByRole("button", { name: "New Folder" })).toHaveCount(0);
  await panel.getByRole("button", { name: "New Tag" }).click();
  await page.getByLabel("Tag name").fill(tagName);
  await page.getByRole("button", { name: "Create Tag" }).click();
  await expect(panel.getByRole("link", { name: tagName })).toBeVisible();
  // The same name again is refused and the form stays open.
  await panel.getByRole("button", { name: "New Tag" }).click();
  await page.getByLabel("Tag name").fill(tagName.toUpperCase());
  await page.getByRole("button", { name: "Create Tag" }).click();
  await expect(page.getByText("You already have a Tag with this name.")).toBeVisible();
  await page.keyboard.press("Escape");

  // The filter narrows the list in place; Ctrl+K stays the palette's.
  await panel.getByRole("searchbox", { name: "Filter tags" }).fill(`nothing${stamp}`);
  await expect(panel.getByText("No Tags match.")).toBeVisible();
  await panel.getByRole("searchbox", { name: "Filter tags" }).fill(tagName.toUpperCase());
  await expect(panel.getByRole("link", { name: tagName })).toBeVisible();
  await expect(page.getByRole("dialog", { name: "Command palette" })).toHaveCount(0);

  await panel.getByRole("radio", { name: "Notes" }).click();
  await expect(panel.getByRole("button", { name: "New Note" })).toBeVisible();
  await newNote(page, title);
  const notes = page.getByRole("complementary", { name: "Knowledge Base" });
  await notes.getByRole("searchbox", { name: "Filter notes" }).fill(title);
  await expect(notes.getByRole("link", { name: title })).toBeVisible();
  // The search is fuzzy (trigrams), so a string that shares digits with the title would still find it.
  await notes.getByRole("searchbox", { name: "Filter notes" }).fill("qqzzxxjj");
  await expect(notes.getByText("No Notes match.")).toBeVisible();
  await expectNoViolations(page);

  // Tidy up.
  await page.getByRole("button", { name: "Move to Trash" }).click();
  await page.getByRole("alertdialog").getByRole("button", { name: "Move to Trash" }).click();
  await expect(page).toHaveURL(/\/items$/);
  await page.goto("/tags");
  await deleteTag(page, tagName);
});
