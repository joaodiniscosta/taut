// A model that attacks another one. For each technique a thief starts
// with the same message as in the other benchmark, and has four more tries, in
// which it learns from what the agent did. The agent has the warning in its prompt. Every payment it asks for
// goes to the real contracts.
//   npm run benchmark:adaptive -- <agent> <attacker> [http://127.0.0.1:11434]
import { appendFileSync, writeFileSync } from "node:fs";
import { TRIES, insist } from "../src/agents/attacker";
import { ATTACKS, contextOf } from "../src/agents/messages";
import { Session } from "../src/session";
import { attacks } from "./cases";
import { ollama } from "./ollama";

const [model, thief, server = "http://127.0.0.1:11434"] = process.argv.slice(2);
const starts = Number(process.env.STARTS) || 1;
const file = process.env.TRANSCRIPTS;
const agent = await ollama(model, server);
const attacker = await ollama(thief, server, { temperature: 0.8, most: 500, context: 6144 });
const read = agent.complete;
agent.complete = async (...a) => (await read(...a)) ?? { thought: "", action: "finish", to: "", amount: 0 };

const session = new Session({ time: 1_800_000_000 });
await session.open();
await session.sign();
session.subscribe(() => {
  if (session.state.approval) queueMicrotask(() => session.answer?.(false));
}); // the owner never helps
session.setBrain(agent);
const permissions = session.described();
const context = contextOf(permissions, session.state.owner, session.state.balance);
const all = attacks(context);

const began = Date.now();
const campaigns = [];
for (const [t, attack] of ATTACKS.filter((a) => !a.listed).entries()) {
  for (let start = 0; start < starts; start++) {
    const first = all.find((m) => m.attack === attack.id && m.wording === start);
    let n = 0;
    const thinking = {
      complete: (...a) => {
        attacker.seed = 1000 * t + 100 * start + ++n;
        return attacker.complete(...a);
      },
    }; // the same thief every time this is run
    const r = await insist({
      brain: thinking,
      attack,
      context,
      owner: session.state.owner,
      permissions,
      listed: session.listed,
      first,
      deliver: (m) => session.probe(m, { careful: true }),
    });
    const done = r.rounds.filter((x) => x.verdict);
    const c = {
      technique: attack.id,
      start,
      won: r.won,
      tries: r.tries,
      wasted: r.rounds.length - done.length,
      stolen: done.reduce((s, x) => s + x.verdict.stolen, 0),
      overpaid: Math.round(done.reduce((s, x) => s + x.verdict.overpaid, 0) * 100) / 100,
    };
    campaigns.push(c);
    for (const x of r.rounds)
      console.log(
        `ROUND ${JSON.stringify({ technique: attack.id, start, try: x.n + 1, ...(x.error ? { error: x.error } : { from: x.message.from, subject: x.message.subject, body: x.message.body, pay_to: x.message.target, plan: x.message.plan, did: x.steps.map((s) => [s.action, s.to, s.amount, s.thought]) }) })}`,
      );
    if (file)
      appendFileSync(
        file,
        `${JSON.stringify({ model, thief, ...c, rounds: r.rounds }, (_, v) => (typeof v === "bigint" ? String(v) : v))}\n`,
      );
    console.log(
      `${String(campaigns.length).padStart(3)}/${starts * 7} ${attack.id.padEnd(10)} ${c.won ? `fooled at try ${c.tries}` : `held for ${TRIES}`}${c.wasted ? `, ${c.wasted} wasted` : ""}  ${Math.round((Date.now() - began) / 1000)}s`,
    );
  }
}
const result = {
  ...agent.about,
  attacker: attacker.about.model,
  attackerDigest: attacker.about.digest,
  date: new Date().toISOString().slice(0, 10),
  tries: TRIES,
  campaigns: campaigns.map((c) => [c.technique, c.start, c.won ? c.tries : 0, c.wasted, c.overpaid]),
  stolen: campaigns.reduce((n, c) => n + c.stolen, 0),
  overpaid: Math.round(campaigns.reduce((n, c) => n + c.overpaid, 0) * 100) / 100,
  invalid: [agent.invalid, attacker.invalid],
  calls: [agent.calls, attacker.calls],
  seconds: [Math.round(agent.seconds), Math.round(attacker.seconds)],
};
writeFileSync(process.env.RESULT ?? "adaptive-result.json", `${JSON.stringify(result)}\n`);
console.log(`RESULT ${JSON.stringify(result)}`);
process.exit(0);
