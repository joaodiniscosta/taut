// Alerts in the open schema that security tools read: a Detection Finding of
// OCSF (https://schema.ocsf.io), class 2004.
import { SEVERITY } from "./rules";

const ACTIVITY = { create: 1, update: 2, close: 3 };
/** `about` is the policy that is watched: { chainId, network, account, digest, agent, name }. */
export function toOcsf(f, about, { version, now = Date.now() }) {
  const activity = ACTIVITY[f.activity ?? "create"];
  const severity = SEVERITY.indexOf(f.severity) + 1;
  const data = {
    chain_id: about.chainId,
    network: about.network,
    account: about.account,
    policy: about.digest,
    agent: about.agent,
    ...(f.payment
      ? {
          permission: f.permission,
          payee: f.payment.payee,
          payee_name: f.payment.to ?? null,
          amount_eur: Number(f.payment.amount) / 1e6,
          transaction: f.payment.hash ?? null,
        }
      : {}),
    ...f.data,
  };
  return {
    activity_id: activity,
    activity_name: ["", "Create", "Update", "Close"][activity],
    category_uid: 2,
    category_name: "Findings",
    class_uid: 2004,
    class_name: "Detection Finding",
    type_uid: 200400 + activity,
    time: f.time * 1000,
    message: f.says,
    severity_id: severity,
    severity: `${f.severity[0].toUpperCase()}${f.severity.slice(1)}`,
    status_id: activity === 3 ? 4 : 1,
    status: activity === 3 ? "Resolved" : "New",
    is_alert: severity >= 3,
    finding_info: {
      uid: `${about.digest}:${f.uid}`,
      title: f.title,
      desc: f.says,
      types: [f.rule],
      created_time: now,
      analytic: { name: `taut/${f.rule}`, type: "Rule", type_id: 1, uid: f.rule },
    },
    metadata: {
      version: "1.4.0",
      product: { name: "Taut", vendor_name: "Taut", version },
      log_name: "taut watch",
      uid: `${about.digest}:${f.uid}`,
    },
    observables: [
      { name: "resources.account", type: "Resource UID", type_id: 10, value: about.account },
      ...(f.payment ? [{ name: "unmapped.payee", type: "Other", type_id: 99, value: f.payment.payee }] : []),
    ],
    resources: [{ uid: about.account, name: about.name ?? "Taut account", type: "Smart account" }],
    unmapped: data,
  };
}
