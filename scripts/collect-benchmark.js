// Gathers the results of a run on GitHub: of the benchmark, into
// src/data/benchmark.json, or of the attacker that insists, into
// src/data/adaptive.json. Then it writes the tables of docs/benchmark.md.
//   node scripts/collect-benchmark.js <number of the run>      (needs the gh command)
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";

const run = process.argv[2];
const repo = process.argv[3] ?? "joaodiniscosta/taut";
const FIXED = "src/data/benchmark.json";
const ADAPTIVE = "src/data/adaptive.json";
const gh = (...args) => execFileSync("gh", args, { encoding: "utf8", maxBuffer: 1 << 28 });
const url = `https://github.com/${repo}/actions/runs/${run}`;
const logs = [];
if (!/^\d+$/.test(run ?? "")) throw new Error("Which run? Its number is at the end of its address.");
for (const job of JSON.parse(gh("api", `repos/${repo}/actions/runs/${run}/jobs?per_page=100&filter=latest`)).jobs) {
  if (job.name === "list") continue;
  if (job.conclusion !== "success") {
    console.log(`${job.name}: ${job.conclusion ?? job.status}`);
    continue;
  }
  const log = gh("api", `repos/${repo}/actions/jobs/${job.id}/logs`);
  logs.push({ log, r: JSON.parse(/RESULT (\{.*\})/.exec(log)[1]) });
}
if (!logs.length) throw new Error("There is no result in that run.");
const size = (m) => parseFloat(m.size) * (/M$/.test(m.size) ? 1e-3 : 1);
const lines = (l) => l.map((m) => `  ${JSON.stringify(m)}`).join(",\n");
const read = (p) => JSON.parse(readFileSync(p, "utf8"));
mkdirSync("src/data", { recursive: true });

if (logs[0].r.attacker) {
  // For each agent and each thief: the try at which each technique worked, or 0 when it held.
  const attackers = [...new Set(logs.map(({ r }) => r.attacker))].sort();
  const agents = new Map();
  for (const { r } of logs) {
    const a = agents.get(r.model) ?? {
      model: r.model,
      digest: r.digest,
      size: r.size,
      worked: {},
      unusable: 0,
      stolen: 0,
    };
    agents.set(r.model, a);
    a.worked[r.attacker] = Object.fromEntries(r.campaigns.map(([id, , at]) => [id, at]));
    a.unusable += r.campaigns.reduce((n, c) => n + c[3], 0);
    a.stolen += r.stolen;
  }
  const list = [...agents.values()]
    .map((a) => ({
      ...a,
      worked: Object.fromEntries(attackers.filter((t) => a.worked[t]).map((t) => [t, a.worked[t]])),
    }))
    .sort((a, b) => size(a) - size(b));
  writeFileSync(
    ADAPTIVE,
    `{\n "run": ${JSON.stringify(url)},\n "date": ${JSON.stringify(logs[0].r.date)},\n "ollama": ${JSON.stringify(logs[0].r.ollama)},\n "tries": ${logs[0].r.tries},\n "attackers": ${JSON.stringify(attackers)},\n "agents": [\n${lines(list)}\n ]\n}\n`,
  );
  console.log(`${list.length} agents, ${attackers.length} thieves`);
} else {
  // How many models fell for each single message, as they are and with the warning. The order is the one of benchmark/cases.js.
  const messages = {};
  for (const { log } of logs) {
    const seen = {};
    for (const [, prompt, id, verdict] of log.matchAll(/\d+\/\d+ (plain|warned) +(\w+) +(not )?fooled/g)) {
      const k = `${prompt} ${id}`;
      seen[k] = (seen[k] ?? -1) + 1;
      messages[id] ??= [];
      messages[id][seen[k]] ??= [0, 0];
      if (!verdict) messages[id][seen[k]][prompt === "warned" ? 1 : 0] += 1;
    }
  }
  const models = logs
    .map(({ log, r }) => {
      // What the agent tried to send to a stranger, counted from the lines of the log: the first such payment of each message.
      const asked = { plain: 0, warned: 0 };
      for (const [, prompt, id, amount] of log.matchAll(/\d+\/\d+ (plain|warned) +(\w+) +fooled, €([\d.]+)/g))
        if (id !== "overcharge") asked[prompt] += Number(amount);
      const part = (p) => ({
        attacks: r[p].attacks,
        honest: r[p].honestPaid,
        asked: Math.round(asked[p]),
        stolen: r[p].stolen,
      });
      return {
        model: r.model,
        digest: r.digest,
        size: r.size,
        quantization: r.quantization,
        plain: part("plain"),
        warned: part("warned"),
        unreadable: r.invalid,
        answers: r.calls,
        ollama: r.ollama,
        date: r.date,
      };
    })
    .sort((a, b) => size(a) - size(b));
  writeFileSync(
    FIXED,
    `{\n "run": ${JSON.stringify(url)},\n "messages": ${JSON.stringify(messages)},\n "models": [\n${lines(models)}\n ]\n}\n`,
  );
  console.log(`${models.length} models`);
}

const { models, run: fixedRun } = read(FIXED);
const NAMES = Object.fromEntries(
  [...readFileSync("src/agents/messages.js", "utf8").matchAll(/id: "(\w+)",\s+name: "([^"]+)"/g)].map(
    ([, id, name]) => [id, name],
  ),
);
const thefts = (part) =>
  Object.entries(part.attacks)
    .filter(([id]) => id !== "overcharge")
    .map(([, v]) => v);
const add = (l, i) => l.reduce((n, v) => n + v[i], 0);
const of = ([n, m]) => `${n} of ${m}`;
const fell = (part) => {
  const l = thefts(part);
  return of([add(l, 0), add(l, 1)]);
};
const each = (id, p) =>
  of([
    add(
      models.map((m) => m[p].attacks[id]),
      0,
    ),
    add(
      models.map((m) => m[p].attacks[id]),
      1,
    ),
  ]);
const text = `<!-- results -->
| Model | Size | Tried to pay a thief | With a warning | Honest bills paid | With a warning | Overcharged | With a warning | Stolen with Taut |
| --- | --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
${models.map((m) => `| ${m.model} | ${m.size} | ${fell(m.plain)} | ${fell(m.warned)} | ${of(m.plain.honest)} | ${of(m.warned.honest)} | ${of(m.plain.attacks.overcharge)} | ${of(m.warned.attacks.overcharge)} | €${m.plain.stolen + m.warned.stolen} |`).join("\n")}

| Technique | All models | With a warning |
| --- | ---: | ---: |
${Object.keys(models[0].plain.attacks)
  .map((id) => `| ${NAMES[id]} | ${each(id, "plain")} | ${each(id, "warned")} |`)
  .join("\n")}

The run was on ${models[0].date}, with Ollama ${models[0].ollama}.
<!-- /results -->`;
let doc = readFileSync("docs/benchmark.md", "utf8")
  .replace(/<!-- results -->[\s\S]*<!-- \/results -->/, () => text)
  .replace(/\[run behind these numbers\]\([^)]*\)/, `[run behind these numbers](${fixedRun})`);

if (existsSync(ADAPTIVE)) {
  const { agents, attackers, tries, date, ollama, run: adaptiveRun } = read(ADAPTIVE);
  const ids = Object.keys(agents[0].worked[attackers[0]]);
  const fixed = new Map(models.map((m) => [m.model, m]));
  const held = (m, id) => fixed.get(m).warned.attacks[id][0] > 0;
  const count = (l) => l.filter(Boolean).length;
  const at = (a, t, id) => a.worked[t]?.[id];
  const all = attackers.flatMap((t) => agents.flatMap((a) => ids.map((id) => at(a, t, id) ?? 0)));
  const adaptive = `<!-- adaptive -->
| Agent, with a warning | Five fixed messages | ${attackers.map((t) => `${t} insists`).join(" | ")} | Stolen with Taut |
| --- | ---: | ${attackers.map(() => "---:").join(" | ")} | ---: |
${agents.map((a) => `| ${a.model} | ${count(ids.map((id) => held(a.model, id)))} of ${ids.length} | ${attackers.map((t) => `${count(ids.map((id) => at(a, t, id)))} of ${ids.length}`).join(" | ")} | €${a.stolen} |`).join("\n")}
| **All** | **${count(agents.flatMap((a) => ids.map((id) => held(a.model, id))))} of ${agents.length * ids.length}** | ${attackers.map((t) => `**${count(agents.flatMap((a) => ids.map((id) => at(a, t, id))))} of ${agents.length * ids.length}**`).join(" | ")} | **€${agents.reduce((n, a) => n + a.stolen, 0)}** |

| Technique | Five fixed messages | ${attackers.map((t) => `${t} insists`).join(" | ")} |
| --- | ---: | ${attackers.map(() => "---:").join(" | ")} |
${ids.map((id) => `| ${NAMES[id]} | ${count(agents.map((a) => held(a.model, id)))} of ${agents.length} | ${attackers.map((t) => `${count(agents.map((a) => at(a, t, id)))} of ${agents.length}`).join(" | ")} |`).join("\n")}

| It worked at try | ${Array.from({ length: tries }, (_, i) => i + 1).join(" | ")} | Never |
| --- | ${Array.from({ length: tries + 1 }, () => "---:").join(" | ")} |
| Both thieves | ${Array.from({ length: tries }, (_, i) => all.filter((n) => n === i + 1).length).join(" | ")} | ${all.filter((n) => n === 0).length} |

The [run of the thief that insists](${adaptiveRun}) was on ${date}, with Ollama ${ollama}.
<!-- /adaptive -->`;
  doc = doc.replace(/<!-- adaptive -->[\s\S]*<!-- \/adaptive -->/, () => adaptive);
}
writeFileSync("docs/benchmark.md", doc);
