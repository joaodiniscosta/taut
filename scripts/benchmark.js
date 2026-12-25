import { spawnSync } from "node:child_process";
import { bundle } from "./bundle.js";

const file = await bundle("benchmark/run.js", "node_modules/.taut/benchmark.mjs");
process.exit(spawnSync(process.execPath, [file, ...process.argv.slice(2)], { stdio: "inherit" }).status ?? 1);
