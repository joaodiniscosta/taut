// What people write in a box for money, and what it means.
const MOST = 1e9;
const GROUPS = /^[1-9]\d{0,2}(?:[,. ]\d{3})+(?:[.,]\d{0,2})?$/; // 1,250 or 1.250,50
const PLAIN = /^\d*(?:[.,]\d{0,2})?$/; // 1250, 12.5 or 12,50
const SMALL = /^0?[.,]\d{0,6}$/; // 0.005: nothing starts with a zero and goes on with thousands

/** The text to keep and the amount it stands for: null while there is none. Nothing at all when the text cannot be an amount. */
export function typedMoney(raw) {
  const text = raw
    .replace(/[€\s\u00a0]+/g, (c) => (/€/.test(c) ? "" : " "))
    .trim()
    .replace(/^0+(?=\d)/, "");
  const groups = GROUPS.test(text);
  if (!groups && !PLAIN.test(text) && !SMALL.test(text)) return null;
  const cents = groups ? /[.,](\d{0,2})$/.exec(text) : /[.,](\d*)$/.exec(text);
  const whole = (cents ? text.slice(0, cents.index) : text).replace(/\D/g, "");
  if (whole === "" && !cents?.[1]) return { text, value: null };
  const value = Number(`${whole || 0}.${cents?.[1] || 0}`);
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
