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
  // The report can't run scripts, not even the ones that this test tries to put in it.
  const ours = (m) => m.type() === "error" && !m.text().includes("about:srcdoc");
  page.on("console", (m) => ours(m) && page.errors.push(m.text()));
  await page.goto("./");
  await expect(page.locator("html")).toHaveAttribute("data-stage", "done", { timeout: 45000 });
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

test("opening what the wallet shows never leaves the bench blank", async ({ page, browserName }) => {
  test.skip(browserName !== "chromium", "the count of drawings is only exact there");
  // Setting the size of a canvas wipes it, so each time it has to be drawn again before the next frame.
  await page.evaluate(() => {
    const log = (window.__log = []);
    const width = Object.getOwnPropertyDescriptor(HTMLCanvasElement.prototype, "width");
    Object.defineProperty(HTMLCanvasElement.prototype, "width", {
      get: width.get,
      set(value) {
        if (this.isConnected) log.push("wiped");
        width.set.call(this, value);
      },
    });
    for (const name of ["drawElements", "drawArrays"]) {
      const draw = WebGL2RenderingContext.prototype[name];
      WebGL2RenderingContext.prototype[name] = function (...args) {
        if (this.canvas.isConnected) log.push("drawn");
        return draw.apply(this, args);
      };
    }
    const frame = () => {
      setTimeout(() => log.push("shown"));
      requestAnimationFrame(frame);
    };
    requestAnimationFrame(frame);
  });
  await page.locator(".signed summary").click();
  await page.waitForTimeout(1500);
  const blank = await page.evaluate(() => {
    let wiped = false;
    return window.__log.filter((what) => {
      if (what !== "shown") wiped = what === "wiped";
      return what === "shown" && wiped;
    }).length;
  });
  expect(blank).toBe(0);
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
