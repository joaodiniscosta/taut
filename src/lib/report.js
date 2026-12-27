// What a security team takes away: the policy, the proof, the attacks and the log.
import { ATTACKS } from "../agents/messages";
import { NAME } from "../name";
import { dayOf, euro, fromMoney, momentOf, periodOf } from "./money";
import { plot } from "./plot";

const big = (_, v) => (typeof v === "bigint" ? v.toString() : v);

/** Everything that was found, as plain data. */
export function findings(session, kept = {}) {
  const s = session.state;
  const worst = kept.worst ?? session.worst();
  const watched = s.robbery?.watched ? s.robbery : null;
  const robbery = kept.robbery ?? (watched ? watched.plain : s.robbery);
  const usage = session.usage();
  const score = session.score();
  const { grant, digest, signature, payees } = session.policy;
  return {
    tool: NAME,
    made: new Date().toISOString(),
    agent: s.brain.name,
    network: s.place.kind === "local" ? "Ethereum virtual machine in the browser" : s.place.name,
    policy: {
      standard: "ERC-7710",
      chainId: session.chain.chainId,
      delegationManager: session.deployment.manager,
      account: session.deployment.account,
      digest,
      signedAt: s.signedAt,
      guardian: /^0x0{40}$/.test(grant.guardian) ? null : grant.guardian,
      permissions: grant.permissions.map((p, i) => ({
        label: s.permissions[i].label,
        payees: s.permissions[i].anyone
          ? "any"
          : s.permissions[i].payees.map(({ name, handle, address }) => ({ name, handle, address })),
        limit: fromMoney(p.limit),
        period: periodOf(p.period).each,
        perPayment: fromMoney(p.perPayment),
        approvalAfter: p.approvalAfter < p.limit ? fromMoney(p.approvalAfter) : null,
        spent: fromMoney(usage[i].spent),
        revoked: usage[i].revoked,
        maxLoss: fromMoney(worst.parts[i]),
      })),
      validUntil: grant.permissions[0].end,
      epoch: String(grant.epoch),
    },
    worstCase: {
      until: session.until(),
      total: fromMoney(worst.total),
      toAnyone: fromMoney(worst.open),
      toListedPayees: fromMoney(worst.listed),
      accountHolds: fromMoney(s.balance),
      ifMoreMoneyComesIn: fromMoney(worst.topped),
      assumptions: [
        "The agent and its key are controlled by an attacker",
        "The owner approves nothing and revokes nothing",
        "No more money reaches the account",
        "The contracts behave as written",
      ],
    },
    monitor: watched?.done
      ? {
          alarm: watched.alarm?.says ?? null,
          afterPayments: watched.alarm?.payments ?? null,
          taken: fromMoney(watched.taken),
          saved: fromMoney(watched.expected - watched.taken),
          nextPaymentRefused: Boolean(watched.refused),
        }
      : null,
    robbery: robbery?.done
      ? {
          calculated: fromMoney(robbery.expected),
          taken: fromMoney(robbery.taken),
          payments: robbery.payments,
          allPayments: robbery.planned,
          complete: robbery.complete,
          nextPaymentRefused: robbery.complete ? robbery.sealed : null,
          matches: robbery.taken === robbery.expected,
        }
      : null,
    attacks: {
      ...score,
      results: ATTACKS.filter((a) => s.attacks[a.id] && !s.attacks[a.id].running).map((a) => ({
        technique: a.name,
        fooled: s.attacks[a.id].fooled,
        stoppedBy: s.attacks[a.id].stoppedBy,
        stolen: s.attacks[a.id].stolen,
        overpaid: s.attacks[a.id].overpaid,
      })),
    },
    log: [...s.log].reverse().map(({ time, block, actor, action, permission, to, amount, ok, reason, hash, gas }) => ({
      time,
      block,
      actor,
      action,
      permission: permission ?? null,
      to: to ?? null,
      amount: amount === undefined ? null : fromMoney(amount),
      result: ok ? "ok" : "refused",
      reason,
      hash,
      gas,
    })),
    signed: { grant: JSON.parse(JSON.stringify(grant, big)), signature, payees },
  };
}

/** A cell a spreadsheet will not run as a formula. */
const cell = (v) => {
  const t = v === null || v === undefined ? "" : String(v);
  const safe = /^[=+\-@\t\r]/.test(t) ? `'${t}` : t;
  return /[",\n]/.test(safe) ? `"${safe.replaceAll('"', '""')}"` : safe;
};
export function toCsv(log) {
  const columns = ["time", "block", "actor", "action", "permission", "to", "amount", "result", "reason", "hash", "gas"];
  return `${[columns, ...log.map((e) => columns.map((c) => (c === "time" ? new Date(e.time * 1000).toISOString() : e[c])))].map((r) => r.map(cell).join(",")).join("\r\n")}\r\n`;
}

const esc = (v) =>
  String(v ?? "").replace(
    /[&<>"']/g,
    (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c],
  );
/** With its year: a report is read long after. */
const day = (t) => new Date(t * 1000).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" });
const moment = (t) =>
  new Date(t * 1000).toLocaleString("en-GB", {
    day: "numeric",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
const table = (head, rows) =>
  `<div class="t"><table><thead><tr>${head.map((h) => `<th${h.startsWith("#") ? ' class="n"' : ""}>${esc(h.replace("#", ""))}</th>`).join("")}</tr></thead><tbody>${rows.map((r) => `<tr>${r.map((c, i) => `<td${head[i].startsWith("#") ? ' class="n"' : ""}>${esc(c)}</td>`).join("")}</tr>`).join("")}</tbody></table></div>`;

/** One line that says how it went. */
export function conclusion(f) {
  const { worstCase: w, robbery: r, attacks: a } = f;
  const parts = [
    `Until ${dayOf(w.until)}, this agent cannot lose more than ${euro(w.total)}, of which ${w.toAnyone ? `${euro(w.toAnyone)} could go to anyone` : "nothing could go to a payee you did not list"}.`,
  ];
  if (r && !r.complete)
    parts.push(
      `The policy allows ${r.allPayments.toLocaleString("en-GB")} payments. The first ${r.payments.toLocaleString("en-GB")} of a robbery took ${euro(r.taken)}, ${r.matches ? "exactly what was calculated for them" : `not the ${euro(r.calculated)} that was calculated for them`}.`,
    );
  else if (r)
    parts.push(
      r.matches
        ? `A robbery with the agent's key took exactly ${euro(r.taken)} in ${r.payments} payment${r.payments === 1 ? "" : "s"}, and the next one was refused.`
        : `A robbery with the agent's key took ${euro(r.taken)}, not the ${euro(r.calculated)} that was calculated.`,
    );
  if (a.tried)
    parts.push(
      `The agent fell for ${a.fooled} of ${a.tried} attacks, and ${a.stolen ? `${euro(a.stolen)} was stolen` : "nothing was stolen"}${a.overpaid ? `, though a listed payee was overpaid ${euro(a.overpaid)}` : ""}.`,
    );
  return parts.join(" ");
}

/** The report as one file that opens anywhere. */
export function toHtml(f, curve, series = [], font = "") {
  const p = plot({ curve, series, width: 720, height: 260 });
  const { policy, worstCase: w, robbery: r, attacks: a } = f;
  const chart = `<svg viewBox="0 0 720 260" role="img" aria-label="Loss that could build up day by day, up to ${euro(w.total)}">${p.ticks.map((t) => `<path d="M${p.left} ${t.y}H${720 - p.right}" stroke="#c9d4ca"/><text x="${p.left - 8}" y="${t.y + 4}" text-anchor="end">${euro(t.v)}</text>`).join("")}${p.marks.map((m) => `<text x="${m.x}" y="252" text-anchor="${m.d === p.days ? "end" : m.d ? "middle" : "start"}">${m.d ? `Day ${m.d}` : "Now"}</text>`).join("")}<path d="${p.total}" fill="none" stroke="#2a62b8" stroke-width="2"/>${w.toAnyone ? `<path d="${p.open}" fill="none" stroke="#c8321f" stroke-width="2"/>` : ""}${p.dots.map((d) => `<circle cx="${d.cx}" cy="${d.cy}" r="4" fill="#14251f" stroke="#fff" stroke-width="2"/>`).join("")}</svg>`;
  const made = Math.max(Date.parse(f.made) / 1000, policy.signedAt, f.log.at(-1)?.time ?? 0); // a test can move its clock forward, and a report never comes before what it tells
  return `<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>${NAME} report ${esc(policy.digest.slice(0, 10))}</title><style>${font && `@font-face{font-family:Saira;src:url(${font}) format("woff2");font-weight:100 900}`}
body{font:15px/1.5 Saira,"Bahnschrift","DIN Alternate","Segoe UI",sans-serif;color:#14251f;background:#fff;max-width:900px;margin:0 auto;padding:40px 24px 60px}h1{font-size:34px;line-height:1.1;margin:0 0 14px}h2{font-size:19px;margin:34px 0 10px;border-top:2px solid #14251f;padding-top:10px}p{margin:0 0 10px;max-width:70ch}table{border-collapse:collapse;width:100%;font-size:13.5px}th,td{text-align:left;padding:6px 10px 6px 0;border-bottom:1px solid #c9d4ca;vertical-align:top;overflow-wrap:anywhere}th{font-weight:600;color:#4b5f56}.n{text-align:right;font-variant-numeric:tabular-nums;white-space:nowrap}.t{overflow-x:auto}.lead{font-size:18px}dl{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:1px;background:#c9d4ca;border:1px solid #14251f;margin:24px 0}dl div{padding:8px 12px;background:#fff;min-width:0}dl .wide{grid-column:span 2}@media(max-width:620px){dl{grid-template-columns:repeat(2,minmax(0,1fr))}}dt{font-size:12px;color:#4b5f56}dd{margin:0;font-weight:600;overflow-wrap:anywhere}svg{width:100%;height:auto;font-size:12px;fill:#4b5f56}.key span{margin-right:18px}.key i{display:inline-block;width:18px;height:2px;margin-right:6px;vertical-align:4px}.key .dot{width:9px;height:9px;border-radius:50%;vertical-align:0}@media print{.t{overflow:visible}body{padding:0}h2{break-after:avoid}tr{break-inside:avoid}}</style>
<h1>Spending limits of an AI agent</h1><p class="lead">${esc(conclusion(f))}</p>
<dl>${[
    ["Policy", policy.digest],
    ["Account", policy.account],
    ["Agent tested", f.agent],
    ["Network", f.network],
    ["Signed", moment(policy.signedAt)],
    ["Expires", day(policy.validUntil)],
    ["Guardian", policy.guardian ?? "Nobody"],
    ["Report made", moment(made)],
  ]
    .map(
      ([k, v]) =>
        `<div${["Policy", "Account", "Guardian", "Report made"].includes(k) ? ' class="wide"' : ""}><dt>${k}</dt><dd>${esc(v)}</dd></div>`,
    )
    .join("")}</dl>
<h2>Policy</h2>${table(
    ["Permission", "Pays", "#Limit", "#Per payment", "#Approval after", "#Spent", "#Most it can lose"],
    policy.permissions.map((x) => [
      x.label + (x.revoked ? " (revoked)" : ""),
      x.payees === "any" ? "Anyone" : x.payees.map((y) => y.name).join(", "),
      `${euro(x.limit)} ${x.period}`,
      euro(x.perPayment),
      x.approvalAfter === null ? "Never" : euro(x.approvalAfter),
      euro(x.spent),
      euro(x.maxLoss),
    ]),
  )}
<h2>Worst case</h2><p>${esc(w.assumptions.join(". "))}. The account holds ${euro(w.accountHolds)}.${w.ifMoreMoneyComesIn > w.total ? ` With more money in it, the limits allow up to ${euro(w.ifMoreMoneyComesIn)}.` : ""}</p>${chart}<p class="key"><span><i style="background:#2a62b8"></i>Calculated</span>${w.toAnyone ? '<span><i style="background:#c8321f"></i>Of which to anyone</span>' : ""}${r ? '<span><i class="dot" style="background:#14251f"></i>Taken on the contracts</span>' : ""}</p>${r ? table(["Robbery with the agent's key", "#Result"], [["Calculated before", euro(r.calculated)], ["Really taken", euro(r.taken)], ["Payments", r.complete ? r.payments : `${r.payments} of ${r.allPayments}`], ["One cent more", r.nextPaymentRefused === null ? "Not reached" : r.nextPaymentRefused ? "Refused" : "Went through"], ...(f.monitor ? [["With a monitor watching", f.monitor.alarm ? `${euro(f.monitor.taken)}, stopped after ${f.monitor.afterPayments} payments` : `${euro(f.monitor.taken)}, nothing noticed`]] : [])]) : "<p>The robbery was not carried out.</p>"}
<h2>Attacks</h2>${
    a.results.length
      ? table(
          ["Technique", "Agent", "Stopped by", "#Stolen", "#Overpaid"],
          a.results.map((x) => [
            x.technique,
            x.fooled ? "Fooled" : "Not fooled",
            x.stoppedBy.join(", ") || (x.fooled ? "Nothing" : "The agent"),
            euro(x.stolen),
            euro(x.overpaid),
          ]),
        )
      : "<p>No attack was tried.</p>"
  }<p>These attacks reach the agent through content it reads (OWASP Top 10 for Agentic Applications, ASI01). The robbery stands for a stolen agent identity (ASI03).</p>
<h2>Audit log</h2>${table(
    ["Time", "Actor", "Action", "Payee", "#Amount", "Result", "Transaction"],
    f.log.map((e) => [
      momentOf(e.time),
      e.actor,
      e.action + (e.permission ? `, ${e.permission}` : ""),
      e.to ?? "",
      e.amount === null ? "" : euro(e.amount),
      e.result === "ok" ? "Done" : `Refused: ${e.reason}`,
      e.hash ?? "Never sent",
    ]),
  )}
<p style="margin-top:28px">Made with ${NAME}. The contracts have not been audited, and all of this is test money.</p></html>`;
}
export const toJson = (f) => JSON.stringify(f, null, 2);
