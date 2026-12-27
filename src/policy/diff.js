// What a change to a policy means, in money. Compares two policy files and says
// what got wider and what got narrower, permission by permission.
import { worstCase } from "../chain/loss";
import { PERIODS, euro, fromMoney, toMoney } from "../lib/money";

const DAY = 86400;
const EACH = { once: "in total", day: "a day", week: "a week", month: "a month" };
const terms = (p) => {
  const limit = toMoney(p.limit);
  return {
    token: "t",
    anyone: p.anyone,
    limit,
    perPayment:
      p.perPayment === null || p.perPayment === "" || p.perPayment === undefined ? limit : toMoney(p.perPayment),
    approvalAfter:
      p.approvalAfter === null || p.approvalAfter === "" || p.approvalAfter === undefined
        ? limit
        : toMoney(p.approvalAfter),
    period: PERIODS.find((x) => x.id === p.period).seconds,
  };
};
/** The most a policy file could cost in that many days, whatever the account holds. */
export function costOf(file, days) {
  if (!file) return { total: 0, open: 0, parts: [] };
  const w = worstCase({
    permissions: file.permissions.map((p) => ({ ...terms(p), start: 0, end: file.valid * DAY })),
    balances: {},
    now: 0,
    until: days * DAY,
  });
  return { total: fromMoney(w.topped), open: fromMoney(w.open), parts: w.parts.map(fromMoney) };
}

const who = (p) => (p.anyone ? ["anyone"] : p.payees.map((x) => x.handle));
const same = (a, b) => who(a).join() === who(b).join();
/** Permissions are matched by name, and one that only changed its name by who and how often it pays. */
function pairs(before, after) {
  const left = before.map((p, i) => ({ p, i }));
  const out = after.map((p, i) => ({ now: p, n: i, was: null, w: null }));
  const take = (o, k) => {
    o.was = left[k].p;
    o.w = left[k].i;
    left.splice(k, 1);
  };
  for (const o of out) {
    const k = left.findIndex((x) => x.p.label === o.now.label);
    if (k >= 0) take(o, k);
  }
  for (const o of out)
    if (!o.was) {
      const k = left.findIndex((x) => same(x.p, o.now) && x.p.period === o.now.period);
      if (k >= 0) take(o, k);
    }
  return [...out, ...left.map(({ p, i }) => ({ now: null, n: null, was: p, w: i }))];
}

/**
 * `wider` is what lets more money out or takes a control away. That is what a
 * reviewer has to look at. `quote` marks the words that come from the file,
 * because they were written by whoever asks for the change.
 */
export function diff(before, after, { days = 30, quote = (s) => `“${s}”` } = {}) {
  const was = costOf(before, days);
  const now = costOf(after, days);
  const life = (file, valid) => costOf(file && { ...file, valid }, valid);
  const long = { was: life(before, before?.valid), now: life(after, after?.valid) };
  const even = before && after ? life(before, after.valid) : null;
  const changes = [];
  const add = (wider, says, permission = null) => changes.push({ wider, says, permission });
  const rows = pairs(before?.permissions ?? [], after?.permissions ?? []).map(({ now: a, n, was: b, w }) => {
    const row = {
      label: (a ?? b).label,
      was: b ? was.parts[w] : null,
      now: a ? now.parts[n] : null,
      state: !b ? "new" : !a ? "gone" : "kept",
    };
    const name = quote(row.label);
    const list = (l) => l.map((x) => (x === "anyone" ? x : quote(x))).join(", ");
    if (!b)
      add(true, `${name} is new. It can pay ${list(who(a))}, up to ${euro(a.limit)} ${EACH[a.period]}.`, row.label);
    else if (!a) add(false, `${name} is gone.`, row.label);
    else {
      if (a.label !== b.label) add(null, `${quote(b.label)} is now called ${name}.`, row.label);
      if (a.anyone !== b.anyone)
        add(
          a.anyone,
          a.anyone ? `${name} can now pay anyone.` : `${name} can no longer pay anyone, only ${list(who(a))}.`,
          row.label,
        );
      else if (!a.anyone) {
        const more = who(a).filter((x) => !who(b).includes(x));
        const less = who(b).filter((x) => !who(a).includes(x));
        if (more.length) add(true, `${name} can now also pay ${list(more)}.`, row.label);
        if (less.length) add(false, `${name} can no longer pay ${list(less)}.`, row.label);
      }
      const x = terms(a);
      const y = terms(b);
      if (x.limit !== y.limit || x.period !== y.period) {
        // What costs the same in thirty days can cost three times as much in ninety.
        const [more, less] = [
          [row.now, row.was],
          [long.now.parts[n], even.parts[w]],
          x.period === y.period ? [x.limit, y.limit] : [0, 0],
        ].find(([p, q]) => p !== q) ?? [0, 0];
        add(
          more === less ? null : more > less,
          `The limit of ${name} goes from ${euro(b.limit)} ${EACH[b.period]} to ${euro(a.limit)} ${EACH[a.period]}.`,
          row.label,
        );
      }
      const cap = (t) => (t.perPayment < t.limit ? t.perPayment : null);
      if (cap(x) !== cap(y))
        add(
          cap(x) === null || (cap(y) !== null && cap(x) > cap(y)),
          cap(x) === null
            ? `${name} has no cap per payment any more.`
            : `The cap per payment of ${name} is ${euro(cap(x))}${cap(y) === null ? "" : `, and was ${euro(cap(y))}`}.`,
          row.label,
        );
      const ask = (t) => (t.approvalAfter < t.limit ? t.approvalAfter : null);
      if (ask(x) !== ask(y))
        add(
          ask(x) === null || (ask(y) !== null && ask(x) > ask(y)),
          ask(x) === null
            ? `${name} never has to ask the owner any more.`
            : `${name} asks the owner above ${euro(ask(x))}${ask(y) === null ? "" : `, and it was ${euro(ask(y))}`}.`,
          row.label,
        );
    }
    return row;
  });
  if (before && after) {
    if (after.valid !== before.valid)
      add(after.valid > before.valid, `The policy is valid for ${after.valid} days, and it was ${before.valid}.`);
    if (after.guardian !== before.guardian)
      add(
        before.guardian !== null,
        !after.guardian
          ? "Nobody but the owner can stop it any more: the guardian is gone."
          : before.guardian
            ? `The guardian is now ${after.guardian}, and it was ${before.guardian}.`
            : `It has a guardian now: ${after.guardian}.`,
      );
  }
  return {
    days,
    state: !before ? "new" : !after ? "gone" : changes.length ? "changed" : "same",
    was: before ? was : null,
    now: after ? now : null,
    life: before && after ? { was: long.was.total, now: long.now.total } : null,
    rows,
    changes,
    wider: changes.some((c) => c.wider),
  };
}
