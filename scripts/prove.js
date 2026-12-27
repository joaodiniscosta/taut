// Proves the properties of tests/solidity/Proofs.t.sol for all values, with
// Halmos (pip install halmos) and the cvc5 solver, which it downloads itself.
//   npm run prove            the proofs
//   npm run prove -- mistakes    puts mistakes in the contracts instead, to see that the proofs fail then
import { spawnSync } from "node:child_process";
import { cpSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { delimiter, dirname, join } from "node:path";
import { MUTANTS } from "../tests/solidity/mutants.js";
import { forge } from "./forge.js";

const env = { ...process.env, HALMOS_ALLOW_DOWNLOAD: "1", PATH: `${dirname(forge)}${delimiter}${process.env.PATH}` };
const prove = (cwd, only = "check_", more = []) => {
  const { stdout, stderr, error } = spawnSync(
    "halmos",
    ["--contract", "ProofsTest", "--solver-timeout-assertion", "120s", "--function", only, "--early-exit", ...more],
    { cwd, env, encoding: "utf8", maxBuffer: 1 << 28 },
  );
  if (error) throw new Error("Halmos is not installed: pip install halmos");
  const lines = `${stdout}\n${stderr}`
    // eslint-disable-next-line no-control-regex
    .replace(/\x1b\[\d+m/g, "")
    .split("\n")
    .map((l) => /^\[(\w+)\] (check_\w+).*paths: (\d+), time: ([\d.]+)s/.exec(l))
    .filter(Boolean);
  if (!lines.length) throw new Error(stdout.slice(-900) + stderr.slice(-900));
  return lines.map(([, result, name, paths, time]) => ({
    result,
    name: name.replace("check_", ""),
    paths: Number(paths),
    time: Number(time),
  }));
};

const cwd = mkdtempSync(join(tmpdir(), "proofs-"));
for (const dir of ["contracts", "tests/solidity"]) cpSync(dir, join(cwd, dir), { recursive: true });
cpSync("foundry.toml", join(cwd, "foundry.toml"));
for (const f of ["Audit", "Fuzz", "Invariants"]) rmSync(join(cwd, `tests/solidity/${f}.t.sol`));
let bad = 0;
const [what, some = ""] = process.argv.slice(2);
if (what !== "mistakes")
  for (const { result, name, paths, time } of prove(cwd)) {
    console.log(
      `${result === "PASS" ? "proved" : result.padEnd(6)}  ${name.padEnd(46)} ${String(paths).padStart(5)} paths  ${time}s`,
    );
    if (result !== "PASS") bad += 1;
  }
if (what === "mistakes") {
  for (const [contract, name, from, to, proof] of MUTANTS.filter((m) => m[4] && m[1].includes(some))) {
    const file = join(cwd, "contracts", `${contract}.sol`);
    const good = readFileSync(file, "utf8");
    if (good.split(from).length !== 2) throw new Error(`“${name}” does not match the contract any more`);
    writeFileSync(
      file,
      good.replace(from, () => to),
    );
    // Yices is the faster one at finding values that break something.
    const broken = prove(cwd, `check_${proof}`, ["--solver", "yices"])
      .filter((r) => r.result === "FAIL")
      .map((r) => r.name.split("_")[0]);
    writeFileSync(file, good);
    const seen = broken.includes(proof);
    if (!seen) bad += 1;
    console.log(`${seen ? "noticed" : "MISSED "}  ${name.padEnd(34)} breaks ${broken.join(", ") || "nothing"}`);
  }
}
rmSync(cwd, { recursive: true, force: true });
process.exit(bad ? 1 : 0);
