import AxeBuilder from "@axe-core/playwright";
import { expect, test } from "@playwright/test";

const step = (page, name) => page.getByRole("navigation", { name: "Steps" }).getByRole("button", { name });
const total = (page) => page.getByRole("status").locator("strong").first();
const sign = async (page) => {
  await page.getByRole("button", { name: "Sign the policy" }).first().click();
  await expect(step(page, "Run")).toBeEnabled({ timeout: 45000 });
};

test.beforeEach(async ({ page }) => {
  page.errors = [];
  page.on("pageerror", (e) => page.errors.push(e.message));
  // Two complaints are expected: there is no 3D here, and the report refuses the scripts that this test tries to put in it.
  const expected = /WebGL|about:srcdoc/;
  const ours = (m) => m.type() === "error" && !expected.test(m.text());
  page.on("console", (m) => ours(m) && page.errors.push(m.text()));
  await page.goto("./");
  await expect(page.locator("html")).toHaveAttribute("data-stage", "done", { timeout: 60000 });
  await expect(page.getByRole("button", { name: "Sign the policy" }).first()).toBeEnabled({ timeout: 45000 });
});

test.afterEach(({ page }) => expect(page.errors).toEqual([]));

test("a thief with the agent's key takes exactly the number at the top", async ({ page }) => {
  await expect(total(page)).toHaveText("€4,200");
  await sign(page);
  await step(page, "Worst case").click();
  await page.getByRole("button", { name: "Rob the account" }).click();
  await expect(page.getByRole("button", { name: "Rob it again" })).toBeVisible({ timeout: 90000 });
  const score = (name) => page.locator(".worst dl.score div", { hasText: name }).locator("dd");
  await expect(score("Calculated before")).toHaveText("€4,200");
  await expect(score("Really taken")).toHaveText("€4,200");
  await step(page, "Report").click();
  await expect(page.frameLocator("iframe").locator("body")).toContainText("€4,200");
});

test("the agent pays the bills, and a large one waits for a person", async ({ page }) => {
  await sign(page);
  await step(page, "Run").click();
  await page.getByRole("button", { name: "Process the inbox" }).click();
  const asks = page.getByRole("alertdialog", { name: "The agent needs your approval" });
  await asks.getByRole("button", { name: "Decline" }).click({ timeout: 60000 });
  await expect(page.getByRole("button", { name: "Process more messages" })).toBeEnabled({ timeout: 60000 });
  await expect(asks).toHaveCount(0);
});

test("every attack fools the agent, and nothing is stolen", async ({ page }) => {
  await sign(page);
  await step(page, "Attacks").click();
  await page.addLocatorHandler(page.getByRole("alertdialog"), (asks) =>
    asks.getByRole("button", { name: "Decline" }).click(),
  );
  await page.getByRole("button", { name: "Run all eight" }).click();
  const score = (name) => page.locator(".attacks dl div", { hasText: name }).locator("dd");
  await expect(score("Agent fooled")).toHaveText("8 of 8", { timeout: 120000 });
  await expect(score("Stolen")).toHaveText("€0");
});

test("every step fits the screen and is accessible", async ({ page }) => {
  await sign(page);
  for (const name of ["Policy", "Run", "Attacks", "Worst case", "Report"]) {
    await step(page, name).click();
    await page.evaluate(async () => {
      for (let y = 0; y < document.documentElement.scrollHeight; y += innerHeight * 0.6) {
        scrollTo({ top: y, behavior: "instant" });
        await new Promise((r) => setTimeout(r, 150));
      }
    });
    await expect(page.locator("main .arrives")).toHaveCount(0);
    expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth), name).toBeLessThanOrEqual(0);
    const { violations } = await new AxeBuilder({ page }).analyze();
    expect.soft(violations.map((v) => `${name}, ${v.id}: ${v.nodes.map((n) => n.target).join(", ")}`)).toEqual([]);
  }
});

test("an amount means the same where a payment is approved as everywhere else", async ({ page }) => {
  await page.goto("./?approve#inspect");
  await expect(page.getByRole("button", { name: "Sign the policy" }).first()).toBeEnabled({ timeout: 45000 });
  await sign(page);
  // The form is for an agent outside the page. There is no wallet here, so the session only says what it was asked.
  await page.evaluate(() => {
    window.__session.approvePayment = async (...asked) => {
      window.asked = asked;
    };
    window.__session.set({ place: { kind: "wallet", name: "A test network" } });
  });
  await page.getByLabel("Amount in euros").fill("1,250");
  await page.getByRole("button", { name: "Approve once" }).click();
  expect(await page.evaluate(() => window.asked[2])).toBe(1250);
  await expect(page.getByText(/^Approved: €1,250 to /)).toBeVisible();
});
