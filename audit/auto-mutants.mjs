// Mutants made by rule instead of by hand, so that nobody chooses only the ones that get noticed.
//   node audit/auto-mutants.mjs        (needs forge, see scripts/forge.js)
import { spawn } from "node:child_process";
import { cpSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { forge } from "../scripts/forge.js";

const SWAPS = [
  [/ < /g, " <= "],
  [/ <= /g, " < "],
  [/ > /g, " >= "],
  [/ >= /g, " > "],
  [/ == /g, " != "],
  [/ != /g, " == "],
  [/ && /g, " || "],
  [/ \|\| /g, " && "],
  [/ \+ /g, " - "],
  [/ - /g, " + "],
  [/ \* /g, " / "],
  [/ \/ /g, " * "],
  [/\btrue\b/g, "false"],
  [/\bfalse\b/g, "true"],
  [/msg\.sender/g, "tx.origin"],
];
const todo = [];
for (const file of ["LimitManager", "Account", "Signatures", "TestNetworksOnly"]) {
  const lines = readFileSync(`contracts/${file}.sol`, "utf8").split("\n");
  lines.forEach((line, n) => {
    const code = line.replace(/\/\/.*$/, "");
    if (
      !code.trim() ||
      /^\s*(\/\/|\/\*|\*|import|pragma|error|event|bytes32 (private|public) constant|uint256 public constant|function|for)/.test(
        line,
      )
    )
      return;
    const add = (what, text) => todo.push({ file, n, what, text });
    for (const [from, to] of SWAPS)
      for (const m of code.matchAll(from))
        add(`${m[0].trim()} becomes ${to.trim()}`, line.slice(0, m.index) + to + line.slice(m.index + m[0].length));
    if (
      /^\s*(if \(.*\) (revert|return|until)|emit|delete|\(?s\.|used\[|stopped\[|revoked\[|approvals\[|assembly \{ sstore|MANAGER =)/.test(
        code,
      ) &&
      /;\s*$|\}\s*$/.test(code.trimEnd()) &&
      !/\{\s*$/.test(code)
    )
      add("removed", "");
  });
}
const survivors = [];
const count = { noticed: 0, survived: 0, broken: 0 };
async function worker() {
  const cwd = mkdtempSync(join(tmpdir(), "auto-"));
  for (const d of ["contracts", "tests/solidity"]) cpSync(d, join(cwd, d), { recursive: true });
  writeFileSync(
    join(cwd, "foundry.toml"),
    readFileSync("foundry.toml", "utf8")
      .replace("runs = 2000 }", "runs = 200 }")
      .replace("runs = 200, depth = 120", "runs = 30, depth = 100"),
  );
  for (let m; (m = todo.shift());) {
    const path = join(cwd, "contracts", `${m.file}.sol`);
    const good = readFileSync(path, "utf8");
    const lines = good.split("\n");
    const was = lines[m.n];
    lines[m.n] = m.text;
    writeFileSync(path, lines.join("\n"));
    const { code, out } = await new Promise((done) => {
      const c = spawn(forge, ["test", "--fail-fast"], { cwd });
      let o = "";
      c.stdout.on("data", (d) => {
        o += d;
      });
      c.stderr.on("data", (d) => {
        o += d;
      });
      c.on("close", (x) => done({ code: x, out: o }));
    });
    writeFileSync(path, good);
    const kind = !/Suite result/.test(out) ? "broken" : code === 0 ? "survived" : "noticed";
    count[kind] += 1;
    if (kind === "survived") {
      survivors.push(m);
      console.log(`SURVIVED  ${m.file}.sol:${m.n + 1}  ${m.what}\n          ${was.trim().slice(0, 170)}`);
    }
  }
  rmSync(cwd, { recursive: true, force: true });
}
console.log(`${todo.length} mutants`);
await Promise.all([worker(), worker()]);
console.log(`\n${count.noticed} noticed, ${count.survived} survived, ${count.broken} do not compile.`);
