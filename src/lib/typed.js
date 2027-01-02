// What people write in a box for money, and what it means.
const MOST = 1e9;
// 1,250 or 1.250,50. After the other mark come decimals; after the same one, what may still become thousands.
const GROUPS = /^([1-9]\d{0,2}([,. ])\d{3}(?:\2\d{3})*)(?:[.,](\d{0,2})|(?!\2)[.,](\d{3,6}))?$/;
const PLAIN = /^(\d*)(?:[.,](\d{0,6}))?$/; // 1250, 12.5 or 12,50, and what is not thousands: 0.005, 1.2345 or 1250.005

/** The text to keep and the amount it stands for: null while there is none. Nothing at all when the text cannot be an amount. */
export function typedMoney(raw) {
  const text = raw
    .replace(/[€\s\u00a0]+/g, (c) => (/€/.test(c) ? "" : " "))
    .trim()
    .replace(/^0+(?=\d)/, "");
  const groups = GROUPS.exec(text);
  const [, whole, ...rest] = groups ?? PLAIN.exec(text) ?? [];
  if (whole === undefined) return null;
  const cents = (groups ? (rest[1] ?? rest[2]) : rest[0]) ?? "";
  if (!whole && !cents) return { text, value: null };
  const value = Number(`${whole.replace(/\D/g, "") || 0}.${cents || 0}`);
  return value < MOST ? { text, value } : null;
}

const number = (v, options) => {
  if (v === null || v === undefined || v === "") return "";
  const n = Number(v);
  return Number.isFinite(n)
    ? n.toLocaleString("en-GB", {
        minimumFractionDigits: Number.isInteger(n) ? 0 : 2,
        maximumFractionDigits: 6,
        ...options,
      })
    : String(v);
};
/** 1250.5 as 1,250.50, to read. */
export const shownMoney = (v) => number(v);
/** 1250.5 as 1250.50, to go on writing. */
export const plainMoney = (v) => number(v, { useGrouping: false });
