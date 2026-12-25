export const toMoney = (n) => BigInt(Math.round(Number(n) * 1e6));
/** A number on its way to another one, never outside the two: a frame can carry a time from before the start. */
export const onTheWay = (from, to, k) => { const t = Math.min(1, Math.max(0, k)); return t === 1 ? to : Math.round(from + (to - from) * (1 - (1 - t) ** 3)); };
export const fromMoney = (v) => Number(v) / 1e6;
/** €1,250 or €12.50: cents only when there are any. */
export const euro = (v) => {
  const n = typeof v === "bigint" ? fromMoney(v) : Number(v);
  return `€${n.toLocaleString("en-GB", { minimumFractionDigits: Number.isInteger(n) ? 0 : 2, maximumFractionDigits: 2 })}`;
};
const DAY = 86400;
export const PERIODS = [
  { id: "once", seconds: 0, each: "in total" },
  { id: "day", seconds: DAY, each: "a day" },
  { id: "week", seconds: 7 * DAY, each: "a week" },
  { id: "month", seconds: 30 * DAY, each: "a month" },
];
export const periodOf = (seconds) => PERIODS.find((p) => p.seconds === seconds) ?? PERIODS[0];
export const dayOf = (time) => new Date(time * 1000).toLocaleDateString("en-GB", { day: "numeric", month: "long" });
export const momentOf = (time) => new Date(time * 1000).toLocaleString("en-GB", { day: "2-digit", month: "short", hour: "2-digit", minute: "2-digit", second: "2-digit" });
