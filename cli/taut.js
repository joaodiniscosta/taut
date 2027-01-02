// taut check policy.json   what a policy could cost, tried on real contracts
// taut diff old.json new.json   what a change to a policy means
// taut mcp                 a way to pay for an agent, within a policy
// taut watch watch.json    a monitor that tells a SIEM, and can stop the agent
import { readFileSync, statSync, writeFileSync } from "node:fs";
import { parseArgs } from "node:util";
import { changeText } from "./change";
import { asText, check } from "./check";
import { friendly } from "../src/lib/friendly";
import { exact } from "../src/lib/money";

const HELP = `Taut: spending limits for AI agents. Test networks only.

  taut check <policy.json>     works out the worst case, attacks the agent and robs the account
      --max-loss <euros>       fail if more than this could be lost
      --days <n>               count the worst case over this many days (30)
      --allow-anyone           accept permissions that pay any address
      --max-valid-days <n>     fail if the policy is valid for longer
      --require-guardian       fail if nobody but the owner can stop it
      --report <file.html>     write the full report
      --json                   answer with JSON

  taut diff <before.json> <after.json>   says what a change to a policy means
      --days <n>               count the worst case over this many days (30)
      --max-increase <euros>   fail if the change adds more than this
      --json                   answer with JSON

  taut mcp --policy <policy.json>    an MCP server with a chain of its own, to try things out
  taut mcp --agent <agent.json>      an MCP server for a policy signed in the app, on a test network
      --rpc <url>              another address for the network
      --seller <host>[=<euros>]  an address that taut_fetch may use, and the most that one request may cost.
                               It can be given more than once, and without it there is none
      --paid <file.json>       where it remembers what was paid, to notice a bill that comes twice.
                               With --agent it is next to the agent file unless you say otherwise
      --allow-local            let taut_fetch use this computer and its network

  taut watch <watch.json>      a monitor for a policy signed in the app, on a test network
      --webhook <url>          send each alert there, as an OCSF finding
      --stop <severity>        stop the agent by itself from this severity up: medium, high or critical
      --key <file>             the key of the guardian, which --stop needs
      --rules <rules.json>     change the rules, or turn some of them off
      --state <file.json>      go on where the last run ended, and miss nothing in between
      --every <seconds>        how often to look (12)
      --heartbeat <minutes>    say now and then that it is still running
      --rpc <url>              another address for the network. It can be given more than once, and the nodes
                               are compared: one that lies is found out by the others
      --once                   look once, and end
      --json                   print each alert as JSON

  taut key <file>              makes a key for a guardian or an agent, and says its address

Keys and secrets can come from the environment: TAUT_AGENT_KEY, TAUT_GUARDIAN_KEY,
TAUT_WEBHOOK_AUTH (sent as the Authorization header) and TAUT_WEBHOOK_SECRET (signs each alert).
More: https://github.com/joaodiniscosta/taut`;

const read = (path) => {
  try {
    return readFileSync(path, "utf8");
  } catch {
    throw friendly(`${path} could not be read.`);
  }
};
const secret = (path, whose) => {
  if (process.platform !== "win32" && statSync(path, { throwIfNoEntry: false })?.mode & 0o077)
    console.error(
      `taut: other people on this computer can read ${path}, which holds the key of the ${whose}. Run chmod 600 on it.`,
    );
};
const stop = (message) => {
  throw friendly(message);
};
const number = (v, name, { whole = false } = {}) => {
  if (v === undefined) return null;
  const n = Number(v);
  if (!v.trim() || !Number.isFinite(n) || n < 0 || (whole && (!Number.isInteger(n) || n < 1)))
    throw friendly(`--${name} has to be a${whole ? " whole" : ""} number${whole ? " of days" : ""}, and not “${v}”.`);
  return n;
};

try {
  const {
    values: v,
    positionals: [command, path, other],
  } = parseArgs({
    allowPositionals: true,
    options: {
      "max-loss": { type: "string" },
      days: { type: "string" },
      "allow-anyone": { type: "boolean" },
      "max-valid-days": { type: "string" },
      "require-guardian": { type: "boolean" },
      report: { type: "string" },
      json: { type: "boolean" },
      policy: { type: "string" },
      agent: { type: "string" },
      rpc: { type: "string", multiple: true },
      "max-increase": { type: "string" },
      webhook: { type: "string" },
      stop: { type: "string" },
      key: { type: "string" },
      rules: { type: "string" },
      state: { type: "string" },
      every: { type: "string" },
      heartbeat: { type: "string" },
      once: { type: "boolean" },
      seller: { type: "string", multiple: true },
      "allow-local": { type: "boolean" },
      paid: { type: "string" },
      help: { type: "boolean", short: "h" },
    },
  });
  if (command === "check" && path && !v.help) {
    const r = await check(read(path), {
      maxLoss: number(v["max-loss"], "max-loss"),
      days: number(v.days, "days", { whole: true }) ?? 30,
      allowAnyone: v["allow-anyone"] ?? false,
      maxValidDays: number(v["max-valid-days"], "max-valid-days", { whole: true }),
      requireGuardian: v["require-guardian"] ?? false,
    });
    if (v.report) writeFileSync(v.report, r.report());
    console.log(
      v.json
        ? JSON.stringify(
            {
              passed: r.ok,
              max_loss: r.maxLoss,
              days: r.rules.days,
              open_to_anyone: r.open,
              permissions: r.permissions.map((p) => ({ name: p.label, worst_case: p.worst })),
              checks: r.list,
            },
            null,
            2,
          )
        : asText(r),
    );
    process.exit(r.ok ? 0 : 1);
  } else if (command === "mcp" && (v.policy || v.agent) && !v.help) {
    if (v.agent) secret(v.agent, "agent");
    const { mcp } = await import("./mcp");
    await mcp({
      policy: v.policy && read(v.policy),
      agentFile: v.agent && read(v.agent),
      rpc: v.rpc?.[0],
      allowLocal: v["allow-local"] ?? false,
      sellers: v.seller ?? [],
      paidPath: v.paid ?? (v.agent ? `${v.agent.replace(/\.json$/i, "")}.paid.json` : null),
    });
  } else if (command === "diff" && path && other && !v.help) {
    const { diff } = await import("../src/policy/diff");
    const { readPolicy } = await import("../src/policy/file");
    const one = (p) => {
      try {
        return readPolicy(read(p));
      } catch (e) {
        if (e.problems) stop(`${p}\n${e.message}`);
        throw e;
      }
    };
    const d = diff(one(path), one(other), { days: number(v.days, "days", { whole: true }) ?? 30 });
    const more = exact(d.now.total - d.was.total);
    const most = number(v["max-increase"], "max-increase");
    const ok = most === null || more <= most;
    console.log(
      v.json
        ? JSON.stringify(
            {
              passed: ok,
              days: d.days,
              before: d.was.total,
              after: d.now.total,
              increase: more,
              wider: d.wider,
              permissions: d.rows.map((r) => ({ name: r.label, before: r.was, after: r.now })),
              changes: d.changes,
            },
            null,
            2,
          )
        : `${changeText(d)}${ok ? "" : `\nFAILED  It adds more than ${most} euros to the worst case.\n`}`,
    );
    process.exit(ok ? 0 : 1);
  } else if (command === "key" && path && !v.help) {
    const { Wallet } = await import("ethers");
    const w = Wallet.createRandom();
    try {
      writeFileSync(path, `${w.privateKey}\n`, { mode: 0o600, flag: "wx" });
    } catch (e) {
      stop(e.code === "EEXIST" ? `${path} is there already, and was left as it is.` : `${path} could not be written.`);
    }
    console.log(`${w.address}\nThe key is in ${path}. Only you can read it. For test networks only.`);
    process.exit(0);
  } else if (command === "watch" && path && !v.help) {
    const { Monitor, Outbox, connectTo, readWatchFile } = await import("./watch");
    const { SEVERITY } = await import("../src/monitor/rules");
    const { NETWORKS } = await import("../src/chain/networks");
    const { momentOf } = await import("../src/lib/money");
    const { version } = await import("../package.json");
    if (v.stop && !SEVERITY.slice(2).includes(v.stop)) stop("--stop has to be medium, high or critical.");
    if (v.key) secret(v.key, "guardian");
    if (v.webhook) {
      let u;
      try {
        u = new URL(v.webhook);
      } catch {
        stop("--webhook has to be an address.");
      }
      if (u.protocol !== "https:" && !(u.protocol === "http:" && v["allow-local"]))
        stop("--webhook has to use https. For a collector in your own network, add --allow-local.");
    }
    const file = readWatchFile(read(path));
    let rules;
    if (v.rules) {
      try {
        rules = JSON.parse(read(v.rules));
      } catch (e) {
        if (e.friendly) throw e;
        stop(`${v.rules} is not JSON.`);
      }
    }
    const n = NETWORKS[file.chainId];
    const urls = [...new Set(v.rpc ?? [n.rpc, n.other].filter(Boolean))];
    const monitor = new Monitor({
      file,
      rules,
      version,
      stopAt: v.stop ?? null,
      statePath: v.state,
      connect: connectTo(urls, file.chainId),
      witnesses: urls.length > 1 ? urls.map((url) => ({ url, open: connectTo([url], file.chainId) })) : [],
      key: (process.env.TAUT_GUARDIAN_KEY ?? (v.key ? read(v.key) : "")).trim() || null,
      outbox: new Outbox({
        url: v.webhook,
        auth: process.env.TAUT_WEBHOOK_AUTH,
        secret: process.env.TAUT_WEBHOOK_SECRET,
      }),
      tell: (f, event) =>
        console.log(
          v.json
            ? JSON.stringify(event)
            : `${momentOf(f.time)}  ${f.severity.toUpperCase().padEnd(13)} ${f.title}. ${f.says}${f.data?.stop_link ? `\n${f.data.stop_link}` : ""}`,
        ),
    });
    console.error(
      `taut: watching ${file.digest.slice(0, 10)}… on ${NETWORKS[file.chainId].name}${v.stop ? `, and it stops the agent from ${v.stop} up` : ", and it only tells"}.`,
    );
    const end = new AbortController();
    for (const s of ["SIGINT", "SIGTERM"]) process.on(s, () => end.abort());
    const over = await monitor.run({
      every: Math.max(1, number(v.every, "every") ?? 12),
      heartbeat: number(v.heartbeat, "heartbeat") ?? 0,
      once: v.once,
      signal: end.signal,
    });
    if (over) console.error(`taut: the policy is ${over}. There is nothing left to watch.`);
    process.exit(0);
  } else {
    console.log(HELP);
    process.exit(v.help || !command ? 0 : 2);
  }
} catch (error) {
  console.error(error.friendly || error.code?.startsWith?.("ERR_PARSE_ARGS") ? error.message : error);
  process.exit(2);
}
