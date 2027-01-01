// What a monitor looks for in the payments of one policy. The same rules run in
// the app, in `taut check` and in `taut watch`.
//
// They are a second line, not the limit. A thief who knows them can stay below
// them, and then only the contract is left. Nothing here lowers the number.
import { windowAt } from "../chain/loss";
import { dayOf, euro, periodOf } from "../lib/money";
import { friendly } from "../lib/friendly";

export const SEVERITY = ["informational", "low", "medium", "high", "critical"];
export const atLeast = (a, b) => SEVERITY.indexOf(a) >= SEVERITY.indexOf(b);

/** `null` turns a rule off. */
export const DEFAULTS = {
  emptied: { share: 0.99, together: 2, minutes: 60 }, // a permission used up, and several of them at once
  burst: { payments: 4, minutes: 10 }, // many payments of one permission in a short time
  stranger: { share: 0.5 }, // a payee never paid before, where anyone can be paid
  unusual: { times: 3, after: 3 }, // much more than this payee usually gets
  repeated: { hours: 24 }, // the same amount to the same payee again
  hours: null, // { from: 7, to: 20, zone: "Europe/Lisbon" }
};
export const RULES = {
  emptied: { title: "A permission was used up", tactic: "Everything it can pay without the owner is gone" },
  burst: { title: "Too many payments at once", tactic: "One theft, cut into many payments" },
  stranger: { title: "A payee nobody has paid before", tactic: "Money to somebody new" },
  unusual: { title: "Much more than usual", tactic: "An inflated bill" },
  repeated: { title: "The same payment twice", tactic: "A bill paid again" },
  hours: { title: "A payment out of hours", tactic: "Activity when nobody is looking" },
};

/** Reads rules somebody wrote. A rule that nobody knows is a mistake, not a rule that never fires. */
export function readRules(raw = {}) {
  const fail = (m) => {
    throw friendly(m);
  };
  const out = structuredClone(DEFAULTS);
  const SHAPE = { ...DEFAULTS, hours: { from: 0, to: 24, zone: "UTC" } };
  if (typeof raw !== "object" || raw === null || Array.isArray(raw)) fail("The rules have to be an object.");
  for (const [id, v] of Object.entries(raw)) {
    if (!Object.hasOwn(SHAPE, id))
      fail(`There is no rule “${String(id).slice(0, 40)}”. The rules are ${Object.keys(SHAPE).join(", ")}.`);
    if (v === null) {
      out[id] = null;
      continue;
    }
    if (typeof v !== "object" || Array.isArray(v))
      fail(`The rule “${id}” has to be an object, or null to turn it off.`);
    out[id] = { ...SHAPE[id] };
    for (const [k, x] of Object.entries(v)) {
      if (!Object.hasOwn(SHAPE[id], k)) fail(`The rule “${id}” has no “${String(k).slice(0, 40)}”.`);
      if (k === "zone") {
        try {
          new Intl.DateTimeFormat("en", { timeZone: x });
        } catch {
          fail(`“${String(x).slice(0, 40)}” is not a time zone.`);
        }
      } else if (typeof x !== "number" || !Number.isFinite(x) || x < 0)
        fail(`“${k}” of the rule “${id}” has to be a number.`);
      out[id][k] = x;
    }
  }
  if (out.hours && !(out.hours.from < out.hours.to && out.hours.to <= 24))
    fail("The rule “hours” needs “from” before “to”, on the same day.");
  return out;
}

const COUNT = ["", "", "Two", "Three", "Four", "Five", "Six", "Seven", "Eight"];
export const median = (l) => {
  const s = [...l].sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));
  const m = s.length >> 1;
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2n;
};
const hourIn = (time, zone) =>
  Number(new Intl.DateTimeFormat("en-GB", { timeZone: zone, hour: "2-digit", hourCycle: "h23" }).format(time * 1000));

const plain = (v) =>
  JSON.parse(
    JSON.stringify(v, (_, x) => (typeof x === "bigint" ? { n: String(x) } : x instanceof Map ? { m: [...x] } : x)),
  );
const rich = (v) =>
  JSON.parse(JSON.stringify(v), (_, x) =>
    x && typeof x === "object" && typeof x.n === "string"
      ? BigInt(x.n)
      : x && typeof x === "object" && Array.isArray(x.m)
        ? new Map(x.m)
        : x,
  );

/**
 * Sees the payments of a policy one by one, in order, and says what looks wrong
 * with each. A payment is { id, time, index, payee, amount }. The answer is
 * always the same for the same payments, so an alert has the same uid every
 * time. It remembers what the rules need and not every payment, because
 * forgetting old ones would make an old payee look new. `memory` brings back
 * what an earlier one knew.
 */
export function watcher({ permissions, labels, nameOf = (a) => a, rules = DEFAULTS, memory = null }) {
  const m = memory
    ? rich(memory)
    : {
        spent: permissions.map(() => ({ window: 0, amount: 0n })),
        empties: [],
        last: permissions.map(() => []),
        paid: new Map(),
      };
  const { spent, last, paid } = m;
  const see = (x) => {
    const found = [];
    const p = permissions[x.index];
    const label = labels[x.index];
    const to = nameOf(x.payee);
    const add = (rule, severity, says) =>
      found.push({
        uid: `${rule}:${x.id}`,
        rule,
        severity,
        title: RULES[rule].title,
        says,
        time: x.time,
        payment: x,
        permission: label,
      });
    const window = windowAt(p, x.time);
    const s = spent[x.index];
    if (s.window !== window) {
      s.window = window;
      s.amount = 0n;
    }
    const before = s.amount;
    s.amount += x.amount;
    const free = p.approvalAfter < p.limit ? p.approvalAfter : p.limit;
    const each = periodOf(p.period).each;

    if (rules.emptied && free > 0n) {
      const mark = (free * BigInt(Math.round(rules.emptied.share * 1000))) / 1000n;
      if (before < mark && s.amount >= mark && s.amount <= free) {
        // above that the owner approved it
        m.empties = [
          ...m.empties.filter((e) => x.time - e.time <= rules.emptied.minutes * 60),
          { index: x.index, time: x.time },
        ];
        const near = new Set(m.empties.map((e) => e.index));
        add(
          "emptied",
          near.size >= rules.emptied.together ? "high" : "medium",
          near.size >= rules.emptied.together
            ? `${COUNT[near.size] ?? near.size} permissions were used up within ${rules.emptied.minutes} minutes: ${[...near].map((i) => labels[i]).join(", ")}.`
            : `“${label}” has paid ${euro(s.amount)} of the ${euro(free)} it can pay ${each} without you.`,
        );
      }
    }
    if (rules.burst) {
      last[x.index] = [...last[x.index].filter((t) => x.time - t <= rules.burst.minutes * 60), x.time];
      if (last[x.index].length === rules.burst.payments)
        add(
          "burst",
          "high",
          `“${label}” made ${rules.burst.payments} payments in ${rules.burst.minutes} minutes or less.`,
        );
    }
    const earlier = paid.get(x.payee) ?? [];
    if (rules.stranger && p.anyone && !earlier.length) {
      const big = x.amount * 1000n >= p.limit * BigInt(Math.round(rules.stranger.share * 1000));
      add(
        "stranger",
        big ? "high" : "low",
        `“${label}” can pay anyone, and paid ${euro(x.amount)} to ${to} for the first time.`,
      );
    }
    if (rules.unusual && earlier.length >= rules.unusual.after) {
      const usual = median(earlier.map((e) => e.amount));
      if (usual > 0n && x.amount * 10n >= usual * BigInt(Math.round(rules.unusual.times * 10)))
        add("unusual", "medium", `${to} got ${euro(x.amount)}. It usually gets about ${euro(usual)}.`);
    }
    if (rules.repeated && earlier.some((e) => e.amount === x.amount && x.time - e.time < rules.repeated.hours * 3600))
      add(
        "repeated",
        "medium",
        `${to} got ${euro(x.amount)} again, less than ${rules.repeated.hours} hours after the last time.`,
      );
    if (rules.hours) {
      const h = hourIn(x.time, rules.hours.zone);
      if (h < rules.hours.from || h >= rules.hours.to)
        add(
          "hours",
          "medium",
          `${euro(x.amount)} went to ${to} at ${h}:00 or later on ${dayOf(x.time)}, out of the hours from ${rules.hours.from}:00 to ${rules.hours.to}:00.`,
        );
    }
    paid.set(x.payee, [...earlier, { time: x.time, amount: x.amount }].slice(-50));
    return found;
  };
  /** What this permission has paid in one period, as far as anybody has seen. */
  return {
    see,
    spentIn: (index, window) => (spent[index].window === window ? spent[index].amount : 0n),
    lastWindow: (index) => spent[index].window,
    memory: () => plain(m),
  };
}
export const review = (payments, about) => {
  const w = watcher(about);
  return payments.flatMap(w.see);
};
