export const toMoney = (n) => BigInt(Math.round(Number(n) * 1e6));
/** An amount somebody is still writing. What is not a number yet lets nothing out, and `missing` of the session says so before anything is signed. */
export const readMoney = (v) => (Number.isFinite(Number(v)) ? toMoney(v || 0) : 0n);
/** A number on its way to another one, never outside the two: a frame can carry a time from before the start. */
export const onTheWay = (from, to, k) => {
  const t = Math.min(1, Math.max(0, k));
  return t === 1 ? to : Math.round(from + (to - from) * (1 - (1 - t) ** 3));
};
export const fromMoney = (v) => Number(v) / 1e6;
/** What came out of a sum or a product, as the token holds it: six decimals, and no 0.30000000000000004. */
export const exact = (n) => fromMoney(toMoney(n));
/** 1,250 or 12.50: cents only when there are any, and what is under a cent too. 5.005 goes as 5.0050, because three digits after one mark are thousands to whoever reads it, and to this app. */
export const written = (n, options) =>
  n
    .toLocaleString("en-GB", {
      minimumFractionDigits: Number.isInteger(n) ? 0 : 2,
      maximumFractionDigits: 6,
      ...options,
    })
    .replace(/^[1-9]\d{0,2}\.\d{3}$/, "$&0");
export const euro = (v) => `€${written(typeof v === "bigint" ? fromMoney(v) : Number(v))}`;
const DAY = 86400;
export const PERIODS = [
  { id: "once", seconds: 0, each: "in total" },
  { id: "day", seconds: DAY, each: "a day" },
  { id: "week", seconds: 7 * DAY, each: "a week" },
  { id: "month", seconds: 30 * DAY, each: "a month" },
];
/** The period that a policy file, or the editor, calls by this name. */
export const periodCalled = (id) => PERIODS.find((p) => p.id === id);
const UNITS = [
  ["day", DAY],
  ["hour", 3600],
  ["minute", 60],
  ["second", 1],
];
/** A policy signed somewhere else can have any period. One that has no name here is said as it is: "in total" would hide that it comes back. */
export const periodOf = (seconds) =>
  PERIODS.find((p) => p.seconds === seconds) ??
  (() => {
    const [name, size] = UNITS.find(([, n]) => seconds % n === 0);
    const n = seconds / size;
    return { id: "other", seconds, each: n === 1 ? `every ${name}` : `every ${n} ${name}s` };
  })();
/** With its year: a policy for a year ends on the day it was signed, one year later. */
export const dayOf = (time) =>
  new Date(time * 1000).toLocaleDateString("en-GB", { day: "numeric", month: "long", year: "numeric" });
export const momentOf = (time) =>
  new Date(time * 1000).toLocaleString("en-GB", {
    day: "2-digit",
    month: "short",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
  });
