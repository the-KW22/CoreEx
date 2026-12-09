import { expect, test, type Page } from "@playwright/test";

import {
  deleteTag,
  expectNoViolations,
  expectSaved,
  newNote,
  noteWithTag,
  openPalette,
  signIn,
  trashFolder,
  trashRows,
} from "./helpers";

test("a Folder opens as a Graph, its Items reached by keyboard", async ({ page }) => {
  test.setTimeout(60_000);
  await signIn(page);
  const stamp = Date.now();
  const target = `Graph target ${stamp}`;
  const source = `Graph source ${stamp}`;
  await newNote(page, target);
  await newNote(page, source);
  await page.getByRole("textbox", { name: "Note content" }).click();
  await page.keyboard.press("Control+End");
  await page.keyboard.type(`See [[${target}`);
  await page.getByRole("option", { name: new RegExp(target) }).click();
  await page.keyboard.press("Enter");
  await expectSaved(page);

  // All Items switches to its Graph, where each Item is a named link.
  await page.goto("/items");
  await page.getByRole("radio", { name: "Graph" }).click();
  await expect(page).toHaveURL(/\/graph$/);
  const sourceNode = page.getByRole("link", { name: `${source}, Note, links to 1: ${target}, linked from 0` });
  await expect(sourceNode).toBeVisible();
  await expectNoViolations(page);

  // Tab reaches a node; an arrow key follows its Link; Enter opens the Item.
  await sourceNode.focus();
  const targetNode = page.getByRole("link", { name: new RegExp(`^${target}, Note`) });
  for (const key of ["ArrowRight", "ArrowLeft", "ArrowUp", "ArrowDown"]) {
    if (await targetNode.evaluate((el) => el === document.activeElement)) break;
    await sourceNode.focus();
    await page.keyboard.press(key);
  }
  await expect(targetNode).toBeFocused();

  await page.keyboard.press("Enter");
  await expect(page).toHaveURL(/\/notes\//);
  await expect(page.getByRole("textbox", { name: "Title" })).toHaveValue(target);

  // Tidy up both Notes.
  await trashRows(page, [source, target]);
});

// The Graph's Filters popover: open it, run `choose`, and close it again.
async function inFilters(page: Page, choose: () => Promise<unknown>) {
  await page.getByRole("button", { name: /^Filters/ }).click();
  await choose();
  await page.keyboard.press("Escape");
}

test("the Graph filters by Tag and type and colours by Tag, all kept in the address", async ({ page }) => {
  test.setTimeout(90_000);
  await signIn(page);
  const stamp = Date.now();
  const tagged = `Filter tagged ${stamp}`;
  const plain = `Filter plain ${stamp}`;
  const tagName = `filter-${stamp}`;
  await newNote(page, plain);
  await noteWithTag(page, tagged, tagName);

  await page.goto("/graph");
  await inFilters(page, async () => {
    await page.getByRole("combobox", { name: "Find a Tag" }).fill(tagName);
    await page.getByRole("option", { name: tagName }).click();
  });
  await expect(page).toHaveURL(/[?&]tag=/);
  // The other Note fades, and a keyboard User can still reach it and hear why.
  const faded = page.getByRole("link", { name: new RegExp(`^${plain}, .*not in the filter$`) });
  await expect(faded).toBeVisible();
  await expect(faded).toHaveClass(/opacity-25/);
  await expect(page.getByRole("link", { name: new RegExp(`^${tagged}, .*Tags: ${tagName}$`) })).toBeVisible();

  await inFilters(page, () => page.getByRole("combobox", { name: "Colour by" }).selectOption("tag"));
  await expect(page.getByRole("list", { name: "Colours" }).getByText(tagName)).toBeVisible();
  await expectNoViolations(page);

  // A reload keeps the view.
  await page.reload();
  await expect(page.getByRole("list", { name: "Colours" }).getByText(tagName)).toBeVisible();

  // Type: nothing that is an Asset here, so the Note fades too and Clear filters brings everything back.
  await inFilters(page, () => page.getByRole("combobox", { name: "Type" }).selectOption("ASSET"));
  await expect(page.getByRole("link", { name: new RegExp(`^${tagged}, .*not in the filter$`) })).toBeVisible();
  await page.getByRole("button", { name: "Clear filters" }).click();
  await expect(page.getByRole("link", { name: new RegExp(`^${plain}, Note`) })).toBeVisible();
  await expect(page.getByRole("link", { name: /not in the filter$/ })).toHaveCount(0);

  // Only linked Items hides what has no Links.
  await inFilters(page, () => page.getByRole("checkbox", { name: "Only linked Items" }).check());
  await expect(page).toHaveURL(/linked=1/);
  await expect(page.getByRole("link", { name: new RegExp(`^${plain}, Note`) })).toHaveCount(0);

  await page.goto("/items");
  await trashRows(page, [plain, tagged]);
  await page.goto("/tags");
  await deleteTag(page, tagName);
});

test("the Graph finds a node by title, with / and from the palette, and keeps it lit until you click away", async ({ page }) => {
  test.setTimeout(60_000);
  await signIn(page);
  const stamp = Date.now();
  const title = `Findable ${stamp}`;
  await newNote(page, title);

  await page.goto("/graph");
  const box = page.getByRole("combobox", { name: "Find an Item in the graph" });
  await expect(box).toBeVisible();
  await expect(async () => {
    await page.locator("body").press("/");
    await expect(box).toBeFocused({ timeout: 500 });
  }).toPass();
  await page.keyboard.type(String(stamp));
  await expect(page.getByRole("option", { name: title })).toBeVisible();
  await expectNoViolations(page);
  await page.getByRole("option", { name: title }).click();

  // Focus lands on the node, zoomed so its label reads, and the rest dims.
  const node = page.getByRole("link", { name: new RegExp(`^${title}, Note`) });
  await expect(node).toBeFocused();
  await expect(node).toHaveClass(/opacity-100/);
  const dimmed = page.locator('svg g[role="link"].opacity-25');
  await expect(dimmed.first()).toBeAttached();

  // Clicking the background clears it, and so does Escape after finding again.
  await page.getByRole("group", { name: /^Graph of/ }).click({ position: { x: 3, y: 3 } });
  await expect(dimmed).toHaveCount(0);

  // From anywhere, through the palette.
  await page.goto("/items");
  const palette = await openPalette(page);
  await palette.getByRole("combobox").fill(title);
  await palette.getByRole("option", { name: `Show \u201c${title}\u201d in Graph` }).click();
  await expect(page).toHaveURL(/\/graph\?focus=/);
  await expect(node).toHaveClass(/opacity-100/);
  await expect(dimmed.first()).toBeAttached();
  await page.keyboard.press("Escape");
  await expect(dimmed).toHaveCount(0);

  await page.goto("/items");
  await trashRows(page, [title]);
});

test("a Folder's Graph loads a stub's neighbours onto the canvas, and they stay", async ({ page }) => {
  test.setTimeout(90_000);
  await signIn(page);
  const stamp = Date.now();
  const far = `Expand far ${stamp}`;
  const stub = `Expand stub ${stamp}`;
  const link = async (title: string) => {
    await page.getByRole("textbox", { name: "Note content" }).click();
    await page.keyboard.press("Control+End");
    await page.keyboard.type(`See [[${title}`);
    await page.getByRole("option", { name: new RegExp(title) }).click();
    await page.keyboard.press("Enter");
    await expectSaved(page);
  };
  await newNote(page, far);
  await newNote(page, stub);
  await link(far);
  const { parent, parentUrl, parentId } = await nestedNote(page, stamp);
  await link(stub);

  await page.goto(`/graph?folderId=${parentId}`);
  const stubNode = page.getByRole("link", { name: new RegExp(`^${stub}, `) });
  const farNode = page.getByRole("link", { name: new RegExp(`^${far}, `) });
  await expect(stubNode).toBeAttached();
  await expect(farNode).toHaveCount(0);

  // By keyboard, as the canvas's name says.
  await stubNode.focus();
  await expect(page.getByRole("button", { name: `Load neighbours of ${stub}` })).toBeVisible();
  await expectNoViolations(page);
  await page.keyboard.press("e");
  await expect(farNode).toBeAttached();
  await expect(page.getByRole("button", { name: `Load neighbours of ${stub}` })).toHaveCount(0);

  await page.goto("/items");
  await trashRows(page, [stub, far]);
  await page.goto(parentUrl);
  await trashFolder(page, parent);
});

test.describe("on a touch screen", () => {
  test.use({ hasTouch: true });

  test("the Graph pinches to zoom, pans with two fingers, long press shows the card, and a tap opens", async ({ page }) => {
    test.setTimeout(60_000);
    await page.emulateMedia({ reducedMotion: "reduce" });
    await signIn(page);
    const title = `Touch ${Date.now()}`;
    await newNote(page, title);
    const id = page.url().split("/").pop()!;

    await page.goto(`/graph?focus=${id}`);
    const svg = page.getByRole("group", { name: /^Graph of/ });
    const node = page.getByRole("link", { name: new RegExp(`^${title}, Note`) });
    await expect(node).toBeVisible();
    const box = (await svg.boundingBox())!;
    const at = (x: number, y: number) => ({ x: box.x + x, y: box.y + y });
    const touch = await page.context().newCDPSession(page);
    const send = (type: "touchStart" | "touchMove" | "touchEnd", points: { x: number; y: number }[]) =>
      touch.send("Input.dispatchTouchEvent", { type, touchPoints: points });
    const transform = () => svg.locator(":scope > g").first().getAttribute("transform");
    const view = async () => {
      const [, x, y, k] = /translate\((\S+) (\S+)\) scale\((\S+)\)/.exec((await transform())!)!;
      return { x: Number(x), y: Number(y), k: Number(k) };
    };

    // Pinch out from two free corners of the canvas.
    const before = await view();
    await send("touchStart", [at(40, 40), at(80, 40)]);
    await send("touchMove", [at(30, 40), at(130, 40)]);
    await send("touchEnd", []);
    const pinched = await view();
    expect(pinched.k).toBeGreaterThan(before.k * 2);

    // Two fingers moving together pan without zooming.
    await send("touchStart", [at(40, 40), at(80, 40)]);
    await send("touchMove", [at(70, 70), at(110, 70)]);
    await send("touchEnd", []);
    const panned = await view();
    expect(panned.k).toBeCloseTo(pinched.k);
    expect(panned.x).toBeCloseTo(pinched.x + 30);

    // Back to the node, for the rest.
    await page.goto(`/graph?focus=${id}`);
    await expect(node).toBeVisible();
    const dot = node.locator("circle:not(.hidden), rect").last();
    const spot = (await dot.boundingBox())!;
    const centre = { x: spot.x + spot.width / 2, y: spot.y + spot.height / 2 };

    // A long press shows the card and does not open the Item.
    await send("touchStart", [centre]);
    await page.waitForTimeout(700);
    await send("touchEnd", []);
    await expect(page.getByText("Note · 0 Links · 0 Backlinks")).toBeVisible();
    await expect(page).toHaveURL(/\/graph/);

    // A tap opens it.
    await page.touchscreen.tap(centre.x, centre.y);
    await expect(page).toHaveURL(new RegExp(`/notes/${id}`));

    await page.goto("/items");
    await trashRows(page, [title]);
  });
});

test("the Graph's Similar switch says what it finds, and is kept in the address", async ({ page }) => {
  await signIn(page);
  await newNote(page, `Similar ${Date.now()}`);
  const title = await page.getByRole("textbox", { name: "Title" }).inputValue();

  await page.goto("/graph");
  await inFilters(page, () => page.getByRole("checkbox", { name: "Similar" }).check());
  await expect(page).toHaveURL(/similar=1/);
  // Whether or not this stack can embed, the answer is said in words, and nothing is drawn as a Link.
  await expect(page.getByRole("status").filter({ hasText: /similar/i })).toBeVisible();
  await expect(page.getByRole("status").filter({ hasText: "Looking for" })).toHaveCount(0);
  await expectNoViolations(page);

  await page.goto("/items");
  await trashRows(page, [title]);
});

test("a dragged Graph node stays where it was dropped, until Reset layout", async ({ page }) => {
  await signIn(page);
  const title = `Layout node ${Date.now()}`;
  await newNote(page, title);
  // At rest from the start: a node still settling would drift out from under the pointer.
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.goto("/graph");
  const node = page.getByRole("link", { name: new RegExp(`^${title}, Note`) });
  // The dot itself: the node's own box also holds its label.
  const box = (await node.locator("circle:not(.hidden)").boundingBox())!;

  // Saving answers a server-action POST; wait for it before reloading.
  const saved = page.waitForResponse((r) => r.request().method() === "POST" && r.url().includes("/graph"));
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await page.mouse.down();
  await page.mouse.move(box.x + 90, box.y + 60, { steps: 5 });
  await page.mouse.up();
  await saved;
  // Where the node sits, rounded: the saved number loses its last digits on the way through the database.
  const at = async () => ((await node.getAttribute("transform")) ?? "").match(/-?[\d.]+/g)!.map((n) => Math.round(Number(n)));
  const dropped = await at();

  await page.reload();
  await expect.poll(at).toEqual(dropped);

  const reset = page.waitForResponse((r) => r.request().method() === "POST" && r.url().includes("/graph"));
  await page.getByRole("button", { name: "Reset layout" }).click();
  await reset;
  await page.reload();
  await expect.poll(at).not.toEqual(dropped);

  // Tidy up.
  await node.locator("circle:not(.hidden)").click();
  await expect(page).toHaveURL(/\/notes\//);
  await page.getByRole("button", { name: "Move to Trash" }).click();
  await page.getByRole("alertdialog").getByRole("button", { name: "Move to Trash" }).click();
  await expect(page).toHaveURL(/\/items$/);
});

test("Graph labels fade in with zoom, and the graph settles live unless motion is reduced", async ({ page }) => {
  await signIn(page);
  const stamp = Date.now();
  const titles = [`Fade a ${stamp}`, `Fade b ${stamp}`, `Fade c ${stamp}`];
  for (const title of titles) await newNote(page, title);

  await page.goto("/graph");
  const nodes = page.locator("svg[role=group] g[role=link]");
  const node = page.getByRole("link", { name: new RegExp(`^${titles[0]}, Note`) });
  await expect(node).toBeVisible();

  // It settles while you watch: some node moves in the seconds after it opens.
  const where = () => nodes.evaluateAll((els) => els.map((el) => el.getAttribute("transform")).join("|"));
  const opened = await where();
  await expect.poll(where, { timeout: 8000 }).not.toBe(opened);

  // A label is hidden zoomed out, shown zoomed in, and shown at any zoom while its node is focused.
  const label = node.locator("text");
  for (let i = 0; i < 8; i++) await page.getByRole("button", { name: "Zoom out" }).click();
  await expect(label).toHaveCount(0);
  await node.focus();
  await expect(label).toHaveCSS("opacity", "1");
  await node.blur();
  await expect(label).toHaveCount(0);
  for (let i = 0; i < 14; i++) await page.getByRole("button", { name: "Zoom in" }).click();
  // Only what is on screen gets a label, so it may be another node's.
  await expect(nodes.locator("text").first()).toHaveCSS("opacity", "1");

  // Dimming and the Mint Links animate with the motion tokens.
  const transition = () => node.evaluate((el) => getComputedStyle(el).transitionDuration);
  expect(await transition()).toBe("0.2s");

  // With reduced motion the layout is already at rest and nothing animates.
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.reload();
  await expect(node).toBeVisible();
  const still = await where();
  // Two frames: a graph that was settling would have moved by then.
  await page.evaluate(() => new Promise<void>((done) => requestAnimationFrame(() => requestAnimationFrame(() => done()))));
  expect(await where()).toBe(still);
  expect(parseFloat(await transition())).toBeLessThan(0.001);

  // Tidy up.
  await trashRows(page, titles);
});

// A Folder with a subfolder holding one Note. Leaves you on the Note.
async function nestedNote(page: Page, stamp: number) {
  const names = { parent: `Tree parent ${stamp}`, child: `Tree child ${stamp}`, note: `Tree note ${stamp}` };
  await page.goto("/items");
  await page.getByRole("button", { name: "New Folder" }).click();
  await page.getByLabel("Folder name").fill(names.parent);
  await page.getByRole("button", { name: "Create Folder" }).click();
  await expect(page.getByLabel("Folder name")).toBeHidden();
  await page.goto("/items");
  await page.getByRole("main").getByRole("link", { name: names.parent }).click();
  await expect(page.getByRole("heading", { name: names.parent, level: 1 })).toBeVisible();
  const parentUrl = page.url();
  await page.getByRole("button", { name: `New subfolder in ${names.parent}` }).click();
  await page.getByRole("dialog", { name: "New subfolder" }).getByLabel("Name").fill(names.child);
  await page.getByRole("dialog", { name: "New subfolder" }).getByRole("button", { name: "Create" }).click();
  await page.getByRole("main").getByRole("link", { name: names.child }).click();
  await expect(page.getByRole("heading", { name: names.child, level: 1 })).toBeVisible();
  await newNote(page, names.note);
  return { ...names, parentUrl, parentId: parentUrl.split("/").pop()! };
}

test("the Graph's Folder panel opens a Folder's graph, filters, and stays hidden once hidden", async ({ page }) => {
  await signIn(page);
  const { parent, child, parentUrl, parentId } = await nestedNote(page, Date.now());

  await page.goto("/graph");
  const panel = page.getByRole("complementary", { name: "Folders" });
  await expect(panel.getByRole("link", { name: "All Items" })).toHaveAttribute("aria-current", "page");
  await panel.getByRole("link", { name: new RegExp(parent) }).click();
  await expect(page).toHaveURL(new RegExp(`/graph\\?folderId=${parentId}$`));
  await expect(panel.getByRole("link", { name: new RegExp(parent) })).toHaveAttribute("aria-current", "page");
  await expectNoViolations(page);
  // Nothing in it is wider than the panel, so the counts stay on screen.
  expect(await panel.evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(true);

  // The filter finds a subfolder without opening the tree.
  await panel.getByRole("searchbox", { name: "Filter Folders" }).fill(child);
  await panel.getByRole("list", { name: "Folders" }).getByRole("link", { name: new RegExp(child) }).click();
  await expect(page).not.toHaveURL(new RegExp(parentId));
  // The tree opens along the path to it.
  await expect(panel.getByRole("link", { name: new RegExp(child) })).toHaveAttribute("aria-current", "page");
  await expect(panel.getByRole("link", { name: new RegExp(parent) })).toBeVisible();

  const toggle = page.getByRole("button", { name: "Folders", exact: true });
  await expect(toggle).toHaveAttribute("aria-pressed", "true");
  await toggle.click();
  await expect(panel).toBeHidden();
  await page.reload();
  await expect(panel).toBeHidden();
  await expect(toggle).toHaveAttribute("aria-pressed", "false");
  await toggle.click();
  await expect(panel).toBeVisible();

  // On a phone it opens as a Sheet, and choosing a Folder closes it.
  await page.setViewportSize({ width: 375, height: 812 });
  await page.goto("/graph");
  await expect(panel).toBeHidden();
  await page.getByRole("button", { name: "Folders", exact: true }).click();
  const sheet = page.getByRole("dialog", { name: "Folders" });
  await sheet.getByRole("link", { name: new RegExp(parent) }).click();
  await expect(page).toHaveURL(new RegExp(`folderId=${parentId}`));
  await expect(sheet).toBeHidden();

  await page.setViewportSize({ width: 1280, height: 720 });
  await page.goto(parentUrl);
  await trashFolder(page, parent);
});

test("the Graph's Tree mode shows Folders and Items, opens and shuts Folders, and is kept in the URL", async ({ page }) => {
  await signIn(page);
  const { parent, child, note, parentUrl, parentId } = await nestedNote(page, Date.now());

  await page.goto(`/graph?folderId=${parentId}`);
  await page.getByRole("radiogroup", { name: "Draw the graph by" }).getByRole("radio", { name: "Tree" }).click();
  await expect(page).toHaveURL(new RegExp(`folderId=${parentId}&mode=tree`));

  const parentNode = page.getByRole("button", { name: `${parent}, Folder, 1 inside, expanded` });
  const childNode = page.getByRole("button", { name: new RegExp(`^${child}, Folder, 1 inside`) });
  const noteNode = page.getByRole("link", { name: new RegExp(`^${note}, Note, In `) });
  await expect(parentNode).toBeVisible();
  await expect(childNode).toHaveAttribute("aria-expanded", "true");
  await expect(noteNode).toBeVisible();
  await expectNoViolations(page);

  // The panel and the reload both keep the mode.
  await expect(page.getByRole("complementary", { name: "Folders" }).getByRole("link", { name: "All Items" })).toHaveAttribute("href", "/graph?mode=tree");
  await page.reload();
  await expect(page.getByRole("radio", { name: "Tree" })).toBeChecked();

  // The keyboard: arrows follow the tree, and Enter shuts a Folder, which then shows its count.
  await parentNode.focus();
  for (const key of ["ArrowRight", "ArrowLeft", "ArrowUp", "ArrowDown"]) {
    if (await childNode.evaluate((el) => el === document.activeElement)) break;
    await parentNode.focus();
    await page.keyboard.press(key);
  }
  await expect(childNode).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(noteNode).toHaveCount(0);
  await expect(childNode).toHaveAttribute("aria-expanded", "false");
  await expect(childNode.locator("text").first()).toHaveText("1");
  await expect(childNode).toBeFocused();
  await page.keyboard.press("Space");
  await expect(childNode).toHaveAttribute("aria-expanded", "true");
  await page.keyboard.press("Space");
  await expect(childNode).toHaveAttribute("aria-expanded", "false");

  // A click opens it again, the hover card names it, and a Note opens its page.
  await childNode.hover();
  await expect(page.getByText("Folder · 1 inside")).toBeVisible();
  await childNode.click();
  await expect(noteNode).toBeVisible();
  await expect(page.getByRole("button", { name: "Reset layout" })).toHaveCount(0);
  await expectNoViolations(page);
  await noteNode.focus();
  await page.keyboard.press("Enter");
  await expect(page).toHaveURL(/\/notes\//);

  await page.goto(parentUrl);
  await trashFolder(page, parent);
});

test("the Graph goes full screen, refits, and the button returns", async ({ page }) => {
  await signIn(page);
  await newNote(page, `Full screen ${Date.now()}`);
  await page.goto("/graph");
  const canvas = page.getByRole("group", { name: /graph/i }).first();
  await expect(canvas).toBeVisible();
  const before = (await canvas.boundingBox())!;

  await page.getByRole("button", { name: "Full screen" }).click();
  await expect(page.getByRole("button", { name: "Exit full screen" })).toBeVisible();
  expect(await page.evaluate(() => !!document.fullscreenElement)).toBe(true);
  await expect.poll(async () => (await canvas.boundingBox())!.height).toBeGreaterThan(before.height);
  await expectNoViolations(page);

  await page.getByRole("button", { name: "Exit full screen" }).click();
  await expect(page.getByRole("button", { name: "Full screen" })).toBeVisible();
  await expect.poll(() => page.evaluate(() => !!document.fullscreenElement)).toBe(false);
});
