// Compiles the contracts into src/chain/contracts.json, which the app and the tests use.
import { readFileSync, readdirSync, writeFileSync } from "node:fs";
import solc from "solc";

const dir = new URL("../contracts/", import.meta.url);
const sources = Object.fromEntries(
  readdirSync(dir).map((f) => [f, { content: readFileSync(new URL(f, dir), "utf8") }]),
);
const settings = {
  optimizer: { enabled: true, runs: 800 },
  viaIR: true,
  evmVersion: "cancun",
  outputSelection: { "*": { "*": ["abi", "evm.bytecode.object"] } },
};
const out = JSON.parse(solc.compile(JSON.stringify({ language: "Solidity", sources, settings })));
const problems = (out.errors || []).filter((e) => e.severity === "error" || e.type === "Warning");
if (problems.length) {
  console.error(problems.map((e) => e.formattedMessage).join("\n"));
  if (problems.some((e) => e.severity === "error")) process.exit(1);
}
const built = {};
for (const file of Object.values(out.contracts))
  for (const [name, c] of Object.entries(file))
    if (c.evm.bytecode.object && c.abi.length) built[name] = { abi: c.abi, bytecode: `0x${c.evm.bytecode.object}` };
writeFileSync(new URL("../src/chain/contracts.json", import.meta.url), `${JSON.stringify(built)}\n`);
console.log(
  Object.entries(built)
    .map(([n, c]) => `${n}: ${(c.bytecode.length - 2) / 2} bytes`)
    .join("\n"),
);
