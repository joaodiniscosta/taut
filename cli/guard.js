// What the contract cannot tell: whether a bill was paid already, or is dearer
// than it should be. Both go to a payee on the list, inside the limit. So before
// the agent signs, this looks for it, and asks a person.
//
// It stands around the agent, in the program that has its key. It stops an agent
// that was fooled. It does not stop a thief who took the key: for that there is
// only the limit.
import { readFileSync, renameSync, writeFileSync } from "node:fs";
import { windowAt } from "../src/chain/loss";
import { euro, periodOf } from "../src/lib/money";
import { median } from "../src/monitor/rules";

const DAY = 86400;
const KEPT = 200;
export const DEARER = 15n; // tenths of what a payee usually gets
/** How long the same amount to the same payee looks like the same bill: most of a period, or a week when there is none. */
/** A bill sent twice may come back with a cent more, on purpose or not. One part in forty is still the same bill. */
const alike = (a, b) => (a > b ? a - b : b - a) * 40n <= (a > b ? a : b);
const samebill = (p) => (p.period ? Math.floor((p.period * 4) / 5) : 7 * DAY);

export class Guard {
  /** `path` is where it writes what was paid, so that starting again does not make it forget. `null` is nowhere. */
  constructor({ digest, permissions, labels, path = null, say = console.error }) {
    Object.assign(this, { digest, permissions, labels, path, say, paid: [] });
    if (path) {
      try {
        const s = JSON.parse(readFileSync(path, "utf8"));
        if (s.policy === digest)
          this.paid = s.paid.map((x) => ({
            time: Number(x.time),
            index: Number(x.index),
            payee: x.payee,
            amount: BigInt(x.amount),
          }));
      } catch (error) {
        if (error.code !== "ENOENT") say(`taut: ${path} could not be read, so earlier payments are not known.`);
      }
    }
  }
  remember(x) {
    this.paid = [...this.paid, { time: x.time, index: x.index, payee: x.payee, amount: x.amount }].slice(-KEPT);
    if (!this.path) return;
    try {
      writeFileSync(
        `${this.path}.new`,
        JSON.stringify({ policy: this.digest, paid: this.paid }, (_, v) => (typeof v === "bigint" ? String(v) : v)),
        { mode: 0o600 },
      );
      renameSync(`${this.path}.new`, this.path);
    } catch {
      this.say(
        `taut: ${this.path} could not be written. After a restart, a bill that was paid already will not be noticed.`,
      );
      this.path = null;
    }
  }
  /** What the contract counted in this period and nobody here remembers. */
  unknown(index, spent, now) {
    const w = windowAt(this.permissions[index], now);
    const known = this.paid
      .filter((x) => x.index === index && windowAt(this.permissions[index], x.time) === w)
      .reduce((n, x) => n + x.amount, 0n);
    return spent > known ? spent - known : 0n;
  }
  /** Why a person should look at this payment first, or `null`. A price for one request can repeat as often as it likes, a bill cannot. */
  doubt({ index, payee, name, amount, spent, now, api = false }) {
    const p = this.permissions[index];
    const label = this.labels[index];
    const each = periodOf(p.period).each;
    const earlier = this.paid.filter((x) => x.payee === payee);
    const free = p.approvalAfter < p.limit ? p.approvalAfter : p.limit;
    if (!api) {
      const same = earlier.findLast((x) => alike(x.amount, amount) && now - x.time < samebill(p));
      if (same)
        return same.amount === amount
          ? `${name} already got exactly ${euro(amount)}, ${ago(now - same.time)}. This may be the same bill again.`
          : `${name} already got ${euro(same.amount)}, ${ago(now - same.time)}, and now wants ${euro(amount)}. This may be the same bill again.`;
      const gap = this.unknown(index, spent, now);
      if (gap > 0n)
        return `“${label}” already paid ${euro(gap)} in this period that this program knows nothing about. This may be a bill that was paid already.`;
    }
    const usual = earlier.length >= 3 ? median(earlier.map((x) => x.amount)) : 0n;
    if (usual > 0n && amount * 10n >= usual * DEARER)
      return `${name} usually gets about ${euro(usual)}, and now wants ${euro(amount)}.`;
    if (api && amount * 2n > free)
      return `One request would cost ${euro(amount)}, more than half of the ${euro(free)} that “${label}” can pay ${each}.`;
    return null;
  }
}
const ago = (s) =>
  s < 120
    ? "a moment ago"
    : s < 7200
      ? `${Math.round(s / 60)} minutes ago`
      : s < 2 * DAY
        ? `${Math.round(s / 3600)} hours ago`
        : `${Math.round(s / DAY)} days ago`;
