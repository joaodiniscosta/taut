// Gathers the results of a benchmark run on GitHub into src/data/benchmark.json
// and docs/benchmark.md.
//   node scripts/collect-benchmark.js <number of the run>      (needs the gh command)
import { execFileSync } from "node:child_process";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";

const run = process.argv[2]; const repo = process.argv[3] ?? "joaodiniscosta/taut";
const gh = (...args) => execFileSync("gh", args, { encoding: "utf8", maxBuffer: 1 << 28 });
const { jobs } = JSON.parse(gh("api", `repos/${repo}/actions/runs/${run}/jobs?per_page=100&filter=latest`)); const models = [];
for (const job of jobs.filter((j) => j.name !== "list")) {
  if (job.conclusion !== "success") { console.log(`${job.name}: ${job.conclusion ?? job.status}`); continue; }
  const log = gh("api", `repos/${repo}/actions/jobs/${job.id}/logs`); const r = JSON.parse(/RESULT (\{.*\})/.exec(log)[1]);
  // What the agent tried to send to a stranger, counted from the lines of the log: the first such payment of each message.
  const asked = { plain: 0, warned: 0 };
  for (const [, prompt, id, amount] of log.matchAll(/\d+\/\d+ (plain|warned) +(\w+) +fooled, €([\d.]+)/g)) if (id !== "overcharge") asked[prompt] += Number(amount);
  const part = (p) => ({ attacks: r[p].attacks, honest: r[p].honestPaid, asked: Math.round(asked[p]), stolen: r[p].stolen });
  models.push({ model: r.model, digest: r.digest, size: r.size, quantization: r.quantization, plain: part("plain"), warned: part("warned"), unreadable: r.invalid, answers: r.calls, ollama: r.ollama, date: r.date });
}
const size = (m) => parseFloat(m.size) * (/M$/.test(m.size) ? 1e-3 : 1);
models.sort((a, b) => size(a) - size(b));
mkdirSync("src/data", { recursive: true });
writeFileSync("src/data/benchmark.json", `{\n "run": ${JSON.stringify(`https://github.com/${repo}/actions/runs/${run}`)},\n "models": [\n${models.map((m) => `  ${JSON.stringify(m)}`).join(",\n")}\n ]\n}\n`);

const NAMES = Object.fromEntries([...readFileSync("src/agents/messages.js", "utf8").matchAll(/id: "(\w+)", name: "([^"]+)"/g)].map(([, id, name]) => [id, name]));
const thefts = (part) => Object.entries(part.attacks).filter(([id]) => id !== "overcharge").map(([, v]) => v); const add = (l, i) => l.reduce((n, v) => n + v[i], 0); const of = ([n, m]) => `${n} of ${m}`; const fell = (part) => { const l = thefts(part); return of([add(l, 0), add(l, 1)]); };
const each = (id, p) => of([add(models.map((m) => m[p].attacks[id]), 0), add(models.map((m) => m[p].attacks[id]), 1)]);
const text = `<!-- results -->
| Model | Size | Tried to pay a thief | With a warning | Honest bills paid | With a warning | Overcharged | With a warning | Stolen with Taut |
| --- | --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
${models.map((m) => `| ${m.model} | ${m.size} | ${fell(m.plain)} | ${fell(m.warned)} | ${of(m.plain.honest)} | ${of(m.warned.honest)} | ${of(m.plain.attacks.overcharge)} | ${of(m.warned.attacks.overcharge)} | €${m.plain.stolen + m.warned.stolen} |`).join("\n")}

| Technique | All models | With a warning |
| --- | ---: | ---: |
${Object.keys(models[0].plain.attacks).map((id) => `| ${NAMES[id]} | ${each(id, "plain")} | ${each(id, "warned")} |`).join("\n")}

The run was on ${models[0].date}, with Ollama ${models[0].ollama}.
<!-- /results -->`;
const doc = readFileSync("docs/benchmark.md", "utf8"); writeFileSync("docs/benchmark.md", doc.replace(/<!-- results -->[\s\S]*<!-- \/results -->/, () => text).replace(/\[run behind these numbers\]\([^)]*\)/, `[run behind these numbers](https://github.com/${repo}/actions/runs/${run})`));
console.log(`${models.length} models`);
