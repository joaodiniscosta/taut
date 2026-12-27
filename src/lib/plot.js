// The exposure as a drawing: the same one on the page and in the report.
import { euro, fromMoney } from "./money";

const nice = (max) => {
  const e = 10 ** Math.floor(Math.log10(max || 1));
  const m = [1, 2, 2.5, 5, 10].find((k) => k * e * 4 >= max) ?? 10;
  return m * e;
};

const amount = (v) => (typeof v === "bigint" ? fromMoney(v) : v);

/** Steps, because a limit opens all at once when its period starts. */
export function plot({
  curve: raw,
  series: taken = [],
  width,
  height,
  left: margin,
  right = 14,
  top = 14,
  bottom = 30,
}) {
  const curve = raw.map((d) => ({ ...d, total: amount(d.total), open: amount(d.open) }));
  const series = taken.map((s) => ({ ...s, taken: amount(s.taken) }));
  const days = curve.length;
  const max = Math.max(1, ...curve.map((d) => d.total));
  const tick = nice(max);
  const high = Math.max(tick, Math.ceil(max / tick) * tick);
  const left = margin ?? Math.max(58, Math.round(16 + 7.6 * euro(high).length)); // room for the longest amount on the side
  const x = (day) => left + (day / days) * (width - left - right);
  const y = (v) => height - bottom - (v / high) * (height - top - bottom);
  // Day d is spent between d-1 and d.
  const path = (key) =>
    curve
      .map(
        (d, i) =>
          `${i ? "L" : "M"}${x(d.day - 1).toFixed(1)} ${y(d[key]).toFixed(1)}L${x(d.day).toFixed(1)} ${y(d[key]).toFixed(1)}`,
      )
      .join("");
  const ticks = [];
  for (let v = 0; v <= high + 1e-9; v += tick) ticks.push({ v, y: y(v) });
  const every = [1, 2, 5, 7, 10, 14, 30, 60, 90].find((k) => days / k <= Math.max(3, (width - left) / 74)) ?? 90;
  const marks = [];
  for (let d = 0; d <= days; d += every) marks.push({ d, x: x(d) });
  return {
    x,
    y,
    curve,
    left,
    right,
    top,
    bottom,
    width,
    height,
    days,
    high,
    total: path("total"),
    open: path("open"),
    ticks,
    marks,
    dots: series.filter((s) => s.day > 0).map((s) => ({ ...s, cx: x(s.day - 0.5), cy: y(s.taken) })),
  };
}
