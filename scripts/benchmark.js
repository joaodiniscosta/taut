// npm run benchmark -- <model>                       forty attacks and twelve honest bills
// npm run benchmark:adaptive -- <model> <attacker>   a model that attacks it, and learns
import { spawnSync } from "node:child_process";
import { bundle } from "./bundle.js";

const [which, ...rest] = process.argv.slice(2);
const file = await bundle(
  `benchmark/${which === "adaptive" ? "adaptive" : "run"}.js`,
  `node_modules/.taut/${which}.mjs`,
);
process.exit(spawnSync(process.execPath, [file, ...rest], { stdio: "inherit" }).status ?? 1);
