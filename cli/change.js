// What a change to a policy means, for people: as text, and as markdown for a
// pull request.
import { euro } from "../src/lib/money";
import { diff } from "../src/policy/diff";

/** Words from a file go in as code: there they cannot be a link, call for somebody by name, or hide. */
export const code = (s) =>
  `\`${
    String(s)
      .replace(/`/g, "'")
      .replace(/[\r\n|]/g, " ")
      .trim() || " "
  }\``;
const MARK = { true: "Wider", false: "Tighter", null: "Same" };
const ICON = { true: "🔺", false: "🔹", null: "▫️" };
export const headline = (d) =>
  d.state === "new"
    ? `A new policy that could cost up to ${euro(d.now.total)}`
    : d.state === "gone"
      ? `The policy is gone. It could cost up to ${euro(d.was.total)}`
      : d.was.total === d.now.total
        ? `The worst case stays at ${euro(d.now.total)}`
        : `The worst case goes from ${euro(d.was.total)} to ${euro(d.now.total)}`;

/** What the days hide: a limit that comes back every month costs the same as one that does not, until the second month. */
const life = (d) =>
  d.life && d.life.was !== d.life.now ? ` Over its whole life, from ${euro(d.life.was)} to ${euro(d.life.now)}.` : "";
export const changeText = (d) =>
  [
    `${headline(d)}, in ${d.days} days.${life(d)}`,
    ...(d.changes.length
      ? ["", ...d.changes.map((c) => `  ${MARK[c.wider].padEnd(8)} ${c.says}`)]
      : ["", "  Nothing that matters has changed."]),
    "",
  ].join("\n");

const line = (v) => (v === null ? "" : euro(v));
/** One policy of a pull request. `problem` says why the old or the new file could not be read. */
export function changeMarkdown({ file, from, before, after, days, problem }) {
  const title = `#### ${code(file)}${from && from !== file ? `, which was ${code(from)}` : ""}`;
  if (problem) return [title, "", problem, ""].join("\n");
  const d = diff(before, after, { days, quote: code });
  return [
    title,
    "",
    `**${headline(d)}**, in ${days} days.${life(d)}${d.now?.open ? ` ${euro(d.now.open)} of it could go to anyone.` : ""}`,
    "",
    ...(d.rows.length
      ? [
          "| Permission | Before | After |",
          "| --- | ---: | ---: |",
          ...d.rows.map((r) => `| ${code(r.label)} | ${line(r.was) || "new"} | ${line(r.now) || "gone"} |`),
          "",
        ]
      : []),
    ...(d.state === "changed" ? [...d.changes.map((c) => `- ${ICON[c.wider]} ${c.says}`), ""] : []),
    ...(d.state === "same" ? ["Nothing that matters has changed.", ""] : []),
  ].join("\n");
}
