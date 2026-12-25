// Runs the Solidity tests and passes the answer on.
import { spawnSync } from "node:child_process";
import { forge } from "./forge.js";

const { status, error } = spawnSync(forge, ["test", ...process.argv.slice(2)], { stdio: "inherit" });
if (error) throw error;
process.exit(status ?? 1);
