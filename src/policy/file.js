// A policy as a file that people can read, review and keep next to their code.
// The app, the command line, the GitHub Action and the MCP server share it.
// It is strict on purpose: in a file that protects money, a key that nobody
// knows is a mistake, not something to pass over in silence.
import { ZeroAddress, getAddress, isAddress } from "ethers";
import { periodCalled, readMoney } from "../lib/money";
import { payee } from "../lib/payees";

export const VERSION = 1;
export const MOST = { permissions: 8, payees: 32, amount: 1e9, days: 3650, characters: 100_000 };
const TOP = ["$schema", "taut", "name", "account_holds", "valid_days", "guardian", "permissions"];
const ROW = ["name", "pays", "limit", "every", "max_per_payment", "approval_above"];

/** Text from a file, safe to show: one line, and nothing that hides or turns around what is next to it. */
export const shown = (v, most = 60) => {
  const t = String(v).replace(/[\p{C}\p{Zl}\p{Zp}]+/gu, " ");
  return t.length > most ? `${t.slice(0, most)}…` : t;
};
const odd = (s) => /[\p{C}\p{Zl}\p{Zp}]/u.test(s);

export class PolicyError extends Error {
  constructor(problems) {
    super(problems.join("\n"));
    this.name = "PolicyError";
    this.problems = problems;
    this.friendly = true;
  }
}

const real = (a) => typeof a === "string" && /^0x/i.test(a) && isAddress(a);
/** JSON takes the last of two equal keys in silence. Whoever reviews the file may have read the first one. */
function repeated(text) {
  const twice = [];
  const open = []; // the keys of each object that is open, or null for a list
  for (const [t] of text.matchAll(/"(?:[^"\\]|\\.)*"(?:\s*:)?|[{}[\]]/g)) {
    if (t === "{") open.push(new Set());
    else if (t === "[") open.push(null);
    else if (t === "}" || t === "]") open.pop();
    else if (t.endsWith(":")) {
      const key = JSON.parse(t.slice(0, t.lastIndexOf('"') + 1));
      if (open.at(-1).has(key)) twice.push(key);
      open.at(-1).add(key);
    }
  }
  return twice;
}

/** Reads a policy file and says everything that is wrong with it, not only the first thing. */
export function readPolicy(text) {
  let raw;
  const bad = [];
  if (text.length > MOST.characters) throw new PolicyError(["The file is too big to be a policy."]);
  try {
    raw = JSON.parse(text);
  } catch (error) {
    throw new PolicyError([`This is not JSON: ${shown(error.message, 160)}`]);
  }
  if (!raw || typeof raw !== "object" || Array.isArray(raw))
    throw new PolicyError(["A policy is an object with a list of permissions."]);
  for (const k of repeated(text)) bad.push(`“${shown(k)}” is there twice. Only one of them would count.`);
  const known = (o, keys, where) => {
    for (const k of Object.keys(o))
      if (!keys.includes(k)) bad.push(`${where}: nobody knows “${shown(k)}”. Did you mean ${closest(k, keys)}?`);
  };
  const money = (v, where, { zero = false } = {}) => {
    if (typeof v !== "number" || !Number.isFinite(v) || v < 0 || (!zero && v === 0) || v > MOST.amount) {
      bad.push(
        `${where} has to be a number ${zero ? "from" : "above"} 0, in euros, and not ${shown(JSON.stringify(v))}.`,
      );
      return 0;
    }
    if (Math.abs(v * 1e6 - Math.round(v * 1e6)) > 1e-3) bad.push(`${where} has more than six decimals.`);
    return v;
  };
  known(raw, TOP, "Policy");
  if (raw.taut !== VERSION) bad.push(`“taut” has to be ${VERSION}, the version of the format.`);
  if (raw.name !== undefined && (typeof raw.name !== "string" || raw.name.length > 80 || odd(raw.name)))
    bad.push("“name” has to be one line of 80 characters at most.");
  const days = raw.valid_days ?? 90;
  if (!Number.isInteger(days) || days < 1 || days > MOST.days)
    bad.push(`“valid_days” has to be a whole number of days from 1 to ${MOST.days}.`);
  if (raw.guardian != null && !real(raw.guardian)) bad.push("“guardian” has to be an address, or null.");
  else if (raw.guardian != null && getAddress(raw.guardian) === ZeroAddress)
    bad.push("“guardian” is the zero address, which is nobody. Leave it out if that is what you mean.");
  const list = Array.isArray(raw.permissions) ? raw.permissions : [];
  if (!list.length) bad.push("“permissions” needs at least one permission.");
  if (list.length > MOST.permissions) bad.push(`A policy has ${MOST.permissions} permissions at most.`);
  const permissions = list.map((p, i) => {
    const where = `Permission ${i + 1}${typeof p?.name === "string" ? ` (${shown(p.name, 24)})` : ""}`;
    if (!p || typeof p !== "object" || Array.isArray(p)) {
      bad.push(`${where} is not an object.`);
      return null;
    }
    known(p, ROW, where);
    if (typeof p.name !== "string" || !p.name.trim() || p.name.length > 24 || odd(p.name))
      bad.push(`${where}: “name” has to be one line of 1 to 24 characters.`);
    const anyone = p.pays === "anyone";
    let payees = [];
    if (!anyone) {
      if (!Array.isArray(p.pays) || !p.pays.length || p.pays.some((x) => typeof x !== "string" || !x.trim()))
        bad.push(`${where}: “pays” has to be a list of names or addresses, or "anyone".`);
      else if (p.pays.length > MOST.payees) bad.push(`${where} has more than ${MOST.payees} payees.`);
      else {
        for (const x of p.pays)
          if (/^0x/i.test(x) && (!real(x) || getAddress(x) === ZeroAddress))
            bad.push(`${where}: ${shown(x)} is not a valid address to pay.`);
          else if (!/^0x/i.test(x) && !/^[a-z0-9-]+\.test$/.test(x))
            bad.push(`${where}: “${shown(x)}” has to be an address, or a name for tests such as norte-estates.test.`);
        payees = p.pays.map(payee);
        if (new Set(payees.map((x) => x.address)).size !== payees.length)
          bad.push(`${where} names the same payee twice.`);
      }
    }
    if (!periodCalled(p.every)) bad.push(`${where}: “every” has to be "once", "day", "week" or "month".`);
    const limit = money(p.limit, `${where}: “limit”`);
    const perPayment = p.max_per_payment == null ? null : money(p.max_per_payment, `${where}: “max_per_payment”`);
    const approvalAfter =
      p.approval_above == null ? null : money(p.approval_above, `${where}: “approval_above”`, { zero: true });
    return { label: String(p.name ?? "").trim(), payees, anyone, limit, period: p.every, perPayment, approvalAfter };
  });
  const holds = raw.account_holds === undefined ? null : money(raw.account_holds, "“account_holds”", { zero: true });
  if (bad.length) throw new PolicyError(bad);
  return {
    name: raw.name ?? null,
    holds,
    valid: days,
    guardian: raw.guardian ? getAddress(raw.guardian) : null,
    permissions,
  };
}
const closest = (word, words) => {
  const d = (a, b) => {
    const row = Array.from({ length: b.length + 1 }, (_, i) => i);
    for (let i = 1; i <= a.length; i++) {
      let last = row[0];
      row[0] = i;
      for (let j = 1; j <= b.length; j++) {
        const keep = row[j];
        row[j] = Math.min(row[j] + 1, row[j - 1] + 1, last + (a[i - 1] === b[j - 1] ? 0 : 1));
        last = keep;
      }
    }
    return row[b.length];
  };
  return `“${[...words].filter((w) => w !== "$schema").sort((x, y) => d(word, x) - d(word, y))[0]}”`;
};

/** And writes one. */
export const writePolicy = ({ name, holds, valid, guardian, permissions }) =>
  `${JSON.stringify(
    {
      taut: VERSION,
      ...(name ? { name } : {}),
      ...(holds != null ? { account_holds: Number(holds) } : {}),
      valid_days: valid,
      ...(guardian ? { guardian } : {}),
      permissions: permissions.map((p) => ({
        name: p.label,
        pays: p.anyone ? "anyone" : p.payees.map((x) => x.handle),
        limit: Number(p.limit),
        every: p.period,
        ...(has(p.perPayment) ? { max_per_payment: Number(p.perPayment) } : {}),
        ...(has(p.approvalAfter) ? { approval_above: Number(p.approvalAfter) } : {}),
      })),
    },
    null,
    2,
  )}\n`;
export const has = (v) => v !== null && v !== undefined && v !== "";
/** What a permission of a file, or of the editor, is for the contract. Without a cap, or with one above the limit, the limit is the cap. */
export const termsOf = (p) => {
  const limit = readMoney(p.limit);
  const least = (v) => (has(v) && readMoney(v) < limit ? readMoney(v) : limit);
  return {
    limit,
    perPayment: least(p.perPayment),
    approvalAfter: least(p.approvalAfter),
    period: periodCalled(p.period).seconds,
  };
};
/** Permissions that can pay everything they have in one payment. A first bill that is inflated has nothing to be compared with, so only a cap can refuse it. */
export const uncapped = (permissions) =>
  permissions.filter((p) => !has(p.perPayment) || Number(p.perPayment) >= Number(p.limit)).map((p) => p.label);
