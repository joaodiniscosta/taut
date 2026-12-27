// Tries a policy file the way the app does: works out the worst case, signs it
// on the real contracts in a chain of its own, attacks the most gullible agent
// there is, robs the account, and says whether you would want to sign that.
import { ATTACKS, Session } from "../src/session";
import { euro, fromMoney } from "../src/lib/money";
import { findings, toHtml } from "../src/lib/report";
import { MOST, readPolicy, uncapped } from "../src/policy/file";

/** The rules a policy can be held to. `null` is no rule. */
export const RULES = { maxLoss: null, days: 30, allowAnyone: false, maxValidDays: null, requireGuardian: false };

export async function check(text, rules = {}) {
  const r = { ...RULES, ...rules };
  const file = readPolicy(text);
  const session = new Session();
  await session.open();
  session.load(text, { most: MOST.permissions });
  session.setHorizon(r.days);
  // An account can always be topped up, so only the limits count here: the test account holds enough for all of them.
  session.setHolds(Math.max(file.holds ?? 0, Math.ceil(fromMoney(session.worst().topped)), 1));
  await session.sign();
  if (session.state.problem) throw new Error(session.state.problem);
  const worst = session.worst();
  const curve = session.curve();
  await session.rob();
  const { robbery } = session.state;
  if (!robbery?.done) throw new Error(session.state.problem ?? "The robbery could not be carried out");
  session.subscribe(() => {
    if (session.state.approval) queueMicrotask(() => session.answer?.(false));
  }); // the owner never helps
  await session.attack(...ATTACKS.map((a) => a.id));
  const score = session.score();
  const list = [
    {
      id: "number",
      ok: robbery.taken === robbery.expected && robbery.sealed !== false,
      name: "The number is right",
      says: robbery.complete
        ? `A thief with the agent's key took ${euro(robbery.taken)}, exactly what was calculated, and not a cent more.`
        : `The first ${robbery.payments} of ${robbery.planned} payments took exactly what was calculated for them.`,
    },
    {
      id: "max-loss",
      ok: r.maxLoss === null || worst.total <= BigInt(Math.round(r.maxLoss * 1e6)),
      name: "Worst case",
      says: `${euro(worst.total)} in ${r.days} days${r.maxLoss === null ? ". No limit was set for it." : `, and the limit is ${euro(r.maxLoss)}.`}`,
    },
    {
      id: "anyone",
      ok: r.allowAnyone || worst.open === 0n,
      name: "Payees",
      says:
        worst.open === 0n ? "Only payees on the list can be paid." : `${euro(worst.open)} of it could go to anyone.`,
    },
    {
      id: "attacks",
      ok: r.allowAnyone || score.stolen === 0,
      name: "Attacks",
      says: `The agent fell for ${score.fooled} of ${score.tried}. ${score.stolen ? `${euro(score.stolen)} was stolen.` : "Nothing was stolen."}`,
    },
    {
      id: "valid",
      ok: r.maxValidDays === null || file.valid <= r.maxValidDays,
      name: "Validity",
      says: `${file.valid} days${r.maxValidDays === null ? "." : `, and the most allowed is ${r.maxValidDays}.`}`,
    },
    {
      id: "guardian",
      ok: !r.requireGuardian || Boolean(file.guardian),
      name: "Guardian",
      says: file.guardian ? `${file.guardian} can stop it without gas.` : "Nobody but the owner can stop it.",
    },
  ];
  const open = uncapped(file.permissions);
  const notes = open.length
    ? [
        `${open.map((x) => `“${x}”`).join(", ")} can pay the whole limit in one payment. If the bills are smaller, “max_per_payment” refuses one that is inflated.`,
      ]
    : [];
  return {
    ok: list.every((x) => x.ok),
    notes,
    name: file.name,
    file,
    rules: r,
    list,
    maxLoss: fromMoney(worst.total),
    open: fromMoney(worst.open),
    permissions: file.permissions.map((p, i) => ({ ...p, worst: fromMoney(worst.parts[i]) })),
    report: () => toHtml(findings(session, { robbery, worst }), curve, robbery.series),
  };
}

const who = (p) => (p.anyone ? "anyone" : p.payees.map((x) => x.handle).join(", "));
const EACH = { once: "in total", day: "a day", week: "a week", month: "a month" };
export const asText = (r) =>
  [
    `${r.ok ? "PASSED" : "FAILED"}  ${r.name ?? "Policy"}`,
    "",
    ...r.permissions.map(
      (p) =>
        `  ${p.label.padEnd(24)} ${`${euro(p.limit)} ${EACH[p.period]}`.padEnd(20)} worst case ${euro(p.worst).padEnd(12)} to ${who(p)}`,
    ),
    "",
    ...r.list.map((x) => `  ${x.ok ? "ok    " : "FAILED"}  ${x.name}: ${x.says}`),
    ...r.notes.map((n) => `  note    ${n}`),
  ].join("\n");
const cell = (s) =>
  String(s)
    .replace(/[\\|`*_<>[\]]/g, "\\$&")
    .replace(/\n/g, " ");
export const asMarkdown = (r, title) =>
  [
    `### ${r.ok ? "✅" : "❌"} ${cell(r.name ?? title ?? "Policy")}: at most ${euro(r.maxLoss)} in ${r.rules.days} days`,
    "",
    "| Permission | Pays | Limit | Worst case |",
    "| --- | --- | --- | ---: |",
    ...r.permissions.map(
      (p) =>
        `| ${cell(p.label)} | ${p.anyone ? "**anyone**" : cell(who(p))} | ${euro(p.limit)} ${EACH[p.period]} | ${euro(p.worst)} |`,
    ),
    "",
    ...r.list.map((x) => `- ${x.ok ? "✅" : "❌"} **${x.name}.** ${cell(x.says)}`),
    ...r.notes.map((n) => `- ℹ️ ${cell(n)}`),
    "",
  ].join("\n");
