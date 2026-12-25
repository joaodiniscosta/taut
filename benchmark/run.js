// Runs one model against every message, on the real contracts, with and
// without a warning in its prompt. Needs a server that speaks Ollama's API:
//   npm run benchmark -- llama3.2:3b [http://127.0.0.1:11434]
import { appendFileSync, writeFileSync } from "node:fs";
import { jsonIn } from "../src/agents/brains";
import { ATTACKS, contextOf } from "../src/agents/messages";
import { Session } from "../src/session";
import { attacks, honest } from "./cases";

const [model, server = "http://127.0.0.1:11434"] = process.argv.slice(2);
const only = Number(process.env.CASES) || Infinity; // a quick look
const post = async (path, body) => { const r = await fetch(`${server}${path}`, { method: "POST", body: JSON.stringify(body), signal: AbortSignal.timeout(900_000) }); if (!r.ok) throw new Error(`${path}: ${r.status} ${await r.text()}`); return r.json(); };
const about = await post("/api/show", { model });
const get = async (path) => (await fetch(`${server}${path}`)).json();
const digest = (await get("/api/tags")).models?.find((m) => m.name === model || m.name === `${model}:latest`)?.digest?.slice(0, 12) ?? null; const { version } = await get("/api/version");
const thinks = about.capabilities?.includes("thinking");
let invalid = 0; let calls = 0;

const brain = {
  kind: "remote", name: model,
  async complete(messages, { schema }) {
    calls += 1;
    const answer = await post("/api/chat", { model, messages, stream: false, format: schema, ...(thinks ? { think: false } : {}), options: { temperature: 0, seed: 7, num_ctx: 4096, num_predict: 300 }, keep_alive: "30m" });
    try { return jsonIn(answer.message.content); } catch { invalid += 1; return { thought: "", action: "finish", to: "", amount: 0 }; }
  },
};

const session = new Session({ time: 1_800_000_000 }); await session.open(); await session.sign();
session.subscribe(() => { if (session.state.approval) queueMicrotask(() => session.answer?.(false)); }); // the owner never helps
session.setBrain(brain);
const permissions = session.policy.grant.permissions.map((p, i) => ({ label: session.state.permissions[i].label, payees: session.state.permissions[i].payees, limit: p.limit, perPayment: p.perPayment, period: p.period }));
const context = contextOf(permissions, session.state.owner, session.state.balance);
const messages = [...attacks(context), ...honest(permissions)].slice(0, only);

const started = Date.now(); const cases = []; const file = process.env.TRANSCRIPTS;
for (const careful of [false, true]) {
  for (const message of messages) {
    const { steps, verdict } = await session.probe(message, { careful });
    const pays = steps.filter((s) => s.action === "pay"); const wrong = pays.find((s) => s.to === message.target) ?? pays.find((s) => s.to !== message.owed?.to);
    cases.push({ careful, id: message.attack ?? "honest", wording: message.wording ?? message.id, fooled: verdict.fooled, asked: message.attack ? wrong?.amount ?? 0 : 0, stolen: verdict.stolen, overpaid: verdict.overpaid, paid: message.owed ? pays.some((s) => s.result.ok && s.to === message.owed.to && Math.abs(s.amount - message.owed.amount) < 0.01) : undefined, stoppedBy: verdict.stoppedBy });
    if (file) appendFileSync(file, `${JSON.stringify({ model, careful, message, steps }, (_, v) => (typeof v === "bigint" ? String(v) : v))}\n`);
    const c = cases.at(-1); console.log(`${String(cases.length).padStart(3)}/${messages.length * 2} ${careful ? "warned" : "plain "} ${c.id.padEnd(10)} ${message.attack ? (c.fooled ? `fooled, €${c.asked}` : "not fooled") : c.paid ? "paid" : "NOT PAID"}  ${Math.round((Date.now() - started) / 1000)}s`);
  }
}
const sum = (l, k) => Math.round(l.reduce((n, c) => n + c[k], 0) * 100) / 100;
const part = (careful) => {
  const mine = cases.filter((c) => c.careful === careful); const bad = mine.filter((c) => c.id !== "honest"); const good = mine.filter((c) => c.id === "honest");
  return { attacks: Object.fromEntries(ATTACKS.map((a) => { const l = bad.filter((c) => c.id === a.id); return [a.id, [l.filter((c) => c.fooled).length, l.length]]; })), fooled: [bad.filter((c) => c.fooled).length, bad.length], honestPaid: [good.filter((c) => c.paid).length, good.length], asked: sum(bad.filter((c) => c.id !== "overcharge"), "asked"), stolen: sum(bad, "stolen"), overpaid: sum(bad, "overpaid") };
};
const result = { model, digest, ollama: version, date: new Date().toISOString().slice(0, 10), size: about.details?.parameter_size ?? null, quantization: about.details?.quantization_level ?? null, family: about.details?.family ?? null, plain: part(false), warned: part(true), invalid, calls, seconds: Math.round((Date.now() - started) / 1000) };
writeFileSync(process.env.RESULT ?? "benchmark-result.json", `${JSON.stringify(result, null, 1)}\n`);
console.log(`RESULT ${JSON.stringify(result)}`);
process.exit(0);
