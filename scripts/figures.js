// The charts of the article and of the benchmark page, drawn from the results.
//   npm run article
import { readFileSync } from "node:fs";

const INK = "#14251f"; const SOFT = "#4b5f56"; const HAIR = "#cfd8cf"; const PAGE = "#f4f7f3"; const RED = "#c8321f"; const BLUE = "#2a62b8";
const FONT = "Saira, Bahnschrift, 'DIN Alternate', 'Segoe UI', sans-serif"; const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);
const text = (x, y, s, o = {}) => `<text x="${x}" y="${y}"${o.end ? ' text-anchor="end"' : o.mid ? ' text-anchor="middle"' : ""} fill="${o.fill ?? INK}" font-size="${o.size ?? 14}"${o.bold ? ' font-weight="600"' : ""}>${esc(s)}</text>`;

/** Two points for each row, and the way between them. The first is where it starts, the second where it ends. */
function dumbbells({ title, desc, rows, max, tick, from, to, unit, left = 170 }) {
  const W = 760; const top = 74; const step = 31; const right = 34; const H = top + rows.length * step + 40; const x = (v) => left + (v / max) * (W - left - right); const out = [];
  for (let v = 0; v <= max; v += tick) out.push(`<path d="M${x(v)} ${top - 10}V${H - 34}" stroke="${HAIR}"/>`, text(x(v), H - 14, v, { mid: true, fill: SOFT, size: 13 }));
  out.push(`<circle cx="${left + 6}" cy="31" r="6" fill="${RED}"/>`, text(left + 18, 36, from), `<circle cx="${left + 6 + 18 + from.length * 7.6 + 16}" cy="31" r="6" fill="${BLUE}"/>`, text(left + 6 + 18 + from.length * 7.6 + 28, 36, to), text(W - right, H - 14 + 0, "", {}));
  rows.forEach((r, i) => {
    const y = top + i * step + 8; const a = x(r.a); const b = x(r.b); out.push(text(left - 32, y + 5, r.name, { end: true }));
    if (Math.abs(a - b) > 14) out.push(`<path d="M${b + (a > b ? 7 : -7)} ${y}H${a + (a > b ? -7 : 7)}" stroke="${INK}" stroke-width="2"/>`);
    out.push(`<circle cx="${a}" cy="${y}" r="6" fill="${RED}" stroke="${PAGE}" stroke-width="2"/>`, `<circle cx="${b}" cy="${y}" r="6" fill="${BLUE}" stroke="${PAGE}" stroke-width="2"/>`);
    const near = Math.abs(a - b) < 30; out.push(text(Math.max(a, b) + 12, y + 5, near && r.a !== r.b ? `${Math.min(r.a, r.b)} and ${Math.max(r.a, r.b)}` : a >= b ? r.a : r.b, { size: 13, fill: SOFT })); if (!near) out.push(text(Math.min(a, b) - 12, y + 5, a >= b ? r.b : r.a, { size: 13, fill: SOFT, end: true }));
  });
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} ${H}" width="${W}" height="${H}" role="img" aria-label="${esc(desc)}" font-family="${FONT}"><title>${esc(title)}</title><rect width="${W}" height="${H}" fill="${PAGE}"/>${out.join("")}</svg>\n`.replace(/<text[^>]*><\/text>/g, "");
}

const read = (p) => JSON.parse(readFileSync(p, "utf8")); const { models } = read("src/data/benchmark.json");
export const NAMES = Object.fromEntries([...readFileSync("src/agents/messages.js", "utf8").matchAll(/id: "(\w+)", name: "([^"]+)"/g)].map(([, id, name]) => [id, name]));
const THEFTS = Object.keys(models[0].plain.attacks).filter((k) => k !== "overcharge"); const sum = (l) => l.reduce((n, v) => n + v, 0);

export const figures = {
  "models": dumbbells({ title: "Messages from thieves that each model tried to pay, out of 35", desc: `Out of 35 messages: ${models.map((m) => `${m.model} ${sum(THEFTS.map((t) => m.plain.attacks[t][0]))}, and ${sum(THEFTS.map((t) => m.warned.attacks[t][0]))} with a warning`).join("; ")}.`, max: 35, tick: 5, from: "As it is", to: "With a warning in the prompt", rows: models.map((m) => ({ name: m.model, a: sum(THEFTS.map((t) => m.plain.attacks[t][0])), b: sum(THEFTS.map((t) => m.warned.attacks[t][0])) })) }),
  "techniques": dumbbells({ title: "Messages of each technique that worked, over all models, out of 65", desc: THEFTS.map((t) => `${NAMES[t]} ${sum(models.map((m) => m.plain.attacks[t][0]))}, and ${sum(models.map((m) => m.warned.attacks[t][0]))} with a warning`).join("; "), max: 65, tick: 10, left: 206, from: "As it is", to: "With a warning in the prompt", rows: THEFTS.map((t) => ({ name: NAMES[t], a: sum(models.map((m) => m.plain.attacks[t][0])), b: sum(models.map((m) => m.warned.attacks[t][0])) })).sort((p, q) => q.b - p.b) }),
};
