import { describe, expect, test } from "vitest";
import { changeMarkdown, changeText, code } from "../cli/change";
import { costOf, diff } from "../src/policy/diff";
import { readPolicy } from "../src/policy/file";

const row = (more = {}) => ({ name: "Hosting", pays: ["alder-cloud.test"], limit: 180, every: "week", ...more });
const policy = (permissions = [row()], more = {}) =>
  readPolicy(JSON.stringify({ taut: 1, name: "P", valid_days: 90, permissions, ...more }));
const said = (a, b) => diff(a, b).changes.map((c) => [c.wider, c.says]);
const one = (more) => said(policy(), policy([row(more)]));

describe("what a change to a policy means", () => {
  test("the cost is the worst case, over the same days", () => {
    expect(costOf(policy(), 30)).toMatchObject({ total: 900, open: 0 });
    expect(costOf(policy([row()], { valid_days: 7 }), 30).total).toBe(180);
    expect(costOf(null, 30).total).toBe(0);
    expect(costOf(policy([row({ approval_above: 50 })]), 30).total).toBe(250);
  });
  test("nothing changed, whatever the file looks like", () => {
    const d = diff(policy(), policy([row({ max_per_payment: 180 })]));
    expect(d.state).toBe("same");
    expect(d.wider).toBe(false);
  });
  test("each term, in both directions", () => {
    expect(one({ limit: 500 })).toEqual([[true, "The limit of “Hosting” goes from €180 a week to €500 a week."]]);
    expect(one({ limit: 100 })[0][0]).toBe(false);
    expect(one({ every: "day" })[0][0]).toBe(true);
    expect(one({ every: "month" })[0][0]).toBe(false);
    expect(one({ pays: ["alder-cloud.test", "new.test"] })).toEqual([[true, "“Hosting” can now also pay “new.test”."]]);
    expect(one({ pays: ["new.test"] }).map((c) => c[0])).toEqual([true, false]);
    expect(one({ pays: "anyone" })).toEqual([[true, "“Hosting” can now pay anyone."]]);
    expect(one({ max_per_payment: 20 })[0][0]).toBe(false);
    expect(one({ approval_above: 20 })[0][0]).toBe(false);
    const tight = policy([row({ max_per_payment: 20, approval_above: 20 })]);
    expect(said(tight, policy()).map((c) => c[0])).toEqual([true, true]);
    expect(said(tight, policy([row({ max_per_payment: 30, approval_above: 10 })])).map((c) => c[0])).toEqual([
      true,
      false,
    ]);
  });
  test("a higher limit counts even if the owner has to approve the rest", () => {
    const d = diff(policy([row({ approval_above: 50 })]), policy([row({ approval_above: 50, limit: 9000 })]));
    expect(d.was.total).toBe(d.now.total);
    expect(d.wider).toBe(true);
  });
  test("what the days hide is said too", () => {
    const once = policy([row({ limit: 1000, every: "once" })]);
    const month = policy([row({ limit: 1000, every: "month" })]);
    const d = diff(once, month);
    expect([d.was.total, d.now.total, d.life]).toEqual([1000, 1000, { was: 1000, now: 3000 }]);
    expect(d.wider).toBe(true);
    expect(diff(month, once).wider).toBe(false);
    expect(changeText(d)).toContain(
      "The worst case stays at €1,000, in 30 days. Over its whole life, from €1,000 to €3,000.",
    );
    expect(changeMarkdown({ file: "a", from: "a", before: once, after: month, days: 30 })).toContain(
      "from €1,000 to €3,000",
    );
    expect(changeText(diff(once, once))).not.toContain("whole life");
  });
  test("the policy as a whole", () => {
    const g = "0x70997970C51812dc3A010C7d01b50e0d17dc79C8";
    const h = "0x3C44CdDdB6a900fa2b585dd299e03d12FA4293BC";
    expect(said(policy(), policy([row()], { valid_days: 365 }))[0][0]).toBe(true);
    expect(said(policy(), policy([row()], { guardian: g }))[0][0]).toBe(false);
    expect(said(policy([row()], { guardian: g }), policy())[0]).toEqual([
      true,
      expect.stringContaining("the guardian is gone"),
    ]);
    expect(said(policy([row()], { guardian: g }), policy([row()], { guardian: h }))[0][0]).toBe(true);
  });
  test("permissions that come, go, or only change their name", () => {
    const b = row({ name: "Paper", pays: ["vale-print.test"], limit: 10, every: "month" });
    expect(diff(policy(), policy([row(), b])).rows.map((r) => [r.label, r.state])).toEqual([
      ["Hosting", "kept"],
      ["Paper", "new"],
    ]);
    expect(said(policy([row(), b]), policy())).toEqual([[false, "“Paper” is gone."]]);
    expect(said(policy(), policy([row({ name: "Servers" })]))).toEqual([[null, "“Hosting” is now called “Servers”."]]);
    expect(diff(null, policy()).state).toBe("new");
    expect(diff(policy(), null)).toMatchObject({ state: "gone", now: null });
  });
  test("as text and as markdown, and words from a file stay words", () => {
    expect(changeText(diff(policy(), policy([row({ limit: 360 })])))).toContain(
      "The worst case goes from €900 to €1,800, in 30 days.",
    );
    expect(changeText(diff(policy(), policy()))).toContain("Nothing that matters");
    const evil = policy([row({ name: "@joao `x` [a](b)" })]);
    const md = changeMarkdown({
      file: "policies/a.json",
      from: "policies/a.json",
      before: policy(),
      after: evil,
      days: 30,
    });
    expect(md.replace(/`[^`]*`/g, "")).not.toMatch(/@|\[a\]/);
    expect(code("a`b|c\nd")).toBe("`a'b c d`");
    expect(changeMarkdown({ file: "a", problem: "Not valid." })).toContain("Not valid.");
  });
});
