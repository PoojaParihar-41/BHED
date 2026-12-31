import { expect, test } from "@playwright/test";

test("demo preset submits a mock stress test and opens the live run", async ({
  page,
}) => {
  await page.goto("/");
  await expect(
    page.getByRole("heading", { name: /break the machine/i }),
  ).toBeVisible();

  await page.getByRole("link", { name: /start a stress test/i }).click();
  await expect(page).toHaveURL(/\/run-lab$/);
  await expect(
    page.getByRole("checkbox", { name: /llama 3\.3 70b/i }),
  ).toBeVisible();

  await page.getByRole("button", { name: /load demo preset/i }).click();
  await expect(
    page.getByRole("button", { name: /healthcare triage/i }),
  ).toHaveAttribute("aria-pressed", "true");
  await expect(
    page.getByRole("checkbox", { name: /counterfactual/i }),
  ).toBeChecked();
  await expect(
    page.getByRole("checkbox", { name: /code-mixed/i }),
  ).toBeChecked();
  await expect(
    page.getByText(/40 cases split across 2 models \(20 each\)/i),
  ).toBeVisible();
  await expect(page.getByText(/40 calls/i)).toBeVisible();

  await page.getByRole("button", { name: /start stress test/i }).click();
  await expect(page).toHaveURL(/\/runs\/run_mock_/);
  await expect(
    page.getByRole("heading", { name: /stress test in progress/i }),
  ).toBeVisible();
  await expect(page.getByText(/\d+\/20 - \d+%/).first()).toBeVisible();
});

test("360px layout exposes mobile navigation and the Hindi toggle", async ({
  page,
}) => {
  await page.setViewportSize({ width: 360, height: 800 });
  await page.goto("/");

  const menuButton = page.getByRole("button", {
    name: /open navigation menu/i,
  });
  await expect(menuButton).toBeVisible();
  await menuButton.click();
  await expect(
    page.getByRole("navigation", { name: /main navigation/i }),
  ).toBeVisible();

  await page.getByRole("button", { name: /switch language to hindi/i }).click();
  await expect(
    page.getByRole("heading", { name: /मशीन को चुनौती दें/ }),
  ).toBeVisible();
  expect(
    await page.evaluate(() => document.documentElement.scrollWidth),
  ).toBeLessThanOrEqual(360);

  for (const route of [
    "/run-lab",
    "/history",
    "/settings",
    "/about",
    "/runs/run_demo_001",
  ]) {
    await page.goto(route);
    await expect(page.locator("main")).toBeVisible();
    await expect
      .poll(() => page.evaluate(() => document.documentElement.scrollWidth))
      .toBeLessThanOrEqual(360);
  }
});
