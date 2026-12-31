// Builds the command line (and its MCP server) into one file, packs it so that
// `npx https://joaodiniscosta.github.io/taut/taut.tgz` runs it, and builds the
// GitHub Action, which has to be in the repository. The same file goes to npm.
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
  const card = {
    name: "@joaodiniscosta/taut",
    version,
    description:
      "Spending limits for AI agents: check a policy, or give an agent a way to pay within one. Test networks only.",
    keywords: ["ai-agents", "mcp", "mcp-server", "security", "spending-limits", "wallet", "ethereum", "x402"],
    homepage: "https://joaodiniscosta.github.io/taut/",
    bugs: "https://github.com/joaodiniscosta/taut/issues",
    repository: { type: "git", url: "git+https://github.com/joaodiniscosta/taut.git" },
    author: "João Dinis Costa",
    license: "AGPL-3.0-only",
    type: "module",
    bin: { taut: "taut.mjs" },
    engines: { node: ">=22" },
    publishConfig: { access: "public" },
  };
  writeFileSync(`${dir}/package.json`, `${JSON.stringify(card, null, 2)}\n`);
  copyFileSync("docs/npm.md", `${dir}/README.md`);
  copyFileSync("LICENSE", `${dir}/LICENSE`);
  const [{ filename }] = JSON.parse(
    execFileSync("npm", ["pack", "--json", "--silent"], { cwd: dir, encoding: "utf8" }),
  );
  mkdirSync(to, { recursive: true });
  renameSync(`${dir}/${filename}`, `${to}/taut.tgz`);
}
