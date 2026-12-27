// Builds the command line (and its MCP server) into one file, packs it so that
// `npx https://joaodiniscosta.github.io/taut/taut.tgz` runs it, and builds the
// GitHub Action, which has to be in the repository.
import { execFileSync } from "node:child_process";
import { copyFileSync, mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { bundle } from "./bundle.js";

const { version } = JSON.parse(readFileSync("package.json", "utf8"));
const to = process.argv[2] ?? "dist";
await bundle("action/main.js", "action/dist/index.mjs", { build: { minify: true } });
if (to !== "action") {
  const dir = "node_modules/.taut/pack";
  rmSync(dir, { recursive: true, force: true });
  await bundle("cli/taut.js", `${dir}/taut.mjs`, { first: "#!/usr/bin/env node\n" });
  writeFileSync(
    `${dir}/package.json`,
    `${JSON.stringify({ name: "taut", version, description: "Spending limits for AI agents: check a policy, or give an agent a way to pay within one.", type: "module", bin: { taut: "taut.mjs" }, repository: "github:joaodiniscosta/taut", author: "João Dinis Costa", license: "AGPL-3.0-only", engines: { node: ">=22" } }, null, 2)}\n`,
  );
  writeFileSync(
    `${dir}/README.md`,
    "# Taut\n\nSpending limits for AI agents. See https://github.com/joaodiniscosta/taut\n",
  );
  copyFileSync("LICENSE", `${dir}/LICENSE`);
  const [{ filename }] = JSON.parse(
    execFileSync("npm", ["pack", "--json", "--silent"], { cwd: dir, encoding: "utf8" }),
  );
  mkdirSync(to, { recursive: true });
  renameSync(`${dir}/${filename}`, `${to}/taut.tgz`);
}
