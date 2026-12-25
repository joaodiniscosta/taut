// The GitHub Action: checks policy files on every change and fails when one of
// them could cost more than you allow. See action.yml for the inputs.
import { appendFileSync, globSync, lstatSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { randomUUID } from "node:crypto";
import { basename, join } from "node:path";
import { asMarkdown, asText, check } from "../cli/check";

const input = (name) => (process.env[`INPUT_${name.toUpperCase()}`] ?? "").trim();
const number = (name, { whole = false } = {}) => { const v = input(name); if (!v) return null; const n = Number(v); if (!Number.isFinite(n) || n < 0 || (whole && (!Number.isInteger(n) || n < 1))) throw new Error(`“${name}” has to be a number, and not “${v}”.`); return n; };
const yes = (name) => { const v = input(name).toLowerCase(); if (!["", "true", "false"].includes(v)) throw new Error(`“${name}” has to be true or false, and not “${v}”.`); return v === "true"; };
/** What comes from a policy file is only text here, even if it looks like a command to GitHub. */
const say = (text) => { const end = randomUUID(); console.log(`::stop-commands::${end}\n${text}\n::${end}::`); };
const escape = (s) => String(s).replace(/%/g, "%25").replace(/\r/g, "%0D").replace(/\n/g, "%0A");
const property = (s) => escape(s).replace(/:/g, "%3A").replace(/,/g, "%2C");
const output = (name, value) => { if (process.env.GITHUB_OUTPUT) { const end = randomUUID(); appendFileSync(process.env.GITHUB_OUTPUT, `${name}<<${end}\n${value}\n${end}\n`); } };

try {
  const rules = { maxLoss: number("max-loss"), days: number("days", { whole: true }) ?? 30, allowAnyone: yes("allow-anyone"), maxValidDays: number("max-valid-days", { whole: true }), requireGuardian: yes("require-guardian") };
  const files = [...new Set(input("policy").split(/\s+/).filter(Boolean).flatMap((p) => globSync(p)))].sort();
  if (!files.length) throw new Error(`No policy file matches “${input("policy")}”.`);
  const results = []; const reports = input("reports"); if (reports) mkdirSync(reports, { recursive: true });
  for (const [i, file] of files.entries()) {
    try {
      if (!lstatSync(file).isFile()) throw new Error("This is a link or a folder, not a file."); // a change could make it lead anywhere
      const result = await check(readFileSync(file, "utf8"), rules); results.push(result);
      say(`${file}\n${asText(result)}\n`);
      for (const x of result.list.filter((y) => !y.ok)) console.log(`::error file=${property(file)},title=${property(x.name)}::${escape(x.says)}`);
      if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, `${asMarkdown(result, file)}\n`);
      if (reports) writeFileSync(join(reports, `${i + 1}-${basename(file).replace(/\.\w+$/, "")}.html`), result.report());
    } catch (error) {
      results.push({ ok: false, maxLoss: 0 }); say(`${file}\n${error.message}\n`);
      for (const problem of error.problems ?? [error.message]) console.log(`::error file=${property(file)},title=Not a valid policy::${escape(problem)}`);
      if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, `### ❌ ${file.replace(/[\\|`*_<>[\]]/g, "\\$&")} is not a valid policy\n\n${(error.problems ?? [error.message]).map((p) => `- ${p.replace(/[\\|`*_<>[\]]/g, "\\$&")}`).join("\n")}\n\n`);
    }
  }
  output("passed", String(results.every((r) => r.ok))); output("max-loss", String(Math.max(...results.map((r) => r.maxLoss))));
  process.exit(results.every((r) => r.ok) ? 0 : 1);
} catch (error) { console.log(`::error::${escape(error.message)}`); process.exit(1); }
