import { expect, test } from "@playwright/test";

import { expectNoViolations, expectSaved, newNote, noteWithTag, openPalette, signIn } from "./helpers";

// Every screen ticket adds its screen here (docs/DESIGN.md section 10).
for (const [colorScheme, background] of [
  ["dark", "rgb(9, 9, 11)"],
  ["light", "rgb(255, 255, 255)"],
] as const) {
  test.describe(`${colorScheme} theme`, () => {
    test.use({ colorScheme });

    test("the signed-in shell has no WCAG 2.2 AA violations", async ({ page }) => {
      await signIn(page);
      await expect(page.locator("body")).toHaveCSS("background-color", background);
      await expectNoViolations(page);
    });

    test("the command palette has no WCAG 2.2 AA violations", async ({ page }) => {
      await signIn(page);
      const palette = await openPalette(page);
      await expect(palette.getByRole("option", { name: "New Note" })).toBeVisible();
      await expectNoViolations(page);
    });

    test("Home has no WCAG 2.2 AA violations", async ({ page }) => {
      await signIn(page);
      await expect(page.getByRole("heading", { name: "Welcome", level: 1 })).toBeVisible();
      // Past the loading skeleton.
      await expect(page.getByRole("status").filter({ hasText: "Loading your Home" })).toHaveCount(0);
      await expectNoViolations(page);
    });

    test("the Note screen has no WCAG 2.2 AA violations", async ({ page }) => {
      await signIn(page);
      await newNote(page, `A11y probe ${Date.now()}`);
      await expect(page.getByRole("complementary", { name: "Details" })).toBeVisible();
      await expectNoViolations(page);
      await page.getByRole("button", { name: "Move to Trash" }).click();
      await page.getByRole("alertdialog").getByRole("button", { name: "Move to Trash" }).click();
      await expect(page).toHaveURL(/\/items$/);
    });

    test("All Items has no WCAG 2.2 AA violations", async ({ page }) => {
      await signIn(page);
      await page.goto("/items");
      await expect(page.getByRole("heading", { name: "All Items", level: 1 })).toBeVisible();
      await expectNoViolations(page);
    });

    test("the Tags page, its colour picker and the delete confirm have no WCAG 2.2 AA violations", async ({ page }) => {
      await signIn(page);
      const stamp = Date.now();
      const tagName = `a11y-tag-${stamp}`;
      await noteWithTag(page, `Tag probe ${stamp}`, tagName);
      await page.goto("/tags");
      await expect(page.getByRole("heading", { name: "Tags", level: 1 })).toBeVisible();
      await expectNoViolations(page);

      await page.getByRole("button", { name: `Colour of ${tagName}` }).click();
      await expect(page.getByRole("radiogroup", { name: `Colour of ${tagName}` })).toBeVisible();
      await expectNoViolations(page);
      await page.keyboard.press("Escape");

      await page.getByRole("button", { name: `Delete ${tagName}` }).click();
      await expect(page.getByRole("alertdialog")).toBeVisible();
      await expectNoViolations(page);
      await page.getByRole("alertdialog").getByRole("button", { name: "Delete Tag" }).click();
      await expect(page.getByRole("link", { name: tagName })).toHaveCount(0);

      await page.goto("/items");
      await page.getByRole("button", { name: `Move Tag probe ${stamp} to the Trash` }).click();
      await page.getByRole("alertdialog").getByRole("button", { name: "Move to Trash" }).click();
    });

    test("the Trash and Search pages have no WCAG 2.2 AA violations", async ({ page }) => {
      await signIn(page);
      const word = `zq${Date.now()}`;
      await newNote(page, `Trash axe ${word}`);
      await page.locator(".cm-content").click();
      // The title is the body's first line, and a click in the middle of the editor lands on it.
      await page.keyboard.press("Control+End");
      await page.keyboard.type(`about ${word}`);
      await expectSaved(page);

      await page.goto(`/search?q=${word}`);
      await expect(page.locator("main mark").first()).toBeVisible();
      await expectNoViolations(page);

      await page.getByRole("link", { name: new RegExp(word) }).click();
      await page.getByRole("button", { name: "Move to Trash" }).click();
      await page.getByRole("alertdialog").getByRole("button", { name: "Move to Trash" }).click();
      await expect(page).toHaveURL(/\/items$/);
      await page.goto("/trash");
      const row = page.getByRole("row").filter({ hasText: word });
      await expect(row).toBeVisible();
      await expectNoViolations(page);

      await row.getByRole("button", { name: /^Delete forever/ }).click();
      await expect(page.getByRole("alertdialog")).toBeVisible();
      await expectNoViolations(page);
      await page.getByRole("alertdialog").getByRole("button", { name: "Delete forever" }).click();
      await expect(row).toHaveCount(0);
    });

    test("the Admin tabs and the revoke confirm have no WCAG 2.2 AA violations", async ({ page }) => {
      await signIn(page);
      const invited = `axe-${Date.now()}@example.com`;
      for (const [path, heading] of [
        ["/admin/overview", "Where the storage goes"],
        ["/admin/users", "Users"],
      ] as const) {
        await page.goto(path);
        await expect(page.getByRole("heading", { name: "Admin", level: 1 })).toBeVisible();
        await expect(page.getByRole("navigation", { name: "Admin" }).locator("[aria-current=page]")).toBeVisible();
        if (path === "/admin/overview") await expect(page.getByRole("heading", { name: heading })).toBeVisible();
        await expectNoViolations(page);
      }

      await page.goto("/admin");
      await page.getByLabel("Email to invite").fill(invited);
      await page.getByRole("button", { name: "Create Invite" }).click();
      const row = page.getByRole("row").filter({ hasText: invited });
      await expect(row).toContainText("Pending");
      await expectNoViolations(page);
      await row.getByRole("button", { name: `Revoke the Invite for ${invited}` }).click();
      await expect(page.getByRole("alertdialog")).toBeVisible();
      await expectNoViolations(page);
      await page.getByRole("alertdialog").getByRole("button", { name: "Revoke" }).click();
      await expect(row).toContainText("Revoked");
    });

    test("the sign-in and system pages have no WCAG 2.2 AA violations", async ({ page }) => {
      await page.goto("/login");
      await expect(page.getByRole("heading", { name: "Sign in to CoreEx", level: 1 })).toBeVisible();
      await expectNoViolations(page);

      await signIn(page);
      for (const [path, heading] of [
        ["/reset-password", "Choose a new password"],
        ["/invite-only", "CoreEx is invite-only"],
        ["/disabled", "Your account is disabled"],
        ["/notes/00000000-0000-0000-0000-000000000000", "Page not found"],
        ["/notes/not-a-uuid", "Page not found"],
      ] as const) {
        await page.goto(path);
        await expect(page.getByRole("heading", { name: heading, level: 1 })).toBeVisible();
        await expectNoViolations(page);
      }
    });

    test("the phone menu has no WCAG 2.2 AA violations", async ({ page }) => {
      await page.setViewportSize({ width: 375, height: 812 });
      await signIn(page);
      await page.getByRole("button", { name: "Open the menu" }).click();
      await expect(page.getByRole("dialog", { name: "Menu" })).toBeVisible();
      await expectNoViolations(page);
    });
  });
}
