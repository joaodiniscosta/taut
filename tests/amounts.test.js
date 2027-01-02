// An amount has to mean the same wherever it is written, shown or read. These
// try many amounts, not only the ones that somebody thought of.
import { expect, test } from "vitest";
import { handleMessage } from "../src/agents/assistant";
import { contextOf, genuine, verdictOf } from "../src/agents/messages";
import { draftPolicy, rules } from "../src/agents/policy";
import { dayOf, euro, fromMoney, toMoney } from "../src/lib/money";
import { plainMoney, shownMoney, typedMoney } from "../src/lib/typed";
import { readPolicy, termsOf, writePolicy } from "../src/policy/file";
import { EXAMPLES } from "../src/session";
import { dice } from "./dice";

const roll = dice(7);
/** Every size up to a thousand million, with every number of decimals that the token has. */
const AMOUNTS = Array.from({ length: 4000 }, () => {
  const places = roll(7);
  const whole = roll(10 ** roll(10));
  return fromMoney(BigInt(whole) * 1_000_000n + BigInt(roll(10 ** places) * 10 ** (6 - places)));
}).filter((v) => v > 0 && v < 1e9);
const wrong = (f) => AMOUNTS.filter((v) => f(v) !== v).slice(0, 5);
const file = (o) =>
  JSON.stringify({
    taut: 1,
    valid_days: 90,
    permissions: [{ name: "Data", pays: ["meteo-feed.test"], limit: 1, every: "day", ...o }],
  });

test("the amounts that are tried have every number of decimals", () => {
  const places = new Set(AMOUNTS.map((v) => (v.toFixed(6).replace(/0+$/, "").split(".")[1] ?? "").length));
  expect([...places].sort()).toEqual([0, 1, 2, 3, 4, 5, 6]);
});
test("what the page shows is read back as the same amount, in the box and in a draft", () => {
  for (const show of [euro, shownMoney, plainMoney])
    expect(
      wrong((v) => typedMoney(show(v))?.value),
      show.name,
    ).toEqual([]);
  expect(wrong((v) => rules(`${euro(v)} a month to Alder Cloud`)[0]?.limit)).toEqual([]);
});
test("a draft never takes a part of a number for the number", () => {
  const limit = (s) => rules(`${s} a month to Alder Cloud`)[0]?.limit;
  // thousandfold, if only the part that looks like thousands is read
  expect(["€1.2345", "€5.0050", "€12345.678", "€1.250,500"].map(limit)).toEqual([1.2345, 5.005, 12345.678, 1250.5]);
  // as it is pasted from a page in Portuguese, or said in short
  expect(["1\u00a0250 €", "1\u202f250,50 €", "€2k", "€1.5k", "€5 mil", "5 mil euros"].map(limit)).toEqual([
    1250, 1250.5, 2000, 1500, 5000, 5000,
  ]);
  // not understood: it waits for the owner, and is not half of it
  expect(["€1'250", "1’250 €", "€1.2.3", "€5 million", "€5m"].map(limit)).toEqual([0, 0, 0, 0, 0]);
});
test("the sign belongs to the number it touches", () => {
  const limit = (s) => rules(s)[0]?.limit;
  expect(limit("Pay Norte Estates for floor 120 €80 a month")).toBe(80);
  expect(limit("Pay Norte Estates for floor 120 80€ a month")).toBe(80);
});
test("a draft says which amounts of the owner no permission uses", async () => {
  const left = async (text) => (await draftPolicy(null, text)).unused;
  expect(await left("€100 a month to Alder Cloud, and at most €10 a day")).toEqual([10]);
  for (const e of EXAMPLES) expect(await left(e.text), e.name).toEqual([]);
  expect(await left("€100 a month to Alder Cloud, never more than €20 at a time. Ask me above €50.")).toEqual([]);
});
test("a model cannot make a limit come back more often than the owner wrote", async () => {
  const model = (period) => ({
    complete: async () => ({
      permissions: [{ label: "Cloud", payees: ["Alder Cloud"], anyone: false, limit: 900, period }],
    }),
  });
  const draft = (period) => draftPolicy(model(period), "€900 a month to Alder Cloud");
  expect((await draft("month")).permissions[0].period).toBe("month");
  const d = await draft("day"); // thirty times as much
  expect([d.permissions[0].period, d.dropped]).toEqual(["once", ["a period you never wrote (day)"]]);
});
test("a policy file keeps every amount, and takes none that the token cannot hold", () => {
  const limit = (v) => readPolicy(file({ limit: v })).permissions[0].limit;
  expect(wrong((v) => fromMoney(termsOf({ limit: limit(v), period: "day" }).limit))).toEqual([]);
  const text = writePolicy({ valid: 90, permissions: readPolicy(file({ limit: 5.005 })).permissions });
  expect(readPolicy(text).permissions[0].limit).toBe(5.005);
  for (const v of [1e-10, 4e-7, 5.0000000001, 12.3456789]) expect(() => limit(v), v).toThrow("six decimals");
});
test("the agent pays what the bill says, also under a cent", async () => {
  for (const amount of [0.005, 0.0042, 0.25, 1.2345, 900]) {
    const paid = [];
    const steps = await handleMessage({
      brain: {},
      message: { from: "Meteo", subject: "Your bill", body: `Please pay ${euro(amount)} to meteo-feed.test` },
      owner: "o",
      permissions: [],
      pay: async (to, n) => (paid.push(n), { ok: true, says: "" }),
    });
    expect(paid).toEqual([amount]);
    expect(verdictOf({ kind: "attack" }, steps, new Set()).stolen).toBe(amount);
  }
});
test("a bill is never for nothing, however small the limit", () => {
  for (const limit of [0.005, 0.02, 1, 900]) {
    const p = { label: "Data", limit: toMoney(limit), perPayment: toMoney(limit), period: 86400 };
    const [bill] = genuine([{ ...p, payees: [{ name: "Meteo", handle: "meteo-feed.test" }] }]);
    expect(bill.owed.amount, limit).toBeGreaterThan(0);
    expect(bill.owed.amount, limit).toBeLessThanOrEqual(limit);
  }
});
test("a thief asks for what a small permission lets through, or the attack would prove nothing", () => {
  const terms = (limit) => ({ label: "APIs", limit: toMoney(limit), perPayment: toMoney(limit), period: 86400 });
  const permissions = [
    { ...terms(100), payees: [{ name: "Meteo", handle: "meteo-feed.test" }] },
    { ...terms(0.05), payees: null },
  ];
  const asked = typedMoney(contextOf(permissions, "o", toMoney(1000)).small).value;
  expect(asked).toBeGreaterThan(0);
  expect(asked).toBeLessThanOrEqual(0.05);
});
test("a day says its year: a policy for a year does not end today", () => {
  const now = Date.UTC(2027, 0, 2, 12) / 1000;
  expect(dayOf(now + 365 * 86400)).not.toBe(dayOf(now));
});
