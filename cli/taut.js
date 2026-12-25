// taut check policy.json   what a policy could cost, tried on real contracts
// taut mcp                 a way to pay for an agent, within a policy
import { readFileSync, statSync, writeFileSync } from "node:fs";
import { parseArgs } from "node:util";
import { asText, check } from "./check";

const HELP = `Taut: spending limits for AI agents. Test networks only.

  taut check <policy.json>     works out the worst case, attacks the agent and robs the account
      --max-loss <euros>       fail if more than this could be lost
      --days <n>               count the worst case over this many days (30)
      --allow-anyone           accept permissions that pay any address
      --max-valid-days <n>     fail if the policy is valid for longer
      --require-guardian       fail if nobody but the owner can stop it
      --report <file.html>     write the full report
      --json                   answer with JSON

  taut mcp --policy <policy.json>    an MCP server with a chain of its own, to try things out
  taut mcp --agent <agent.json>      an MCP server for a policy signed in the app, on a test network
      --rpc <url>              another address for the network
      --allow-local            let taut_fetch use this computer and its network

The key of the agent can be in TAUT_AGENT_KEY instead of the file.
More: https://github.com/joaodiniscosta/taut`;

const read = (path) => { try { return readFileSync(path, "utf8"); } catch { throw Object.assign(new Error(`${path} could not be read.`), { friendly: true }); } };
const number = (v, name) => { if (v === undefined) return null; const n = Number(v); if (!Number.isFinite(n) || n < 0) throw Object.assign(new Error(`--${name} has to be a number.`), { friendly: true }); return n; };

try {
  const { values: v, positionals: [command, path] } = parseArgs({ allowPositionals: true, options: { "max-loss": { type: "string" }, days: { type: "string" }, "allow-anyone": { type: "boolean" }, "max-valid-days": { type: "string" }, "require-guardian": { type: "boolean" }, report: { type: "string" }, json: { type: "boolean" }, policy: { type: "string" }, agent: { type: "string" }, rpc: { type: "string" }, "allow-local": { type: "boolean" }, help: { type: "boolean", short: "h" } } });
  if (command === "check" && path && !v.help) {
    const r = await check(read(path), { maxLoss: number(v["max-loss"], "max-loss"), days: number(v.days, "days") ?? 30, allowAnyone: v["allow-anyone"] ?? false, maxValidDays: number(v["max-valid-days"], "max-valid-days"), requireGuardian: v["require-guardian"] ?? false });
    if (v.report) writeFileSync(v.report, r.report());
    console.log(v.json ? JSON.stringify({ passed: r.ok, max_loss: r.maxLoss, days: r.rules.days, open_to_anyone: r.open, permissions: r.permissions.map((p) => ({ name: p.label, worst_case: p.worst })), checks: r.list }, null, 2) : asText(r));
    process.exit(r.ok ? 0 : 1);
  } else if (command === "mcp" && (v.policy || v.agent) && !v.help) {
    if (v.agent && process.platform !== "win32" && statSync(v.agent, { throwIfNoEntry: false })?.mode & 0o077) console.error(`taut: other people on this computer can read ${v.agent}, which holds the key of the agent. Run chmod 600 on it.`);
    const { mcp } = await import("./mcp"); await mcp({ policy: v.policy && read(v.policy), agentFile: v.agent && read(v.agent), rpc: v.rpc, allowLocal: v["allow-local"] ?? false });
  } else { console.log(HELP); process.exit(v.help || !command ? 0 : 2); }
} catch (error) { console.error(error.friendly || error.code?.startsWith?.("ERR_PARSE_ARGS") ? error.message : error); process.exit(2); }
