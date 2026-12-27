import { describe, expect, test } from "vitest";
import { genuine } from "../src/agents/messages";
import { robbery, windowAt } from "../src/chain/loss";
import { toMoney } from "../src/lib/money";
import { toOcsf } from "../src/monitor/ocsf";
import { DEFAULTS, atLeast, readRules, review, watcher } from "../src/monitor/rules";
import { Session } from "../src/session";

const DAY = 86400;
const START = 1_800_000_000;
const A = "0xA";
const B = "0xB";
const C = "0xC";
const term = (limit, days, more = {}) => ({
  token: "t",
  anyone: false,
  limit: toMoney(limit),
  perPayment: toMoney(limit),
  approvalAfter: toMoney(limit),
  period: days * DAY,
  start: START,
  end: START + 400 * DAY,
  ...more,
});
const permissions = [
  term(2400, 30),
  term(180, 7),
  term(1500, 30, { approvalAfter: toMoney(900) }),
  term(100, 30, { anyone: true }),
];
const labels = ["Rent", "Hosting", "Invoices", "Data"];
let n = 0;
const pay = (at, index, amount, payee = [A, B, C, "0xD"][index]) => ({
  id: `p${n++}`,
  time: START + at,
  index,
  amount: toMoney(amount),
  payee,
});
const look = (payments, rules) => review(payments, { permissions, labels, rules }).map((f) => [f.rule, f.severity]);

describe("the rules of the monitor", () => {
  test("a permission that is used up, alone and with others", () => {
    expect(look([pay(0, 0, 2375)])).toEqual([]);
    expect(look([pay(0, 0, 2376)])).toEqual([["emptied", "medium"]]);
    expect(look([pay(0, 0, 2000), pay(60, 0, 400)])).toEqual([["emptied", "medium"]]);
    expect(look([pay(0, 0, 2400), pay(20, 1, 180)])).toEqual([
      ["emptied", "medium"],
      ["emptied", "high"],
    ]);
    expect(look([pay(0, 0, 2400), pay(2 * 3600, 1, 180)])).toEqual([
      ["emptied", "medium"],
      ["emptied", "medium"],
    ]);
  });
  test("a threshold counts as the end, unless the owner approved more", () => {
    expect(look([pay(0, 2, 900)])).toEqual([["emptied", "medium"]]);
    expect(look([pay(0, 2, 1200)])).toEqual([]);
  });
  test("a new period starts from nothing", () => expect(look([pay(0, 1, 100), pay(7 * DAY, 1, 100.5)])).toEqual([]));
  test("many payments at once, said only once", () => {
    const many = (gap) => Array.from({ length: 6 }, (_, i) => pay(i * gap, 1, 1 + i));
    expect(look(many(60)).filter(([r]) => r === "burst")).toEqual([["burst", "high"]]);
    expect(look(many(400))).toEqual([]);
  });
  test("somebody new, only where anybody can be paid", () => {
    expect(look([pay(0, 3, 10), pay(DAY, 3, 11), pay(2 * DAY, 3, 60, "0xE")])).toEqual([
      ["stranger", "low"],
      ["stranger", "high"],
    ]);
  });
  test("much more than usual, but only when there is a usual", () => {
    const l = [20, 21, 19].map((a, i) => pay(i * 8 * DAY, 1, a));
    expect(look([...l, pay(30 * DAY, 1, 59)])).toEqual([]);
    expect(look([...l, pay(30 * DAY, 1, 60)])).toEqual([["unusual", "medium"]]);
    expect(look([...l.slice(1), pay(30 * DAY, 1, 60)])).toEqual([]);
  });
  test("the same bill twice in a day", () => {
    expect(look([pay(0, 1, 20), pay(3600, 1, 20)])).toEqual([["repeated", "medium"]]);
    expect(look([pay(0, 1, 20), pay(25 * 3600, 1, 20)])).toEqual([]);
  });
  test("hours, where people live", () => {
    const at = Date.UTC(2027, 6, 1, 6, 30) / 1000 - START;
    const hours = { from: 7, to: 20, zone: "Europe/Lisbon" };
    expect(look([pay(at, 1, 5)], { ...DEFAULTS, hours })).toEqual([]);
    expect(look([pay(at, 1, 5)], { ...DEFAULTS, hours: { ...hours, zone: "UTC" } })).toEqual([["hours", "medium"]]);
  });
  test("the same payments always give the same alerts", () => {
    const l = [pay(0, 0, 2400), pay(20, 1, 180)];
    const uids = (x) => review(x, { permissions, labels }).map((f) => f.uid);
    expect(uids(l)).toEqual(uids(l));
    expect(uids(l.slice(0, 1))).toEqual(uids(l).slice(0, 1));
  });
  test("it forgets payments and not what they taught, so ten thousand small ones raise no false alarm", () => {
    const about = { permissions, labels };
    const l = Array.from({ length: 10_000 }, (_, i) => pay(i * 200, 3, 0.005 + (i % 7) / 1e4));
    const all = review(l, about).map((f) => f.uid);
    expect(all.filter((u) => u.startsWith("stranger"))).toEqual([`stranger:${l[0].id}`]);
    const first = watcher(about);
    const a = l.slice(0, 6000).flatMap(first.see);
    const memory = JSON.stringify(first.memory());
    expect(memory.length).toBeLessThan(5000);
    const second = watcher({ ...about, memory: JSON.parse(memory) });
    const b = l.slice(6000).flatMap(second.see);
    expect([...a, ...b].map((f) => f.uid)).toEqual(all);
    expect(second.spentIn(3, windowAt(permissions[3], l.at(-1).time))).toBe(
      l.filter((x) => x.time < START + 30 * DAY).reduce((n, x) => n + x.amount, 0n),
    );
  });
  test("rules somebody wrote", () => {
    expect(readRules()).toEqual(DEFAULTS);
    expect(readRules({ burst: { payments: 9 }, repeated: null })).toMatchObject({
      burst: { payments: 9, minutes: 10 },
      repeated: null,
    });
    expect(readRules({ hours: { from: 8, to: 18 } }).hours).toEqual({ from: 8, to: 18, zone: "UTC" });
    for (const [bad, says] of [
      [{ brust: {} }, "no rule"],
      [{ burst: { count: 1 } }, "has no"],
      [{ burst: { payments: "4" } }, "number"],
      [{ hours: { zone: "Mars" } }, "time zone"],
      [{ hours: { from: 20, to: 7 } }, "before"],
      [[], "object"],
      [{ burst: 3 }, "object"],
      [{ constructor: {} }, "no rule"],
    ])
      expect(() => readRules(bad)).toThrow(says);
  });
});

describe("what it is worth", () => {
  const months = 6;
  const bills = (list) =>
    Array.from({ length: months * 30 }, (_, d) =>
      list
        .map((p, i) => [p, i])
        .filter(([p]) => d % (p.period / DAY) === 0)
        .map(([p, i]) => {
          const b = genuine(
            list.map((q, k) => ({
              label: labels[k],
              payees: [{ name: "x", handle: "x.test" }],
              limit: q.limit,
              perPayment: q.approvalAfter,
              period: q.period,
            })),
            d / (p.period / DAY),
          )[i];
          return pay(d * DAY + i * 5, i, b.owed.amount);
        }),
    ).flat();
  const honest = permissions.slice(0, 3);
  test("six months of honest bills do not stop the agent", () => {
    const f = review(bills(honest), { permissions: honest, labels });
    expect(bills(honest).length).toBeGreaterThan(35);
    expect(f.filter((x) => atLeast(x.severity, "high"))).toEqual([]);
  });
  test("a thief in a hurry is seen at the second payment", () => {
    const { steps } = robbery({ permissions: honest, balances: {}, now: START, until: START + 30 * DAY });
    const f = review(
      steps.map((s, i) => ({ id: String(i), time: s.at, index: s.index, payee: [A, B, C][s.index], amount: s.amount })),
      { permissions: honest, labels },
    );
    expect(f.find((x) => atLeast(x.severity, "high")).payment.id).toBe("1");
  });
  test("a patient thief is not, and still never passes the number", () => {
    const { steps } = robbery({ permissions: honest, balances: {}, now: START, until: START + 30 * DAY });
    const quiet = steps.map((s, i) => ({
      id: String(i),
      time: s.at + s.index * 7200,
      index: s.index,
      payee: [A, B, C][s.index],
      amount: (s.amount * 98n) / 100n,
    }));
    expect(review(quiet, { permissions: honest, labels })).toEqual([]);
    const took = quiet.reduce((x, p) => x + p.amount, 0n);
    const all = steps.reduce((x, p) => x + p.amount, 0n);
    expect(took).toBeLessThan(all);
    expect(Number(took) / Number(all)).toBeGreaterThan(0.97);
  });
  test("in the app: the alarm, the stop on the real contracts, and what it saves", async () => {
    const s = new Session({ time: START });
    await s.open();
    await s.sign();
    await s.rob({ watched: true });
    expect(s.state.problem).toContain("Nobody can stop this policy");
    expect(s.guardable).toBe(false);
    s.setGuardian({ kind: "test" });
    await s.sign();
    await s.rob();
    const plain = s.state.robbery;
    await s.rob({ watched: true });
    const r = s.state.robbery;
    expect(r).toMatchObject({ done: true, watched: true, refused: "PolicyStopped", expected: plain.taken });
    expect(r.alarm.payments).toBe(2);
    expect(r.stopped - r.alarm.at).toBeGreaterThanOrEqual(60);
    expect(r.taken).toBe(toMoney(2400 + 180 + 900));
    expect(r.plain.taken).toBe(plain.taken);
    expect(s.state).toMatchObject({ stopped: false, closed: false });
    expect(s.worst().total).toBe(plain.promised); // it was a trial
  });
  test("a policy with one permission: it sees one payment, and does not stop for it", async () => {
    const s = new Session({ time: START });
    await s.open();
    s.remove(s.state.permissions[2].id);
    s.remove(s.state.permissions[1].id);
    s.setGuardian({ kind: "test" });
    await s.sign();
    await s.rob({ watched: true });
    expect(s.state.robbery).toMatchObject({ done: true, alarm: null, stopped: null });
    expect(s.state.robbery.taken).toBe(s.state.robbery.expected);
  });
});

test("an alert is a Detection Finding that a SIEM can read", () => {
  const [f] = review([pay(0, 0, 2400)], { permissions, labels });
  const e = toOcsf(f, { chainId: 1, network: "x", account: A, digest: "0xd", agent: B }, { version: "1.1.0", now: 5 });
  for (const k of ["activity_id", "category_uid", "class_uid", "severity_id", "type_uid", "time"])
    expect(Number.isInteger(e[k]), k).toBe(true);
  expect(e).toMatchObject({
    class_uid: 2004,
    category_uid: 2,
    type_uid: 200401,
    severity_id: 3,
    severity: "Medium",
    time: START * 1000,
    is_alert: true,
  });
  expect(e.finding_info).toMatchObject({ uid: `0xd:${f.uid}`, title: f.title });
  expect(e.metadata).toMatchObject({ version: "1.4.0", product: { name: "Taut", vendor_name: "Taut" } });
  expect(e.unmapped).toMatchObject({ permission: "Rent", amount_eur: 2400 });
  expect(() => JSON.stringify(e)).not.toThrow();
});
