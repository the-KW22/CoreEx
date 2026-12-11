import { readFile } from "node:fs/promises";

import { expect, test } from "@playwright/test";

import { MCP_TOOLS } from "../lib/mcp/mcp-tools";

import { email, expectNoViolations, expectSaved, newNote, password, signIn } from "./helpers";

test("an Invite is created, its link copied, and revoked after a confirm", async ({ page, context }) => {
  await context.grantPermissions(["clipboard-read", "clipboard-write"]);
  await signIn(page);
  const invited = `invite-${Date.now()}@example.com`;
  await page.goto("/admin");
  await page.getByLabel("Email to invite").fill(invited);
  await page.getByRole("button", { name: "Create Invite" }).click();

  const row = page.getByRole("row").filter({ hasText: invited });
  await expect(row).toContainText("Pending");
  await row.getByRole("button", { name: `Copy sign-up link for ${invited}` }).click();
  await expect(page.getByText(`Copied the sign-up link for ${invited}`)).toBeVisible();
  const link = await page.evaluate(() => navigator.clipboard.readText());
  expect(link).toContain(`/login?email=${encodeURIComponent(invited)}`);

  // Cancel keeps it pending; the confirm revokes it, and a revoked Invite has no actions.
  await row.getByRole("button", { name: `Revoke the Invite for ${invited}` }).click();
  await page.getByRole("alertdialog").getByRole("button", { name: "Cancel" }).click();
  await expect(row).toContainText("Pending");
  await row.getByRole("button", { name: `Revoke the Invite for ${invited}` }).click();
  await page.getByRole("alertdialog").getByRole("button", { name: "Revoke" }).click();
  await expect(row).toContainText("Revoked");
  await expect(row.getByRole("button")).toHaveCount(0);
});

test("the MCP guide shows this server's address and the tools, and a command can be copied", async ({ page, context }) => {
  await context.grantPermissions(["clipboard-read", "clipboard-write"]);
  await signIn(page);

  // It opens from the Account menu, and has no Knowledge Base panel beside it.
  await page.getByRole("button", { name: /^Account/ }).click();
  await page.getByRole("menuitem", { name: "Connect an Agent" }).click();
  await expect(page).toHaveURL(/\/docs\/mcp$/);
  await expect(page.getByRole("heading", { level: 1, name: "MCP server" })).toBeVisible();
  await expect(page.getByRole("complementary")).toHaveCount(0);
  await expect(page.getByRole("heading", { level: 2, name: "What an Agent can do" })).toBeVisible();

  // The address is this installation's own, and every command uses a placeholder, never a real token.
  await page.goto("/docs/mcp/connect");
  const address = page.getByRole("group", { name: "CoreEx server address" });
  await expect(address).toContainText("/mcp");
  await address.getByRole("button", { name: "Copy CoreEx server address" }).click();
  expect(await page.evaluate(() => navigator.clipboard.readText())).toMatch(/^https?:\/\/.+\/mcp$/);
  await expect(page.getByRole("group", { name: "Claude Code command" })).toContainText("Bearer cx_pat_YOUR_TOKEN");
  expect(await page.getByRole("main").innerText()).not.toMatch(/cx_pat_(?!YOUR_TOKEN)/);

  // The tabs switch clients, and the arrow keys move between them.
  await page.getByRole("tab", { name: "Codex" }).click();
  await expect(page.getByRole("group", { name: "~/.codex/config.toml" })).toBeVisible();
  await page.getByRole("tab", { name: "Codex" }).press("ArrowLeft");
  await expect(page.getByRole("tab", { name: "Claude Code" })).toHaveAttribute("aria-selected", "true");
  await expectNoViolations(page);

  // Every tool is listed once, and the filter box narrows the tables by name.
  await page.goto("/docs/mcp/tools");
  await expect(page.locator("table tbody tr")).toHaveCount(MCP_TOOLS.length);
  await page.getByRole("searchbox", { name: "Filter tools by name" }).fill("trash");
  await expect(page.locator("table tbody tr")).toHaveCount(3);
  await expectNoViolations(page);

  // The sidebar's pages work.
  await page.getByRole("navigation", { name: "Docs pages" }).getByRole("link", { name: "Security" }).click();
  await expect(page).toHaveURL(/\/docs\/mcp\/security$/);
  await expect(page.getByRole("heading", { level: 1, name: "Security" })).toBeVisible();

  // And from the Access tokens page.
  await page.goto("/settings/tokens");
  await page.getByRole("link", { name: "How to connect an Agent" }).click();
  await expect(page).toHaveURL(/\/docs\/mcp$/);
});

test("an Access token is created, its secret shown once, and revoked after a confirm", async ({ page, context }) => {
  await context.grantPermissions(["clipboard-read", "clipboard-write"]);
  await signIn(page);
  const name = `agent-${Date.now()}`;
  await page.goto("/settings/tokens");
  await expect(page.getByRole("heading", { name: "Access tokens" })).toBeVisible();
  // Settings is not the Knowledge Base, so it has no panel beside the page.
  await expect(page.getByRole("complementary")).toHaveCount(0);

  await page.getByRole("button", { name: "New Access token" }).click();
  const dialog = page.getByRole("dialog", { name: "New Access token" });
  await dialog.getByLabel("Name").fill(name);
  await expectNoViolations(page);
  await dialog.getByRole("button", { name: "Create token" }).click();

  // The secret is in the dialog now, and only now.
  const secret = page.getByRole("dialog", { name: "Copy your Access token" }).getByLabel("Access token");
  await expect(secret).toHaveValue(/^cx_pat_/);
  await page.getByRole("button", { name: "Copy token" }).click();
  expect(await page.evaluate(() => navigator.clipboard.readText())).toMatch(/^cx_pat_/);
  await page.getByRole("button", { name: "Done" }).click();

  const row = page.getByRole("row").filter({ hasText: name });
  await expect(row).toContainText("Never used");
  await expect(page.getByText(/cx_pat_/)).toHaveCount(0);
  await expectNoViolations(page);

  await row.getByRole("button", { name: `Revoke ${name}` }).click();
  await page.getByRole("alertdialog").getByRole("button", { name: "Cancel" }).click();
  await expect(row).toBeVisible();
  await row.getByRole("button", { name: `Revoke ${name}` }).click();
  await page.getByRole("alertdialog").getByRole("button", { name: "Revoke" }).click();
  await expect(row).toHaveCount(0);
});

test("Export downloads a zip with the Note, and a second one inside the minute says to wait", async ({ page }) => {
  test.slow();
  await signIn(page);
  const title = `Export ${Date.now()}`;
  await newNote(page, title);
  const noteUrl = page.url();
  await page.getByRole("textbox", { name: "Note content" }).click();
  await page.keyboard.press("Control+End");
  await page.keyboard.press("Enter");
  await page.keyboard.type("exported words");
  await expectSaved(page);

  await page.getByRole("button", { name: /^Account/ }).click();
  await page.getByRole("menuitem", { name: "Export" }).click();
  await expect(page.getByRole("heading", { name: "Export", level: 1 })).toBeVisible();
  await expectNoViolations(page);

  const downloading = page.waitForEvent("download");
  await page.getByRole("link", { name: "Download everything" }).click();
  const download = await downloading;
  expect(download.suggestedFilename()).toMatch(/^coreex-export-\d{4}-\d{2}-\d{2}\.zip$/);
  const zip = await readFile(await download.path());
  // A zip starts with "PK", and its entry names are stored as plain text.
  expect(zip.subarray(0, 2).toString()).toBe("PK");
  expect(zip.includes(Buffer.from(`${title}.md`))).toBe(true);
  expect(zip.includes(Buffer.from("manifest.json"))).toBe(true);

  // Straight away again: refused, and the page says to wait.
  await page.getByRole("link", { name: "Download everything" }).click();
  await expect(page.getByRole("alert").filter({ hasText: "once a minute" })).toBeVisible();

  // Tidy up.
  await page.goto(noteUrl);
  await page.getByRole("button", { name: "Move to Trash" }).click();
  await page.getByRole("alertdialog").getByRole("button", { name: "Move to Trash" }).click();
  await expect(page).toHaveURL(/\/items$/);
});

test("the Users table shows you without Disable or Remove, and Overview has its chart", async ({ page }) => {
  await signIn(page);
  await page.goto("/admin/users");
  const me = page.getByRole("row").filter({ hasText: email });
  await expect(me).toContainText("You");
  await expect(me).toContainText("Admin");
  await expect(me.getByRole("button", { name: /^(Disable|Enable|Remove) / })).toHaveCount(0);

  await page.goto("/admin/overview");
  await expect(page.getByRole("img", { name: /used, split by User/ })).toBeVisible();
  await expect(page.getByText("Hosting limit")).toBeVisible();
});

test("an Admin disables, enables and removes another User", async ({ page, browser }) => {
  test.slow();
  await signIn(page);
  const stamp = Date.now();
  const other = `other-${stamp}@example.com`;
  await page.goto("/admin");
  await page.getByLabel("Email to invite").fill(other);
  await page.getByRole("button", { name: "Create Invite" }).click();
  await expect(page.getByRole("row").filter({ hasText: other })).toContainText("Pending");

  // The invited person signs up in their own browser.
  const guest = await browser.newContext();
  const guestPage = await guest.newPage();
  await guestPage.goto(`${page.url().split("/admin")[0]}/login?email=${encodeURIComponent(other)}`);
  await guestPage.getByLabel("Password").fill("coreex-e2e-password");
  await guestPage.getByRole("button", { name: "Create account" }).click();
  await expect(guestPage.getByRole("navigation", { name: "Main" }).or(guestPage.getByRole("button", { name: "Open the menu" }))).toBeVisible();
  await guest.close();

  await page.goto("/admin/users");
  const row = page.getByRole("row").filter({ hasText: other });
  await expect(row).toContainText("Active");

  await row.getByRole("button", { name: `Disable ${other}` }).click();
  await page.getByRole("alertdialog").getByRole("button", { name: "Disable" }).click();
  await expect(page.getByText(`Disabled ${other}`)).toBeVisible();
  await expect(row).toContainText("Disabled");

  await row.getByRole("button", { name: `Enable ${other}` }).click();
  await page.getByRole("alertdialog").getByRole("button", { name: "Enable" }).click();
  await expect(row).toContainText("Active");

  // A custom quota shows, and goes back to the default.
  await row.getByLabel(`Quota in megabytes for ${other}`).fill("7");
  await row.getByRole("button", { name: `Save the quota for ${other}` }).click();
  await expect(row).toContainText("Custom quota");
  await row.getByRole("button", { name: `Use the default quota for ${other}` }).click();
  await expect(row).toContainText("Default quota");
  await expect(row.getByLabel(`Quota in megabytes for ${other}`)).not.toHaveValue("7");

  await row.getByRole("button", { name: `Remove ${other}` }).click();
  await page.getByRole("alertdialog").getByRole("button", { name: "Remove for good" }).click();
  await expect(page.getByText(`Removed ${other}`)).toBeVisible();
  await expect(row).toHaveCount(0);
});

test("on a phone the sign-in card fits, and Enter signs in rather than sending a reset link", async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 812 });
  await page.goto("/login");
  const card = page.getByRole("main");
  await expect(card).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);

  await page.getByLabel("Email").fill(email);
  await page.getByLabel("Password").fill(password);
  await page.getByLabel("Password").press("Enter");
  await expect(page.getByRole("button", { name: "Open the menu" })).toBeVisible();
});
