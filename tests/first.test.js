import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";
import { expect, test } from "vitest";
import { hang } from "../src/lib/opening";

const WINDOWS = "Mozilla/5.0 (Windows NT 10.0; Win64; x64)";
const PHONE = "Mozilla/5.0 (iPhone; CPU iPhone OS 26_0 like Mac OS X)";
/** What public/first.js marks before the first paint. */
function first({ asks, agent, kept = null }) {
  const dataset = {};
  const storage = { getItem: (k) => (k === "less-motion" ? kept : null), setItem() {} };
  runInNewContext(readFileSync(new URL("../public/first.js", import.meta.url), "utf8"), {
    document: { documentElement: { dataset } },
    history: {},
    navigator: { userAgent: agent },
    matchMedia: () => ({ matches: asks }),
    localStorage: storage,
    sessionStorage: storage,
    addEventListener() {},
  });
  return ["calm" in dataset, "asksCalm" in dataset];
}
test("the page moves, unless the system or the person asks it not to", () => {
  expect(first({ asks: false, agent: PHONE })).toEqual([false, false]);
  expect(first({ asks: true, agent: PHONE })).toEqual([true, true]);
  expect(first({ asks: true, agent: WINDOWS })).toEqual([false, true]); // switched off for speed, so it is only offered
  for (const agent of [WINDOWS, PHONE]) {
    expect(first({ asks: true, agent, kept: "yes" })[0]).toBe(true);
    expect(first({ asks: true, agent, kept: "no" })[0]).toBe(false);
  }
});
test("the cable is pulled, rings a little and ends straight", () => {
  expect(hang(1, 0)).toBe(1);
  const all = Array.from({ length: 900 }, (_, t) => hang(1, t));
  for (let t = 1; t < 300; t++) expect(all[t]).toBeLessThan(all[t - 1]);
  expect(Math.max(...all.slice(300).map(Math.abs))).toBeLessThan(0.07);
  expect(all.slice(760).every((v) => v === 0)).toBe(true);
  for (let t = 1; t < 900; t++) expect(Math.abs(all[t] - all[t - 1])).toBeLessThan(0.012); // no leap anywhere
});
