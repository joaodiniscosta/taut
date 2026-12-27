// Tests the tests: puts one mistake at a time in a copy of the contracts and
// checks that the Solidity tests notice. A mistake that nobody notices is a
// test that is missing. Takes some minutes: npm run test:mutants [words]
import { spawn } from "node:child_process";
import { cpSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { availableParallelism, tmpdir } from "node:os";
import { join } from "node:path";
import { MUTANTS } from "../tests/solidity/mutants.js";
import { forge } from "./forge.js";

const words = process.argv.slice(2);
const mutants = MUTANTS.filter(([, name]) => !words.length || words.some((w) => name.includes(w)));
const todo = [null];
const survivors = [];
let killed = 0;

const run = (cwd) =>
  new Promise((done) => {
    const child = spawn(forge, ["test", "--fail-fast"], { cwd });
    let out = "";
    child.stdout.on("data", (d) => {
      out += d;
    });
    child.stderr.on("data", (d) => {
      out += d;
    });
    child.on("close", (code) => done({ code, out }));
  });

async function worker() {
  const cwd = mkdtempSync(join(tmpdir(), "mutants-"));
  for (const dir of ["contracts", "tests/solidity"]) cpSync(dir, join(cwd, dir), { recursive: true });
  // Fewer runs than usual: a mistake that needs luck to be found does not count as found.
  writeFileSync(
    join(cwd, "foundry.toml"),
    readFileSync("foundry.toml", "utf8")
      .replace("fuzz = { runs = 2000 }", "fuzz = { runs = 300 }")
      .replace("runs = 200, depth", "runs = 40, depth"),
  );
  while (todo.length) {
    const mutant = todo.shift();
    const [contract, name, from, to] = mutant ?? ["Account", "(no mistake)", "", ""];
    const file = join(cwd, "contracts", `${contract}.sol`);
    const good = readFileSync(file, "utf8");
    if (mutant && good.split(from).length !== 2) throw new Error(`“${name}” does not match the contract any more`);
    if (mutant)
      writeFileSync(
        file,
        good.replace(from, () => to),
      );
    const { code, out } = await run(cwd);
    writeFileSync(file, good);
    if (/Compiler run failed|Error \\(\\d+\\)/.test(out) || !/Suite result/.test(out))
      throw new Error(`“${name}” does not compile\n${out.slice(-600)}`);
    const by = [...new Set([...out.matchAll(/(?:\[FAIL[^\n]*\] |^ )((?:test|invariant)\w*)/gm)].map((m) => m[1]))];
    if (!mutant) {
      if (code !== 0) throw new Error(`The tests fail without any mistake\n${out.slice(-900)}`);
      console.log("The tests pass without mistakes. Now with them:");
      continue;
    }
    if (code === 0) survivors.push(name);
    else killed += 1;
    console.log(`${code === 0 ? "MISSED " : "noticed"}  ${name}${by.length ? `  (${by.slice(0, 2).join(", ")})` : ""}`);
  }
  rmSync(cwd, { recursive: true, force: true });
}

await worker(); // first without any
todo.push(...mutants);
await Promise.all(Array.from({ length: Math.min(4, availableParallelism()) }, worker));
console.log(`\n${killed} of ${killed + survivors.length} mistakes noticed.`);
process.exit(survivors.length ? 1 : 0);
