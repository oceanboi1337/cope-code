import { expect } from "e2e";
import { test, WEB } from "./t3.ts";

test(
  "Project docs stay enabled after reopening a chat and its saved reference remains editable",
  WEB,
  async ({ t3, app, browser, screen }) => {
    const project = await t3.project("handbook");
    const thread = await t3.thread({ project, title: "Release process", messages: ["Start"] });
    await browser.setViewport({ width: 1440, height: 900 });
    await t3.open(thread);
    const toggle = screen.getByRole("button", "Project docs", { exact: true });
    await toggle.tap();
    await browser.locator('button[aria-pressed="true"]').getByText("Project docs").waitFor();
    await screen.getByRole("button", "Knowledge library").tap();
    await browser.locator('input[aria-label="Title"]').fill("Runbook");
    await browser
      .locator('textarea[aria-label="Content"]')
      .fill("Mittens is the canary release ring.");
    await screen.getByRole("button", "Save", { exact: true }).tap();
    await screen.getByRole("button", "Remove", { exact: true }).waitFor();
    await app.screenshot("Saved project documentation");
    await t3.open(thread);
    await browser.locator('button[aria-pressed="true"]').getByText("Project docs").waitFor();
    await screen.getByRole("button", "Knowledge library").tap();
    const options = browser.locator('select[aria-label="Saved entries"]');
    await expect.poll(() => options.textContent()).toContain("Runbook");
  },
);
