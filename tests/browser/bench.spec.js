import { expect, test } from "@playwright/test";

test("the bench is never blank when a scroll bar takes some of its width", async ({ page }) => {
  await page.goto("./");
  await expect(page.locator("html")).toHaveAttribute("data-stage", "done", { timeout: 150000 });
  await expect(page.locator(".rig canvas")).toBeVisible();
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
  // The same as opening what the wallet shows, which makes the page long enough to scroll.
  await page.setViewportSize({ width: 985, height: 640 });
  await page.waitForTimeout(2000);
  const { wipes, blank } = await page.evaluate(() => {
    let wiped = false;
    const shown = window.__log.filter((what) => {
      if (what !== "shown") wiped = what === "wiped";
      return what === "shown" && wiped;
    });
    return { wipes: window.__log.filter((what) => what === "wiped").length, blank: shown.length };
  });
  expect(wipes).toBeGreaterThan(0);
  expect(blank).toBe(0);
});
