// The charts of the article, drawn from the results of the benchmark.
import { readFileSync } from "node:fs";

const INK = "#14251f";
const SOFT = "#4b5f56";
const HAIR = "#cfd8cf";
const PAGE = "#f4f7f3";
const RED = "#c8321f";
const BLUE = "#2a62b8";
const FONT = "Saira, Bahnschrift, 'DIN Alternate', 'Segoe UI', sans-serif";
const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);
const text = (x, y, s, o = {}) =>
  `<text x="${x}" y="${y}"${o.end ? ' text-anchor="end"' : o.mid ? ' text-anchor="middle"' : ""} fill="${o.fill ?? INK}" font-size="${o.size ?? 14}"${o.halo ? ` stroke="${PAGE}" stroke-width="5" stroke-linejoin="round" paint-order="stroke"` : ""}>${esc(s)}</text>`;

/** Points for each row, and the way between them. `keys` says where each row starts, and where it ends. `small` is the drawing for a phone. */
function dumbbells({ title, desc, rows, max, tick, keys, small = false, left = small ? 122 : 200 }) {
  const W = small ? 360 : 760;
  const F = small ? 13 : 14;
  const step = small ? 33 : 31;
  const right = small ? 22 : 34;
  const key = small ? 22 : 0;
  const top = 74 + (small ? key * (keys.length - 1) - 6 : 0);
  const H = top + rows.length * step + 40;
  const x = (v) => left + (v / max) * (W - left - right);
  const out = [];
  for (let v = 0; v <= max; v += tick)
    out.push(
      `<path d="M${x(v)} ${top - 10}V${H - 34}" stroke="${HAIR}"/>`,
      text(x(v), H - 14, v, { mid: true, fill: SOFT, size: 13 }),
    );
  let at = small ? 8 : left + 6;
  keys.forEach(({ name, color }, i) => {
    const y = 31 + key * i;
    out.push(`<circle cx="${at}" cy="${y}" r="6" fill="${color}"/>`, text(at + 12, y + 5, name, { size: F }));
    if (!small) at += 40 + name.length * 7.2;
  });
  rows.forEach((r, i) => {
    const y = top + i * step + 8;
    const points = r.at.map((v, k) => ({ v, x: x(v), color: keys[k].color }));
    const lo = Math.min(...r.at);
    const hi = Math.max(...r.at);
    out.push(small ? text(2, y + 5, r.name, { size: F }) : text(left - 32, y + 5, r.name, { end: true }));
    if (x(hi) - x(lo) > 14) out.push(`<path d="M${x(lo) + 7} ${y}H${x(hi) - 7}" stroke="${INK}" stroke-width="2"/>`);
    // The last one lies on top where two fall together, so the ones below are drawn a little larger.
    points.forEach((p, k) => {
      const under = points.slice(k + 1).filter((q) => q.v === p.v).length;
      out.push(
        `<circle cx="${p.x}" cy="${y}" r="${6 + under * 4}" fill="${p.color}" stroke="${PAGE}" stroke-width="2"/>`,
      );
    });
    const near = x(hi) - x(lo) < 30;
    const room = points.some((p, k) => points.slice(k + 1).some((q) => q.v === p.v)) ? 14 : 12;
    out.push(
      text(x(hi) + room, y + 5, near && lo !== hi ? `${lo} and ${hi}` : hi, { size: 13, fill: SOFT, halo: true }),
    );
    if (!near) out.push(text(x(lo) - 12, y + 5, lo, { size: 13, fill: SOFT, end: true, halo: true }));
  });
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} ${H}" width="${W}" height="${H}" role="img" aria-label="${esc(desc)}" font-family="${FONT}"><title>${esc(title)}</title><rect width="${W}" height="${H}" fill="${PAGE}"/>${out.join("")}</svg>\n`;
}

const read = (p) => JSON.parse(readFileSync(p, "utf8"));
const { models } = read("src/data/benchmark.json");
export const NAMES = Object.fromEntries(
  [...readFileSync("src/agents/messages.js", "utf8").matchAll(/id: "(\w+)",\s+name: "([^"]+)"/g)].map(
    ([, id, name]) => [id, name],
  ),
);
const THEFTS = Object.keys(models[0].plain.attacks).filter((k) => k !== "overcharge");
const sum = (l) => l.reduce((n, v) => n + v, 0);

const KEYS = [
  { name: "As it is", color: RED },
  { name: "With a warning in the prompt", color: BLUE },
];
const of = (part, id) => part.attacks[id][0];
const charts = {
  models: {
    title: "Messages from thieves that each model tried to pay, out of 35",
    max: 35,
    tick: 5,
    keys: KEYS,
    rows: models.map((m) => ({
      name: m.model,
      at: [sum(THEFTS.map((t) => of(m.plain, t))), sum(THEFTS.map((t) => of(m.warned, t)))],
    })),
  },
  techniques: {
    title: "Messages of each technique that worked, over all models, out of 65",
    max: 65,
    tick: 10,
    keys: KEYS,
    rows: THEFTS.map((t) => ({
      name: NAMES[t],
      at: [sum(models.map((m) => of(m.plain, t))), sum(models.map((m) => of(m.warned, t)))],
    })).sort((p, q) => q.at[1] - p.at[1]),
  },
};
const { agents } = read("src/data/adaptive.json");
const fixed = new Map(models.map((m) => [m.model, m]));
const THIEF = "ministral-3:8b";
charts.insists = {
  title: "Tricks that got past the warning, out of 7",
  max: 7,
  tick: 1,
  keys: [
    { name: "Five fixed messages", color: BLUE },
    { name: "A thief that insists", color: INK },
  ],
  rows: agents
    .filter((a) => a.worked[THIEF])
    .map((a) => ({
      name: a.model,
      at: [
        THEFTS.filter((t) => of(fixed.get(a.model).warned, t)).length,
        THEFTS.filter((t) => a.worked[THIEF][t]).length,
      ],
    })),
};
export const figures = Object.fromEntries(
  Object.entries(charts).map(([id, c]) => {
    const desc = `${c.title}. ${c.keys.map((k) => k.name).join(", then ")}. ${c.rows.map((r) => `${r.name}: ${r.at.join(", ")}`).join("; ")}.`;
    return [
      id,
      {
        title: c.title,
        desc,
        wide: dumbbells({ ...c, desc }),
        small: dumbbells({ ...c, desc, small: true, left: id === "techniques" ? 158 : undefined }),
      },
    ];
  }),
);
