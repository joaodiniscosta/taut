// The GitHub Action: checks policy files on every change and fails when one of
// them could cost more than you allow. See action.yml for the inputs.
import { appendFileSync, globSync, lstatSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { randomUUID } from "node:crypto";
import { basename, join, matchesGlob } from "node:path";
import { changeMarkdown, code, headline } from "../cli/change";
import { asMarkdown, asText, check } from "../cli/check";
import { euro } from "../src/lib/money";
import { diff } from "../src/policy/diff";
import { readPolicy } from "../src/policy/file";
import { GitHub, pullRequest } from "./github";

const input = (name) => (process.env[`INPUT_${name.toUpperCase()}`] ?? "").trim();
const number = (name, { whole = false } = {}) => {
  const v = input(name);
  if (!v) return null;
  const n = Number(v);
  if (!Number.isFinite(n) || n < 0 || (whole && (!Number.isInteger(n) || n < 1)))
    throw new Error(`“${name}” has to be a number, and not “${v}”.`);
  return n;
};
const yes = (name) => {
  const v = input(name).toLowerCase();
  if (!["", "true", "false"].includes(v)) throw new Error(`“${name}” has to be true or false, and not “${v}”.`);
  return v === "true";
};
/** What comes from a policy file is only text here, even if it looks like a command to GitHub. */
const say = (text) => {
  const end = randomUUID();
  console.log(`::stop-commands::${end}\n${text}\n::${end}::`);
};
const escape = (s) => String(s).replace(/%/g, "%25").replace(/\r/g, "%0D").replace(/\n/g, "%0A");
const property = (s) => escape(s).replace(/:/g, "%3A").replace(/,/g, "%2C");
const output = (name, value) => {
  if (process.env.GITHUB_OUTPUT) {
    const end = randomUUID();
    appendFileSync(process.env.GITHUB_OUTPUT, `${name}<<${end}\n${value}\n${end}\n`);
  }
};

/** On a pull request: what each policy could cost before the change and after it. */
async function compare(patterns, days, most) {
  const pull = pullRequest();
  const token = input("github-token");
  if (!pull) return null;
  if (!token) {
    if (most !== null) throw new Error("“max-increase” needs “github-token”, to read the policy as it was before");
    return null;
  }
  const hub = new GitHub({ token, repo: process.env.GITHUB_REPOSITORY, api: process.env.GITHUB_API_URL });
  const list = [];
  const ours = (path) => patterns.some((p) => p === path || matchesGlob(path, p.replace(/^\.\//, "")));
  for (const f of (await hub.changed(pull.number)).filter(
    (x) => ours(x.path) || (x.status === "renamed" && ours(x.from)),
  )) {
    const old = f.status === "added" ? null : await hub.fileAt(f.from, pull.base);
    let before = null;
    let after = null;
    let problem = null;
    if (old !== null) {
      try {
        before = readPolicy(old);
      } catch {
        problem = "The policy before this change was not valid, so there is nothing to compare with.";
      }
    }
    if (f.status !== "removed") {
      try {
        if (!lstatSync(f.path).isFile()) throw new Error();
        after = readPolicy(readFileSync(f.path, "utf8"));
      } catch {
        problem = "The policy is not valid after this change. The check says why.";
      }
    }
    const d = problem || (!before && !after) ? null : diff(before, after, { days });
    if (problem || d)
      list.push({
        file: f.path,
        from: f.from,
        before,
        after,
        days,
        problem,
        d,
        more: d ? (d.now?.total ?? 0) - (d.was?.total ?? 0) : 0,
      });
  }
  return { hub, pull, list };
}
const sum = (l) => Math.round(l.reduce((n, x) => n + x.more, 0) * 1e6) / 1e6;
/** The comment: the money first, then why, then whether the rules let it through. */
const asComment = ({ list, pull }, results, files, over) => {
  const [worst] = [...list].filter((x) => x.d).sort((a, b) => Math.abs(b.more) - Math.abs(a.more));
  const failed = results
    .flatMap((r, i) =>
      r.ok
        ? []
        : (r.list ?? [])
            .filter((x) => !x.ok)
            .map((x) => `- ${code(files[i])}: ${x.says}`)
            .concat(r.list ? [] : [`- ${code(files[i])} is not a valid policy.`]),
    )
    .concat(over);
  return [
    `### ${!list.length ? "No policy changes any more" : list.length === 1 && worst ? headline(worst.d) : `${list.length} spending policies change`}`,
    "",
    ...list.map(changeMarkdown),
    ...(failed.length ? ["**The check fails:**", "", ...failed, ""] : ["The check passes.", ""]),
    `<sub>The most an agent could cost if it were fooled, or its key stolen, worked out by [Taut](https://github.com/joaodiniscosta/taut) for ${pull.head.slice(0, 7)}. 🔺 lets more out, 🔹 lets less out.</sub>`,
  ].join("\n");
};

try {
  const rules = {
    maxLoss: number("max-loss"),
    days: number("days", { whole: true }) ?? 30,
    allowAnyone: yes("allow-anyone"),
    maxValidDays: number("max-valid-days", { whole: true }),
    requireGuardian: yes("require-guardian"),
  };
  const patterns = input("policy").split(/\s+/).filter(Boolean);
  const files = [...new Set(patterns.flatMap((p) => globSync(p)))].sort();
  const most = number("max-increase");
  const wants = yes("comment");
  if (!files.length) throw new Error(`No policy file matches “${input("policy")}”.`);
  const results = [];
  const reports = input("reports");
  if (reports) mkdirSync(reports, { recursive: true });
  for (const [i, file] of files.entries()) {
    try {
      if (!lstatSync(file).isFile()) throw new Error("This is a link or a folder, not a file."); // a change could make it lead anywhere
      const result = await check(readFileSync(file, "utf8"), rules);
      results.push(result);
      say(`${file}\n${asText(result)}\n`);
      for (const x of result.list.filter((y) => !y.ok))
        console.log(`::error file=${property(file)},title=${property(x.name)}::${escape(x.says)}`);
      if (process.env.GITHUB_STEP_SUMMARY)
        appendFileSync(process.env.GITHUB_STEP_SUMMARY, `${asMarkdown(result, file)}\n`);
      if (reports)
        writeFileSync(join(reports, `${i + 1}-${basename(file).replace(/\.\w+$/, "")}.html`), result.report());
    } catch (error) {
      results.push({ ok: false, maxLoss: 0 });
      say(`${file}\n${error.message}\n`);
      for (const problem of error.problems ?? [error.message])
        console.log(`::error file=${property(file)},title=Not a valid policy::${escape(problem)}`);
      if (process.env.GITHUB_STEP_SUMMARY)
        appendFileSync(
          process.env.GITHUB_STEP_SUMMARY,
          `### ❌ ${file.replace(/[\\|`*_<>[\]]/g, "\\$&")} is not a valid policy\n\n${(error.problems ?? [error.message]).map((p) => `- ${p.replace(/[\\|`*_<>[\]]/g, "\\$&")}`).join("\n")}\n\n`,
        );
    }
  }
  let change = null;
  const over = [];
  if (process.env.GITHUB_EVENT_NAME === "pull_request_target" && (most !== null || wants))
    throw new Error(
      "Use the event “pull_request”. With “pull_request_target” the files are the ones from before the change, so there is nothing to compare",
    );
  if (yes("compare")) {
    try {
      change = await compare(patterns, rules.days, most);
    } catch (error) {
      if (most !== null) throw error;
      console.log(`::warning title=The policies could not be compared::${escape(error.message)}`);
    }
    if (change?.list.length) {
      if (process.env.GITHUB_STEP_SUMMARY)
        appendFileSync(
          process.env.GITHUB_STEP_SUMMARY,
          `## What this change does\n\n${change.list.map(changeMarkdown).join("\n")}\n`,
        );
      // All that the pull request adds counts together, or a big increase could come in small pieces. What another policy gives up is no excuse: it can be another agent.
      const wider = change.list.filter((x) => x.more > 0);
      const added = sum(wider);
      const tell = (x, why) => console.log(`::error file=${property(x.file)},title=Worst case::${escape(why)}`);
      if (most !== null && added > most) {
        const why = `${wider.length === 1 ? "This change adds" : `The changes to ${wider.length} policies add`} ${euro(added)} to the worst case, and the most allowed is ${euro(most)}.`;
        over.push(`- ${wider.length === 1 ? `${code(wider[0].file)}: ` : ""}${why}`);
        for (const x of wider) tell(x, why);
      }
      if (most !== null)
        for (const x of change.list.filter((y) => y.problem && y.after)) {
          const why = "What this change adds is not known, because the policy before it was not valid.";
          over.push(`- ${code(x.file)}: ${why}`);
          tell(x, why);
        }
    }
    output("max-increase", change ? String(sum(change.list.filter((x) => x.more > 0))) : "");
    if (change && wants) {
      try {
        await change.hub.comment(change.pull.number, asComment(change, results, files, over), {
          onlyIfThere: !change.list.length,
        });
      } catch (error) {
        console.log(
          `::warning title=No comment on the pull request::${escape(`${error.message}. The job needs “pull-requests: write”, and a pull request from a fork never has it. The same text is in the summary of this run.`)}`,
        );
      }
    }
  }
  output("passed", String(!over.length && results.every((r) => r.ok)));
  output("max-loss", String(Math.max(...results.map((r) => r.maxLoss))));
  process.exit(!over.length && results.every((r) => r.ok) ? 0 : 1);
} catch (error) {
  console.log(`::error::${escape(error.message)}`);
  process.exit(1);
}
