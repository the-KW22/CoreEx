import { createServer } from "node:http";

import { expect, test } from "@playwright/test";

import { expectNoViolations, expectSaved, newApplication, newNote, signIn, trashRows } from "./helpers";

test("Insights count what was applied to in a range, using back-dated entries", async ({ page }) => {
  await signIn(page);
  const stamp = Date.now();
  const company = `Mike ${stamp}`;
  // A day of its own for each run, so the figures do not include what earlier runs left behind.
  const iso = (offset: number) => new Date(Date.UTC(1990, 0, 1 + (stamp % 9000) + offset)).toISOString().slice(0, 10);
  const applied = iso(0);
  await newApplication(page, company, "Analyst");
  await expect(page.locator("#posting-text")).toBeVisible();
  await page.getByLabel("Moved on").fill(applied);
  await page.getByRole("button", { name: "Applied", exact: true }).click();
  await expect(page.getByText(/^Applied /)).toBeVisible();
  await page.getByLabel("Date", { exact: true }).last().fill(iso(3));
  await page.getByRole("button", { name: "They replied" }).click();
  await expect(page.getByText("They replied").first()).toBeVisible();

  await page.goto(`/career/applications?view=insights&from=${applied}&to=${applied}`);
  const tile = (name: string) => page.getByRole("region", { name });
  await expect(tile("Applied to")).toContainText("1");
  await expect(tile("Reply rate")).toContainText("100%");
  await expect(tile("Reply rate")).toContainText("1 of 1 had a reply");
  await expect(tile("Median time to first reply")).toContainText("3 days");
  const funnel = page.getByRole("region", { name: "How far they got" });
  await expect(funnel.getByRole("listitem").filter({ hasText: "Applied" })).toContainText("1");
  await expect(funnel.getByRole("listitem").filter({ hasText: "Screening" })).toContainText("0");
  await expectNoViolations(page);

  // A range with nothing in it says so, and Clear dates brings the rest back.
  await page.getByLabel("From", { exact: true }).fill(iso(10));
  await page.getByLabel("To", { exact: true }).fill(iso(11));
  await page.getByRole("button", { name: "Show" }).click();
  await expect(page.getByText("No Applications were applied to in these dates.")).toBeVisible();
  await page.getByRole("link", { name: "Clear dates" }).click();
  await expect(tile("Applied to")).toBeVisible();
});

test("a Note's mention of an Application becomes a Backlink, and Search finds the Application by its posting", async ({ page }) => {
  test.setTimeout(90_000);
  await signIn(page);
  const stamp = Date.now();
  const company = `Nova${stamp}`;
  const title = `Dev at ${company}`;
  const word = `zebrawrangler${stamp}`;
  await page.goto("/career/applications");
  await page.getByRole("button", { name: "New Application" }).click();
  const dialog = page.getByRole("dialog", { name: "New Application" });
  await dialog.getByLabel("Company").fill(company);
  await dialog.getByLabel("Role").fill("Dev");
  await dialog.getByLabel("Posting", { exact: true }).fill(`We need a ${word} who loves spreadsheets`);
  await dialog.getByRole("button", { name: "Add Application" }).click();
  await expect(page.getByRole("heading", { name: title, level: 1 })).toBeVisible();

  // A Note that only names the Application, then Link it from the Application's page.
  const noteTitle = `Nova note ${stamp}`;
  await newNote(page, noteTitle);
  await page.getByRole("textbox", { name: "Note content" }).click();
  await page.keyboard.press("Control+End");
  await page.keyboard.type(`Phone screen for ${title} went well`);
  await expectSaved(page);
  await page.goto("/career/applications?view=list");
  await page.getByRole("link", { name: new RegExp(title) }).click();
  const section = page.getByRole("region", { name: /Mentioned without a Link/ });
  await expect(section.getByRole("link", { name: noteTitle })).toBeVisible();
  await section.getByRole("button", { name: `Link it in ${noteTitle}` }).click();
  await expect(page.getByRole("region", { name: "Backlinks" }).getByRole("link", { name: noteTitle })).toBeVisible();
  await expectNoViolations(page);

  // Search finds it by a word of the posting, and the type filter narrows to Applications.
  await page.goto(`/search?q=${word}`);
  await expect(page.getByRole("link", { name: new RegExp(title) })).toBeVisible();
  await page.goto(`/search?q=${word}&type=NOTE`);
  await expect(page.getByRole("link", { name: new RegExp(title) })).toHaveCount(0);
  await page.goto(`/search?q=${word}&type=APPLICATION`);
  await expect(page.getByRole("link", { name: new RegExp(title) })).toBeVisible();
  await expectNoViolations(page);

  // The Graph has it as a node.
  await page.goto("/graph?type=APPLICATION");
  await expect(page.getByRole("link", { name: new RegExp(`^${title}, Application`) })).toBeVisible();

  await page.goto("/items");
  await trashRows(page, [noteTitle]);
});

test("the PDFs sent for an Application are uploaded with a label, downloaded and detached, and the Asset stays", async ({ page }) => {
  test.setTimeout(90_000);
  await signIn(page);
  const stamp = Date.now();
  const company = `November ${stamp}`;
  const file = `cv-${stamp}.pdf`;
  const letter = `letter-${stamp}.pdf`;
  const pdf = (text: string) => ({ name: "", mimeType: "application/pdf", buffer: Buffer.from(`%PDF-1.4
${text}
%%EOF`) });
  await newApplication(page, company, "Dev");
  await expect(page.locator("#posting-text")).toBeVisible();
  const docs = page.getByRole("region", { name: "PDFs you sent" });
  await expect(docs).toContainText("Nothing attached yet.");

  // The label is chosen first; the file goes through the usual upload and is attached.
  await page.getByLabel("PDF file").setInputFiles({ ...pdf("resume"), name: file });
  await expect(docs.getByRole("link", { name: file })).toBeVisible();
  await expect(docs.getByRole("listitem").filter({ hasText: file })).toContainText("Resume");
  await docs.getByLabel("This PDF is a").selectOption("COVER_LETTER");
  await page.getByLabel("PDF file").setInputFiles({ ...pdf("cover"), name: letter });
  await expect(docs.getByRole("listitem").filter({ hasText: letter })).toContainText("Cover letter");
  await expectNoViolations(page);

  // Download gives the file; the Asset is in Assets too.
  const download = page.waitForEvent("download");
  await docs.getByRole("button", { name: `Download ${file}` }).click();
  expect((await download).suggestedFilename()).toBe(file);
  await page.goto("/assets");
  await expect(page.getByRole("link", { name: file }).first()).toBeVisible();

  // Detach takes it off the Application; the Asset stays.
  await page.goBack();
  await docs.getByRole("button", { name: `Detach ${file}` }).click();
  await expect(docs.getByRole("link", { name: file })).toHaveCount(0);
  await expect(docs.getByRole("link", { name: letter })).toBeVisible();
  await page.goto("/assets");
  await expect(page.getByRole("link", { name: file }).first()).toBeVisible();
});

test("an Application is added from a link: the page is read, typed fields are kept, and the link is stored", async ({ page }) => {
  test.setTimeout(90_000);
  const stamp = Date.now();
  const company = `Oscar ${stamp}`;
  // A fake posting page on this machine. The API reads it only when it was started with
  // COREEX_POSTINGS_ALLOW_PRIVATE_HOSTS=true (it refuses every private address otherwise, which its own tests prove).
  const posting = {
    "@context": "https://schema.org",
    "@type": "JobPosting",
    title: "Staff Engineer",
    hiringOrganization: { "@type": "Organization", name: company },
    jobLocation: { address: { addressLocality: "Lisbon", addressCountry: "PT" } },
    description: "<p>You will run the <b>platform</b>.</p><ul><li>Kubernetes</li></ul>",
  };
  const server = createServer((_, response) => {
    response.writeHead(200, { "Content-Type": "text/html; charset=utf-8" });
    response.end(`<html><head><title>Jobs</title><script type="application/ld+json">${JSON.stringify(posting)}</script></head><body>menu</body></html>`);
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const address = server.address();
  const link = `http://127.0.0.1:${typeof address === "object" && address ? address.port : 0}/job?gh_jid=${stamp}`;
  try {
    await signIn(page);
    await page.goto("/career/applications");
    await page.getByRole("button", { name: "New Application" }).click();
    const dialog = page.getByRole("dialog", { name: "New Application" });
    await dialog.getByLabel("Role", { exact: true }).fill("My own role");
    await dialog.getByLabel("Link to the posting").fill(link);
    await dialog.getByRole("button", { name: "Read link" }).click();
    const outcome = dialog.getByRole("status").or(dialog.getByRole("alert"));
    await expect(outcome).toBeVisible();
    test.skip((await outcome.innerText()).includes("not a public address"), "The API was not started with COREEX_POSTINGS_ALLOW_PRIVATE_HOSTS=true");

    // What was empty is filled; what was typed stays.
    await expect(outcome).toContainText("Filled in Company, Location, Posting.");
    await expect(dialog.getByLabel("Company")).toHaveValue(company);
    await expect(dialog.getByLabel("Role", { exact: true })).toHaveValue("My own role");
    await expect(dialog.getByLabel("Location")).toHaveValue("Lisbon, PT");
    // A label that wraps a filled-in textarea takes the text into its name, so this one is found by name instead.
    await expect(dialog.locator('textarea[name="postingText"]')).toHaveValue(/You will run the platform\.\s+- Kubernetes/);
    await expectNoViolations(page);
    await dialog.getByRole("button", { name: "Add Application" }).click();

    await expect(page.getByRole("heading", { name: `My own role at ${company}`, level: 1 })).toBeVisible();
    await expect(page.getByLabel("Posting link")).toHaveValue(link);
    await expect(page.getByLabel("Location", { exact: true })).toHaveValue("Lisbon, PT");
    await expect(page.locator("#posting-text")).toHaveValue(/Kubernetes/);
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
});

test("the same posting is refused with a pointer to the first, and a company that never answered is remembered", async ({ page }) => {
  test.setTimeout(90_000);
  await signIn(page);
  const stamp = Date.now();
  const company = `Papa ${stamp}`;
  const link = `https://jobs.example.com/p/${stamp}?utm_source=a&gh_jid=${stamp}`;
  const add = async (name: string, url: string, ending: "open" | "refused") => {
    await page.goto("/career/applications");
    await page.getByRole("button", { name: "New Application" }).click();
    const dialog = page.getByRole("dialog", { name: "New Application" });
    await dialog.getByLabel("Link to the posting").fill(url);
    await dialog.getByLabel("Company").fill(name);
    await dialog.getByLabel("Role", { exact: true }).fill("Dev");
    await dialog.getByRole("button", { name: "Add Application" }).click();
    if (ending === "open") await expect(page).toHaveURL(/\/career\/applications\/[0-9a-f-]{36}$/);
    return dialog;
  };

  // The first goes in and is closed with no response.
  await add(company, link, "open");
  await page.getByRole("button", { name: "Closed", exact: true }).click();
  await page.getByLabel("Why did it close?").selectOption("NO_RESPONSE");
  await page.getByRole("button", { name: "Close Application" }).click();
  await expect(page.getByText("Closed: No response")).toBeVisible();

  // The same job by another link (www, a slash, other tracking) is refused, and the message points to the first.
  const dialog = await add(`Other ${stamp}`, `https://www.jobs.example.com/p/${stamp}/?gh_jid=${stamp}&utm_medium=b`, "refused");
  await expect(dialog.getByRole("alert")).toContainText("That posting is already tracked.");
  await expect(dialog.getByRole("alert").getByRole("link", { name: `Dev at ${company}` })).toBeVisible();
  await expectNoViolations(page);

  // The company is known by any case and spacing; the notice shows in the dialog and on the new page.
  await page.goto("/career/applications");
  await page.getByRole("button", { name: "New Application" }).click();
  const second = page.getByRole("dialog", { name: "New Application" });
  await second.getByLabel("Company").fill(`  papa   ${stamp} `);
  await second.getByLabel("Role", { exact: true }).fill("Lead");
  await expect(second.getByRole("note")).toContainText("before and never heard back");
  await expect(second.getByRole("note").getByRole("link", { name: `Dev at ${company}` })).toBeVisible();
  await second.getByRole("button", { name: "Add Application" }).click();
  await expect(page.getByRole("heading", { name: `Lead at papa   ${stamp}`.replace(/\s+/g, " "), level: 1 })).toBeVisible();
  await expect(page.getByRole("note")).toContainText("You applied to");
  await expect(page.getByRole("note").getByRole("link", { name: `Dev at ${company}` })).toBeVisible();
  await expectNoViolations(page);
});

test("Fill with AI says what it sends, fills only empty fields, and leaves typed text alone", async ({ page }) => {
  test.setTimeout(90_000);
  const stamp = Date.now();
  await signIn(page);
  await page.goto("/career/applications");
  await page.getByRole("button", { name: "New Application" }).click();
  const dialog = page.getByRole("dialog", { name: "New Application" });
  const button = dialog.getByRole("button", { name: "Fill with AI" });

  // Without an AI key the dialog says the feature is coming soon, with no error; this run needs the fake provider.
  test.skip(await dialog.getByText("Fill with AI is coming soon").isVisible(), "The API was not started with COREEX_AI_PROVIDER=fake");

  // Nothing to read yet, so the button waits; the line above it says where the text goes.
  await expect(button).toBeDisabled();
  await expect(dialog.getByText(/sends the posting text above to Claude, made by Anthropic/)).toBeVisible();
  await expectNoViolations(page);

  // The API answers with fixed fields when started with COREEX_AI_PROVIDER=fake; without a key it says AI is off.
  await dialog.getByLabel("Role", { exact: true }).fill(`My own role ${stamp}`);
  await dialog.locator('textarea[name="postingText"]').fill(`Platform Engineer ${stamp}\nWe run the platform.`);
  await button.click();
  const outcome = dialog.getByRole("status").or(dialog.getByRole("alert"));
  await expect(outcome).toBeVisible();
  test.skip((await outcome.innerText()).includes("not switched on"), "The API was not started with COREEX_AI_PROVIDER=fake");

  await expect(outcome).toContainText("The AI filled in Company, Location.");
  await expect(dialog.getByLabel("Company")).toHaveValue("Fake Company");
  await expect(dialog.getByLabel("Role", { exact: true })).toHaveValue(`My own role ${stamp}`);
  await expect(dialog.getByLabel("Location")).toHaveValue("Fake City");
  await expect(dialog.locator('textarea[name="postingText"]')).toHaveValue(new RegExp(`^Platform Engineer ${stamp}`));
  await expectNoViolations(page);

  await dialog.getByRole("button", { name: "Add Application" }).click();
  await expect(page.getByRole("heading", { name: `My own role ${stamp} at Fake Company`, level: 1 })).toBeVisible();
});

test("Career opens from the rail with its panel and the Applications list, and New Application lands on the new page", async ({ page }) => {
  await signIn(page);
  const stamp = Date.now();
  await page.goto("/items");

  // The rail entry opens Career, which lands on Applications, and the entry shows as the current page.
  // On a Knowledge Base page the rail shows its panel, so Back brings the module list first.
  await page.getByRole("navigation", { name: "Main" }).getByRole("button", { name: "Back to the menu" }).click();
  await page.getByRole("navigation", { name: "Main" }).getByRole("link", { name: "Career" }).click();
  await expect(page).toHaveURL(/\/career\/applications$/);
  await expect(page.getByRole("heading", { name: "Applications", level: 1 })).toBeVisible();
  await expect(page.getByRole("navigation", { name: "Main" }).getByRole("link", { name: "Career" })).toHaveAttribute("aria-current", "page");
  const panel = page.getByRole("navigation", { name: "Career" });
  await expect(panel.getByRole("link", { name: "Applications" })).toHaveAttribute("aria-current", "page");
  // Today and Offers are hidden (#367): Applications, CV, Resumes, Cover Letters and Knowledge remain.
  await expect(panel.getByRole("link")).toHaveCount(5);
  await expectNoViolations(page);

  // A new Application lands on its page, keeps the Career panel, and is listed when you go back.
  await newApplication(page, `List ${stamp}`, "Designer");
  await expect(page.getByRole("navigation", { name: "Career" })).toBeVisible();
  await page.getByRole("navigation", { name: "Career" }).getByRole("link", { name: "Applications" }).click();
  // The Board opens first, where a card shows the role and the company apart.
  await expect(page.getByRole("listitem").filter({ hasText: `List ${stamp}` })).toBeVisible();

  // Other modules do not get the panel.
  await page.goto("/trash");
  await expect(page.getByRole("navigation", { name: "Career" })).toHaveCount(0);
});
