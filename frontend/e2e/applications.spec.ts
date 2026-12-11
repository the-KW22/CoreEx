import { expect, test } from "@playwright/test";

import { chooseFolder, deleteTag, expectNoViolations, newApplication, signIn, trashFolder } from "./helpers";

test("an Application is made from a pasted posting, renamed, and moved through its Stages", async ({ page }) => {
  await signIn(page);
  const stamp = Date.now();
  await page.goto("/career/applications");
  await page.getByRole("button", { name: "New Application" }).click();
  await expectNoViolations(page);
  await page.keyboard.press("Escape");

  await newApplication(page, `Acme ${stamp}`, "Engineer");
  // By id: the page being left, with its own Posting field in the dialog, stays on screen for a moment.
  await expect(page.locator("#posting-text")).toHaveValue("We are hiring.");
  await expect(page.getByRole("button", { name: "Saved", exact: true })).toHaveAttribute("aria-current", "step");
  await expectNoViolations(page);

  // Moving into Applied dates the Application and adds a timeline line.
  await page.getByRole("button", { name: "Applied", exact: true }).click();
  await expect(page.getByRole("button", { name: "Applied", exact: true })).toHaveAttribute("aria-current", "step");
  await expect(page.getByText("Moved to Applied")).toBeVisible();
  await expect(page.getByText(/^Applied .*\d{4}$/)).toBeVisible();

  // Editing the company follows the automatic title; typing a title of your own stops that.
  await page.getByLabel("Company").fill(`Beta ${stamp}`);
  await page.getByRole("button", { name: "Save", exact: true }).click();
  await expect(page.getByRole("heading", { name: `Engineer at Beta ${stamp}`, level: 1 })).toBeVisible();
  await page.getByLabel("Title").fill(`My pick ${stamp}`);
  await page.getByRole("button", { name: "Save", exact: true }).click();
  await expect(page.getByRole("heading", { name: `My pick ${stamp}`, level: 1 })).toBeVisible();
  await page.getByLabel("Company").fill(`Gamma ${stamp}`);
  await page.getByRole("button", { name: "Save", exact: true }).click();
  await expect(page.getByLabel("Company")).toHaveValue(`Gamma ${stamp}`);
  await expect(page.getByRole("heading", { name: `My pick ${stamp}`, level: 1 })).toBeVisible();
});

test("an Application closes with a reason, takes notes, and a follow-up is back-dated", async ({ page }) => {
  await signIn(page);
  const stamp = Date.now();
  await newApplication(page, `Delta ${stamp}`, "Analyst");
  await expect(page.locator("#posting-text")).toBeVisible();

  // Closing asks why first; cancelling changes nothing.
  await page.getByRole("button", { name: "Closed", exact: true }).click();
  await expect(page.getByLabel("Why did it close?")).toBeVisible();
  await expectNoViolations(page);
  await page.getByRole("button", { name: "Cancel", exact: true }).click();
  await expect(page.getByRole("button", { name: "Saved", exact: true })).toHaveAttribute("aria-current", "step");
  await page.getByRole("button", { name: "Closed", exact: true }).click();
  await page.getByLabel("Why did it close?").selectOption("WITHDREW");
  await page.getByRole("button", { name: "Close Application" }).click();
  await expect(page.getByRole("button", { name: "Closed", exact: true })).toHaveAttribute("aria-current", "step");
  await expect(page.getByText("Closed: Withdrew")).toBeVisible();

  // A note, then an edit of it, then a follow-up dated in the past that sorts before today's entries.
  await page.getByLabel("Add to the timeline").fill("Spoke to the recruiter");
  await page.getByRole("button", { name: "Add note" }).click();
  await expect(page.getByText("Spoke to the recruiter")).toBeVisible();
  await page.getByRole("button", { name: /^Edit: .* Spoke to the recruiter$/ }).click();
  await page.getByLabel("Note", { exact: true }).fill("Spoke to the recruiter twice");
  await page.getByRole("button", { name: "Save entry" }).click();
  await expect(page.getByText("Spoke to the recruiter twice")).toBeVisible();

  await page.getByLabel("Date", { exact: true }).last().fill("2020-01-15");
  await page.getByRole("button", { name: "I followed up" }).click();
  const lines = page.getByRole("list").filter({ hasText: "Moved to Closed" }).getByRole("listitem");
  await expect(lines.first()).toContainText("Jan 15, 2020");
  await expect(lines.first()).toContainText("I followed up");
  await expectNoViolations(page);

  // A note can go; a Stage entry has no Delete.
  await page.getByRole("button", { name: /^Delete: .* Spoke to the recruiter twice$/ }).click();
  await expect(page.getByText("Spoke to the recruiter twice")).toHaveCount(0);
  await expect(page.getByRole("button", { name: /^Delete: .* Moved to/ })).toHaveCount(0);
});

test.describe("a User away from UTC", () => {
  test.use({ timezoneId: "America/Los_Angeles" });

  test("an Application takes an interview at the time typed, and one follow-up reminder", async ({ page }) => {
    await signIn(page);
    const stamp = Date.now();
    await newApplication(page, `Echo ${stamp}`, "Tester");
    await expect(page.locator("#posting-text")).toBeVisible();

    // The time typed comes back as typed, though it is stored as an instant on the next UTC day.
    await page.getByRole("button", { name: "Add interview" }).click();
    await page.getByLabel("Interview time").fill("2030-03-05T17:30");
    await page.getByLabel("Type").selectOption("VIDEO");
    await page.getByLabel("Interview notes").fill("With the team");
    await expectNoViolations(page);
    await page.getByRole("button", { name: "Save interview" }).click();
    await expect(page.getByText("Mar 5, 2030, 5:30 PM").first()).toBeVisible();
    await expect(page.getByText("Interview (Video): With the team")).toBeVisible();

    await page.getByRole("button", { name: /^Edit interview/ }).click();
    await page.getByLabel("Interview time").fill("2030-03-06T09:00");
    await page.getByRole("button", { name: "Save interview" }).click();
    await expect(page.getByText("Mar 6, 2030, 9:00 AM").first()).toBeVisible();
    // The Next step names the interview in the User's timezone, which the browser told the server about.
    await expect(page.getByText("Interview Mar 6, 09:00", { exact: true })).toBeVisible();

    // The reminder is set with a date alone, then a time, then cleared; "I followed up" would clear it too.
    await page.getByLabel("Reminder date").fill("2030-03-10");
    await page.getByRole("button", { name: "Set reminder" }).click();
    await expect(page.getByText("Follow up on Mar 10, 2030 (09:00 unless you set a time).")).toBeVisible();
    await page.getByLabel("Time", { exact: true }).fill("14:30");
    await page.getByRole("button", { name: "Set reminder" }).click();
    await expect(page.getByText("Follow up on Mar 10, 2030 at 14:30.")).toBeVisible();
    await expectNoViolations(page);
    await page.getByRole("button", { name: "I followed up" }).click();
    await expect(page.getByText("No reminder set.")).toBeVisible();

    await page.getByRole("button", { name: /^Remove interview/ }).click();
    await expect(page.getByText("Interview (Video)")).toHaveCount(0);
  });

  test("the Calendar shows an interview on the User's own day, even near midnight, and a reminder on its day", async ({ page }) => {
    await signIn(page);
    const stamp = Date.now();
    const company = `Kilo ${stamp}`;
    await newApplication(page, company, "Tester");
    await expect(page.locator("#posting-text")).toBeVisible();
    // 23:30 in Los Angeles on 5 March is already 6 March in UTC.
    await page.getByRole("button", { name: "Add interview" }).click();
    await page.getByLabel("Interview time").fill("2030-03-05T23:30");
    await page.getByLabel("Type").selectOption("VIDEO");
    await page.getByRole("button", { name: "Save interview" }).click();
    await expect(page.getByText("Mar 5, 2030, 11:30 PM").first()).toBeVisible();
    await page.getByLabel("Reminder date").fill("2030-03-10");
    await page.getByLabel("Time", { exact: true }).fill("14:30");
    await page.getByRole("button", { name: "Set reminder" }).click();
    await expect(page.getByText("Follow up on Mar 10, 2030 at 14:30.")).toBeVisible();

    await page.goto("/career/applications?view=calendar&month=2030-03");
    const day = (date: string) => page.locator(`time[datetime="${date}"]`).locator("xpath=ancestor::li[1]");
    await expect(page.getByRole("heading", { name: "March 2030", level: 2 })).toBeVisible();
    await expect(day("2030-03-05")).toContainText("23:30 Video interview");
    await expect(day("2030-03-05")).toContainText(`Tester at ${company}`);
    await expect(day("2030-03-06")).not.toContainText("Video interview");
    await expect(day("2030-03-10")).toContainText("14:30 Follow up");
    await expectNoViolations(page);

    // The month is in the address, and Previous, Next and Today move it.
    await page.getByRole("navigation", { name: "Month" }).getByRole("link", { name: "Next month" }).click();
    await expect(page).toHaveURL(/month=2030-04/);
    await expect(page.getByRole("heading", { name: "April 2030", level: 2 })).toBeVisible();
    await page.getByRole("navigation", { name: "Month" }).getByRole("link", { name: "Today" }).click();
    await expect(page.getByRole("heading", { name: "March 2030", level: 2 })).toHaveCount(0);

    // An entry opens its Application.
    await page.goto("/career/applications?view=calendar&month=2030-03");
    await day("2030-03-05").getByRole("link", { name: new RegExp(`Video interview.*${company}`) }).click();
    await expect(page.getByRole("heading", { name: `Tester at ${company}`, level: 1 })).toBeVisible();

    // On a phone it is one week at a time.
    await page.setViewportSize({ width: 375, height: 812 });
    await page.goto("/career/applications?view=calendar&week=2030-03-04");
    await expect(page.getByRole("heading", { name: /Mar 4 to Mar 10, 2030/ })).toBeVisible();
    await expect(day("2030-03-05")).toContainText("23:30 Video interview");
    await expect(day("2030-03-12")).toBeHidden();
    await expectNoViolations(page);
    await page.getByRole("navigation", { name: "Week" }).getByRole("link", { name: "Next week" }).click();
    await expect(page.getByRole("heading", { name: /Mar 11 to Mar 17, 2030/ })).toBeVisible();
  });
});

test("the Applications list is grouped by Stage with a Needs you filter, and the page shows its Next step", async ({ page }) => {
  await signIn(page);
  const stamp = Date.now();
  const company = `Foxtrot ${stamp}`;
  await newApplication(page, company, "Planner");

  // A new Application is Saved, so it needs applying; the page says so.
  await expect(page.locator("#posting-text")).toBeVisible();
  const card = page.getByRole("region", { name: "Next step" });
  await expect(card).toContainText("Apply");
  await expect(card).toContainText("Needs you now.");
  await expectNoViolations(page);

  await page.goto("/career/applications?view=list");
  const row = page.getByRole("link", { name: new RegExp(`Planner at ${company}`) });
  await expect(page.getByRole("heading", { name: "Saved", level: 2 })).toBeVisible();
  await expect(row).toContainText("Needs you: Apply");
  await page.getByRole("navigation", { name: "Show" }).getByRole("link", { name: "Needs you" }).click();
  await expect(page).toHaveURL(/needs=1/);
  await expect(page.getByRole("navigation", { name: "Show" }).getByRole("link", { name: "Needs you" })).toHaveAttribute("aria-current", "page");
  await expect(row).toBeVisible();
  await expectNoViolations(page);

  // Applied a moment ago, it only waits, so Needs you drops it while All keeps it under Applied.
  await row.click();
  await page.getByRole("button", { name: "Applied", exact: true }).click();
  await expect(page.getByRole("region", { name: "Next step" })).toContainText("Waiting");
  await page.goto("/career/applications?needs=1");
  await expect(page.getByRole("link", { name: new RegExp(`Planner at ${company}`) })).toHaveCount(0);
  await page.goto("/career/applications?view=list");
  await expect(page.getByRole("link", { name: new RegExp(`Planner at ${company}`) })).toContainText("Waiting");
});

test("several Applications are selected with a range and moved, tagged and trashed together", async ({ page }) => {
  await signIn(page);
  const stamp = Date.now();
  const names = [1, 2, 3].map((n) => `Golf${n} ${stamp}`);
  for (const company of names) await newApplication(page, company, "Dev");
  await page.goto("/career/applications?view=list");
  const box = (n: number) => page.getByRole("checkbox", { name: `Select Dev at ${names[n - 1]}` });
  const bar = page.getByRole("region", { name: "Bulk actions" });

  // A click, then Shift-click at the other end, selects everything between; the heading's box does the whole group.
  await box(3).click();
  await box(1).click({ modifiers: ["Shift"] });
  await expect(box(2)).toBeChecked();
  await expect(bar).toContainText(/\d+ selected/);
  await expectNoViolations(page);
  await bar.getByRole("button", { name: "Clear selection" }).click();
  await expect(bar).toHaveCount(0);
  await page.getByRole("checkbox", { name: "Select all in Saved" }).click();
  await expect(box(1)).toBeChecked();
  await bar.getByRole("button", { name: "Clear selection" }).click();

  // Move three at once: each gets a timeline entry and they land under Applied, waiting.
  for (const n of [1, 2, 3]) await box(n).click();
  await bar.getByLabel("Move to").selectOption("APPLIED");
  await bar.getByRole("button", { name: "Move", exact: true }).click();
  await expect(page.getByText("Moved 3 Applications")).toBeVisible();
  await expect(bar).toHaveCount(0);
  await expect(page.getByRole("link", { name: new RegExp(`Dev at ${names[0]}`) })).toContainText("Waiting");

  // Tag two, then take the Tag off again.
  await box(1).click();
  await box(2).click();
  await bar.getByLabel("Tag", { exact: true }).fill(`bulk${stamp}`);
  await bar.getByRole("button", { name: "Add Tag" }).click();
  await expect(page.getByText("Tagged 2 Applications")).toBeVisible();
  // Each action clears what it worked on, so the same two are picked again.
  await box(1).click();
  await box(2).click();
  await bar.getByLabel("Remove").selectOption({ label: `bulk${stamp}` });
  await bar.getByRole("button", { name: "Remove Tag" }).click();
  await expect(page.getByText("Untagged 2 Applications")).toBeVisible();

  // Closing asks for one reason for everyone selected.
  await box(1).click();
  await box(2).click();
  await bar.getByLabel("Move to").selectOption("CLOSED");
  await bar.getByLabel("Why did they close?").selectOption("WITHDREW");
  await bar.getByRole("button", { name: "Move", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Closed", level: 2 })).toBeVisible();

  // Trash one, then Undo from the toast.
  await box(3).click();
  await bar.getByRole("button", { name: "Move to Trash" }).click();
  await expect(page.getByText("Moved 1 Application to the Trash")).toBeVisible();
  await expect(box(3)).toHaveCount(0);
  await page.getByRole("button", { name: "Undo" }).click();
  await expect(box(3)).toBeVisible();
});

test("the Board moves a card by drag or menu, Undo sends nothing, and a move made elsewhere wins", async ({ page }) => {
  test.setTimeout(120_000); // five waits for an Undo toast to close
  await signIn(page);
  const stamp = Date.now();
  const names = ["Hotel", "India", "Juliet"].map((n) => `${n} ${stamp}`);
  for (const company of names) await newApplication(page, company, "Dev");
  await page.goto("/career/applications?view=board");
  const column = (stage: string) => page.getByRole("region", { name: new RegExp(`^${stage}`) });
  const card = (n: number, stage: string) => column(stage).getByRole("listitem").filter({ hasText: names[n] });
  await expect(card(0, "Saved")).toBeVisible();
  await expect(card(0, "Saved")).toContainText("Today");
  await expectNoViolations(page);

  // A mouse drag shows the move at once; Undo before the toast closes means nothing is ever sent.
  const from = (await card(0, "Saved").boundingBox())!;
  const to = (await column("Applied").boundingBox())!;
  await page.mouse.move(from.x + 8, from.y + 8);
  await page.mouse.down();
  await page.mouse.move(to.x + 40, to.y + 60, { steps: 12 });
  await page.mouse.up();
  await expect(card(0, "Applied")).toBeVisible();
  await page.getByRole("button", { name: "Undo" }).click();
  await expect(card(0, "Saved")).toBeVisible();
  await page.waitForTimeout(6000);
  await page.reload();
  await expect(card(0, "Saved")).toBeVisible();

  // The keyboard moves a card with its menu; left alone, the write goes when the toast closes.
  await card(0, "Saved").getByRole("button", { name: /^Actions for Dev, / }).press("Enter");
  await page.getByRole("menuitem", { name: "Applied" }).press("Enter");
  await expect(card(0, "Applied")).toBeVisible();
  await expect(page.getByText(/^Moved Dev, .* to Applied$/)).toBeHidden({ timeout: 15000 });
  await page.reload();
  await expect(card(0, "Applied")).toBeVisible();
  await expect(card(0, "Applied")).toContainText("Waiting");

  // Closing asks why in a Dialog: Cancel leaves the card, Close Application moves it.
  await card(2, "Saved").getByRole("button", { name: /^Actions for Dev, / }).click();
  await page.getByRole("menuitem", { name: "Closed" }).click();
  await page.getByRole("button", { name: "Cancel" }).click();
  await expect(card(2, "Saved")).toBeVisible();
  await card(2, "Saved").getByRole("button", { name: /^Actions for Dev, / }).click();
  await page.getByRole("menuitem", { name: "Closed" }).click();
  await page.getByLabel(`Why did Dev, ${names[2]} close?`).selectOption("WITHDREW");
  await expectNoViolations(page);
  await page.getByRole("button", { name: "Close Application" }).click();
  await expect(column("Closed")).toContainText("Closed · 1");
  await expect(page.getByText(/^Moved Dev, .* to Closed$/)).toBeHidden({ timeout: 15000 });
  await page.reload();
  await column("Closed").getByRole("button").click();
  await expect(card(2, "Closed")).toContainText("Withdrew");

  // Moved elsewhere meanwhile: that move wins, the card snaps to where it is and a message says so.
  const href = await card(0, "Applied").getByRole("link").getAttribute("href");
  const other = await page.context().newPage();
  await other.goto(href!);
  await other.getByRole("button", { name: "Interview", exact: true }).click();
  await expect(other.getByRole("button", { name: "Interview", exact: true })).toHaveAttribute("aria-current", "step");
  await other.close();
  await card(0, "Applied").getByRole("button", { name: /^Actions for Dev, / }).click();
  await page.getByRole("menuitem", { name: "Screening" }).click();
  await expect(card(0, "Screening")).toBeVisible();
  await expect(page.getByText(/was moved somewhere else/)).toBeVisible({ timeout: 15000 });
  await expect(card(0, "Interview")).toBeVisible();
  await expect(card(0, "Screening")).toHaveCount(0);
});

test("the Board searches, adds into a Stage from its column, and folds Closed", async ({ page }) => {
  await signIn(page);
  const stamp = Date.now();
  await newApplication(page, `Kilo ${stamp}`, "Dev");
  await newApplication(page, `Lima ${stamp}`, "Dev");
  await page.goto("/career/applications?view=board");
  const column = (stage: string) => page.getByRole("region", { name: new RegExp(`^${stage}`) });
  await expect(column("Saved").getByRole("listitem").filter({ hasText: `Kilo ${stamp}` })).toBeVisible();

  // Search narrows the cards and is kept in the address.
  await page.getByLabel("Search company or role").fill(`Lima ${stamp}`);
  await expect(column("Saved").getByRole("listitem").filter({ hasText: `Kilo ${stamp}` })).toHaveCount(0);
  await expect(page).toHaveURL(/q=Lima/);
  await page.reload();
  await expect(page.getByLabel("Search company or role")).toHaveValue(`Lima ${stamp}`);
  await page.getByLabel("Search company or role").fill("");

  // + on a column adds an Application that starts in that Stage.
  await page.getByRole("button", { name: "Add to Applied" }).click();
  const dialog = page.getByRole("dialog", { name: "New Application" });
  await dialog.getByLabel("Company").fill(`Mike ${stamp}`);
  await dialog.getByLabel("Role").fill("Dev");
  await dialog.getByLabel("Posting", { exact: true }).fill("We are hiring.");
  await dialog.getByRole("button", { name: "Add Application" }).click();
  await expect(page).toHaveURL(/\/career\/applications\/[0-9a-f-]+$/);
  await page.goto("/career/applications?view=board");
  await expect(column("Applied").getByRole("listitem").filter({ hasText: `Mike ${stamp}` })).toBeVisible();
  await expect(page.getByRole("button", { name: "Add to Closed" })).toHaveCount(0);

  // Closed starts folded and opens on a click.
  await expect(column("Closed").getByRole("button", { name: /^Closed/ })).toBeVisible();
  await column("Closed").getByRole("button", { name: /^Closed/ }).click();
  await expect(column("Closed").getByRole("button", { name: "Hide" })).toBeVisible();
  await expectNoViolations(page);
});

test("an Application sits in a Folder, takes a Tag shown on its row, and goes to the Trash and back", async ({ page }) => {
  test.slow();
  await signIn(page);
  const stamp = Date.now();
  const company = `Lima ${stamp}`;
  const title = `Dev at ${company}`;
  const tagName = `app-probe-${stamp}`;
  const folderName = `App folder ${stamp}`;
  await page.goto("/items");
  await page.getByRole("button", { name: "New Folder" }).click();
  await page.getByLabel("Folder name").fill(folderName);
  await page.getByRole("button", { name: "Create Folder" }).click();
  await newApplication(page, company, "Dev");
  await expect(page.locator("#posting-text")).toBeVisible();

  // The Details panel moves it into a Folder and tags it; the breadcrumb follows.
  const details = page.getByRole("complementary", { name: "Details" });
  await chooseFolder(page, details, "Folder", folderName);
  await expect(page.getByRole("navigation", { name: "Breadcrumb" }).getByRole("link", { name: folderName })).toBeVisible();
  await page.getByRole("button", { name: "Tag", exact: true }).click();
  await page.getByPlaceholder("Find or create a Tag").fill(tagName);
  await page.getByRole("option", { name: `Create “${tagName}”` }).click();
  await expect(page.getByRole("list", { name: "Tags" }).getByRole("link", { name: tagName })).toBeVisible();
  await expectNoViolations(page);

  // The Folder lists it and opens its Career page; the Applications list shows the Tag on its row.
  await page.getByRole("navigation", { name: "Breadcrumb" }).getByRole("link", { name: folderName }).click();
  await page.getByRole("main").getByRole("link", { name: title }).click();
  await expect(page.getByRole("heading", { name: title, level: 1 })).toBeVisible();
  await page.goto("/career/applications?view=list");
  await expect(page.getByRole("link", { name: new RegExp(title) })).toContainText(tagName);

  // Move to Trash from its page; the Trash lists it and Restore brings it back with its Folder.
  await page.getByRole("link", { name: new RegExp(title) }).click();
  await page.getByRole("button", { name: "Move to Trash" }).click();
  await page.getByRole("alertdialog").getByRole("button", { name: "Move to Trash" }).click();
  await expect(page).toHaveURL(/\/career\/applications$/);
  await expect(page.getByRole("link", { name: new RegExp(title) })).toHaveCount(0);
  await page.goto("/trash");
  const row = page.getByRole("row").filter({ hasText: title });
  await expect(row).toContainText("Application");
  await expectNoViolations(page);
  await row.getByRole("button", { name: `Restore ${title}` }).click();
  await expect(page.getByText(`Restored "${title}"`)).toBeVisible();
  await page.goto("/career/applications?view=list");
  await expect(page.getByRole("link", { name: new RegExp(title) })).toBeVisible();

  // Tidy up: trash it for good, then the Folder and the Tag.
  await page.getByRole("link", { name: new RegExp(title) }).click();
  await page.getByRole("button", { name: "Move to Trash" }).click();
  await page.getByRole("alertdialog").getByRole("button", { name: "Move to Trash" }).click();
  await page.goto("/trash");
  await row.getByRole("button", { name: `Delete forever: ${title}` }).click();
  await page.getByRole("alertdialog").getByRole("button", { name: "Delete forever" }).click();
  await expect(page.getByText(`Deleted "${title}" for good`)).toBeVisible();
  await page.goto("/items");
  await page.getByRole("main").getByRole("link", { name: folderName }).click();
  await trashFolder(page, folderName);
  await page.goto("/tags");
  await page.getByRole("main").getByRole("link", { name: tagName }).click();
  await deleteTag(page, tagName);
});
