import { beforeAll, expect, test } from "vitest";
import { ATTACKS, Session } from "../src/session";
import { toJson } from "../src/lib/json";
import { conclusion, findings, toCsv, toHtml } from "../src/lib/report";
import { plot } from "../src/lib/plot";

let session;
let f;
beforeAll(async () => {
  session = new Session({ time: 1_800_000_000 });
  await session.open();
  session.edit(session.state.permissions[0].id, { label: '<img src=x onerror="alert(1)">' });
  await session.sign();
  await session.attack(...ATTACKS.map((a) => a.id));
  await session.rob();
  f = findings(session);
});

test("the findings say what happened", () => {
  expect(f.worstCase.total).toBe(f.robbery.taken);
  expect(f.robbery).toMatchObject({ matches: true, complete: true, nextPaymentRefused: true });
  expect(f.policy.validUntil).toBe(1_800_000_000 + 90 * 86400 + ((f.policy.validUntil - 1_800_000_000) % 86400));
  expect(f.attacks).toMatchObject({ tried: 8, fooled: 8, stolen: 0 });
  expect(f.attacks.results).toHaveLength(8);
  expect(f.log[0].action).toBe("Funded the account");
  expect(conclusion(f)).toMatch(
    /cannot lose more than €[\d,.]+, of which nothing could go to a payee you did not list.*took exactly.*fell for 8 of 8 attacks, and nothing was stolen, though a listed payee was overpaid/,
  );
});
test("the JSON can be read back and holds the signed grant", () => {
  const back = JSON.parse(toJson(f));
  expect(back.signed.grant.permissions).toHaveLength(3);
  expect(back.policy.digest).toBe(session.policy.digest);
  expect(back.signed.signature).toBe(session.policy.signature);
});
test("the report shows names as text, never as code", () => {
  const html = toHtml(f, session.curve(), session.state.robbery.series);
  expect(html).not.toContain("<img");
  expect(html).toContain("&lt;img src=x");
  expect(html).not.toMatch(/undefined|NaN|\[object/);
});
test("the log cannot smuggle a formula into a spreadsheet", () => {
  const csv = toCsv([
    {
      time: 1_800_000_000,
      block: 1,
      actor: "Agent",
      action: '=HYPERLINK("x")',
      permission: "a,b",
      to: "@x",
      amount: 5,
      result: "ok",
      reason: null,
      hash: "0x1",
      gas: 2,
    },
  ]);
  expect(csv.split("\r\n")[1]).toBe(`2027-01-15T08:00:00.000Z,1,Agent,"'=HYPERLINK(""x"")","a,b",'@x,5,ok,,0x1,2`);
});
test("the drawing keeps every step inside the frame", () => {
  const curve = [5, 5, 9, 40].map((total, i) => ({ day: i + 1, total, open: 0 }));
  const p = plot({
    curve,
    series: [
      { day: 0, taken: 0 },
      { day: 4, taken: 40 },
    ],
    width: 300,
    height: 200,
  });
  expect(p.high).toBe(40);
  expect(p.dots).toHaveLength(1);
  const ys = [...p.total.matchAll(/[ML][\d.]+ ([\d.]+)/g)].map((m) => Number(m[1]));
  expect(Math.min(...ys)).toBeGreaterThanOrEqual(p.top);
  expect(Math.max(...ys)).toBeLessThanOrEqual(200 - p.bottom);
});
