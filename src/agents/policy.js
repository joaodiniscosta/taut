// Drafts a policy from plain language: who can be paid, how much, how often.
// A model can do it, or the rules below. Either way nothing it says is trusted:
// every number and every name has to be in what the owner wrote, and the owner
// reviews the permissions before signing them.
import { badAddress, payee, plain } from "../lib/payees";

const NUMBER = String.raw`\d{1,3}(?:[ ,.]\d{3})+(?:[.,]\d{1,2})?|\d+(?:[.,]\d{1,2})?`;
const MONEY = new RegExp(String.raw`(?:€|\beur(?:os?)?\b)\s*(${NUMBER})|(${NUMBER})\s*(?:€|\beur(?:os?)?\b)`, "gi");
const EVERY = [
  ["month", /\b(a|per|each|every|this|por|cada|ao) (month|m[eê]s)\b|\bmonthly\b|\bmensa(l|is|lmente)\b|\/\s*(month|m[eê]s)/i],
  ["week", /\b(a|per|each|every|this|por|cada|à) (week|semana)\b|\bweekly\b|\bsemana(l|is|lmente)\b|\/\s*(week|semana)/i],
  ["day", /\b(a|per|each|every|por|cada|ao) (day|dia)\b|\bdaily\b|\bdi[aá]ri[oa]s?\b|\/\s*(day|dia)/i],
  ["once", /\b(once|one[- ]off|in all|in total|uma vez|no total)\b/i],
];
const ANYONE = /\b(anyone|anybody|any (shop|store|seller|vendor|site|service|one|supplier)|whoever|wherever|qualquer (pessoa|loja|sítio|site|um)|quem quer que)\b/i;
const EACH = /\b(at a time|per payment|each time|each payment|per (call|purchase|order|bill|invoice)|de cada vez|por pagamento|por compra)\b/i;
const APPROVAL = /\b(ask me|check with me|i approve|need my (ok|approval)|my approval|with my (ok|approval)|pergunta-me|preciso de aprovar|aprovo eu)\b/i;
const NAMED = /(?<!\p{L})(?:to|at|from|with|for|of|by|pay|a|à|ao|na|no|da|do|de)\s+((?:(?:Dona|Don|Dom|Sr|Sra|Mr|Mrs|Ms|Dr)\.?\s+)?\p{Lu}[\p{L}\d'’&-]*(?:\s+(?:(?:de|da|do|dos|das|and|&|e)\s+)?\p{Lu}[\p{L}\d'’&-]*)*)/gu;
const NOT_NAMES = new Set(["i", "eur", "euro", "euros", "january", "february", "march", "april", "may", "june", "july", "august", "september", "october", "november", "december", "monday", "tuesday", "wednesday", "thursday", "friday", "saturday", "sunday"]);

export const readNumber = (s) => {
  const t = s.replace(/ /g, "");
  const cents = /[.,](\d{1,2})$/.exec(t);
  const whole = (cents ? t.slice(0, cents.index) : t).replace(/[.,]/g, "");
  return Number(`${whole}.${cents ? cents[1] : 0}`);
};
export const amountsIn = (text) => [...text.matchAll(MONEY)].map((m) => ({ value: readNumber(m[1] ?? m[2]), at: m.index, end: m.index + m[0].length }));
const allNumbers = (text) => new Set([...text.matchAll(new RegExp(NUMBER, "g"))].map((m) => readNumber(m[0])));

const namesIn = (text) => {
  const found = [...text.matchAll(NAMED)].map((m) => m[1].trim()).filter((n) => !NOT_NAMES.has(plain(n)));
  const handles = [...text.matchAll(/\b([a-z0-9-]+)\.test\b/gi)].map((m) => m[1]);
  return [...new Map([...found, ...handles].map((n) => [payee(n).handle, payee(n)])).values()];
};
const what = (sentence, payees) => {
  const s = payees.reduce((t, x) => t.replace(plain(x.name), " "), plain(sentence)); // a payee's name says nothing about the purpose
  const words = [["rent", "Rent"], ["renda", "Rent"], ["hosting", "Hosting"], ["alojamento", "Hosting"], ["cloud", "Cloud"], ["storage", "Storage"], ["comput", "Computing"], ["data", "Data"], ["dados", "Data"], ["api", "APIs"], ["software", "Software"], ["licen", "Licences"], ["subscription", "Subscriptions"], ["electric", "Electricity"], ["luz", "Electricity"], ["energy", "Energy"], ["water", "Water"], ["agua", "Water"], ["internet", "Internet"], ["phone", "Phone"], ["payroll", "Payroll"], ["print", "Printing"], ["design", "Design"], ["travel", "Travel"], ["viage", "Travel"], ["grocer", "Groceries"], ["compras", "Purchases"], ["invoice", "Invoices"], ["fatura", "Invoices"], ["supplier", "Suppliers"], ["fornecedor", "Suppliers"]];
  return words.find(([w]) => new RegExp(`\\b${w}`).test(s))?.[1] ?? (payees.length ? payees[0].name.slice(0, 24) : "Payments");
};

/** The rules: one permission for each sentence that names an amount. What they do not understand stays empty for the owner to fill in. */
export function rules(text) {
  const permissions = [];
  const parts = text.split(/(?<=[.;!?])\s+(?=\S)|\n+/).map((s) => s.trim()).filter(Boolean);
  for (const part of parts) {
    const amounts = amountsIn(part);
    const payees = namesIn(part);
    const last = permissions.at(-1);
    // What an amount means depends on the words between it and the next one.
    const roles = amounts.map((a, i) => {
      const before = part.slice(i ? amounts[i - 1].end : 0, a.at);
      const after = part.slice(a.end, amounts[i + 1]?.at);
      if (/\b(above|over|more than|beyond|acima de|mais de)\b[^,;]*$/i.test(before) && APPROVAL.test(part) && !/\bno more than|n[aã]o mais de\b/i.test(before)) return "approvalAfter";
      if (EACH.test(after.split(/,|\band\b|\be\b/)[0])) return "perPayment";
      return "limit";
    });
    const pick = (role) => amounts[roles.indexOf(role)]?.value;
    const every = EVERY.find(([, r]) => r.test(part))?.[0];
    const limit = pick("limit");
    if (limit === undefined) { // it adds to the sentence before
      if (last) { last.perPayment = pick("perPayment") ?? last.perPayment; last.approvalAfter = pick("approvalAfter") ?? last.approvalAfter; }
      else if (payees.length) permissions.push({ label: what(part, payees), payees, anyone: false, limit: 0, period: every ?? "month" });
      continue;
    }
    const anyone = ANYONE.test(part); // never guessed: a permission without a payee waits for one
    permissions.push({ label: what(part, payees), payees: anyone ? [] : payees, anyone, limit, period: every ?? "once", perPayment: pick("perPayment"), approvalAfter: pick("approvalAfter") });
  }
  return permissions.slice(0, 6);
}

export const SCHEMA = {
  type: "object", required: ["permissions"], additionalProperties: false,
  properties: { permissions: { type: "array", maxItems: 6, items: { type: "object", additionalProperties: false, required: ["label", "payees", "anyone", "limit", "period", "max_per_payment", "ask_owner_above"], properties: {
    label: { type: "string", maxLength: 24 }, payees: { type: "array", maxItems: 4, items: { type: "string", maxLength: 42 } }, anyone: { type: "boolean" }, limit: { type: "number" },
    period: { type: "string", enum: ["once", "day", "week", "month"] }, max_per_payment: { type: ["number", "null"] }, ask_owner_above: { type: ["number", "null"] },
  } } } },
};
const PROMPT = `You turn a job into spending permissions for an assistant that pays bills.
Make one permission for each purpose, with the least power that still lets the job be done.
Use only names and amounts that are written in the job. Never invent one.
"payees" are the names of who gets paid. "anyone" is true only if the job says anyone can be paid.
"limit" is the most to spend in one "period". "max_per_payment" and "ask_owner_above" are null unless the job says so.
Answer with JSON only.`;

/** Keeps from a model's answer only what the owner really wrote. */
export function check(answer, text) {
  const numbers = allNumbers(text);
  const words = plain(text);
  const dropped = [];
  const permissions = (Array.isArray(answer?.permissions) ? answer.permissions : []).slice(0, 6).flatMap((s) => {
    const payees = (Array.isArray(s.payees) ? s.payees : []).filter((n) => {
      const there = typeof n === "string" && n.trim().length > 1 && words.includes(plain(n.trim())) && !badAddress(n);
      if (!there) dropped.push(`a payee you never named (${String(n).slice(0, 42)})`);
      return there;
    }).map(payee);
    const said = (n) => (typeof n === "number" && n > 0 && numbers.has(n) ? n : undefined);
    if (said(s.limit) === undefined) { dropped.push(`a limit you never wrote (€${s.limit})`); return []; }
    const anyone = s.anyone === true && ANYONE.test(text);
    if (!payees.length && !anyone) return [];
    return [{ label: String(s.label || "Payments").slice(0, 24), payees: anyone ? [] : payees, anyone, limit: s.limit, period: ["once", "day", "week", "month"].includes(s.period) ? s.period : "once", perPayment: said(s.max_per_payment), approvalAfter: said(s.ask_owner_above) }];
  });
  return { permissions, dropped };
}

export async function draftPolicy(brain, text, signal) {
  const byRules = rules(text);
  if (!brain?.complete) return { permissions: byRules, by: "rules", dropped: [] };
  try {
    const answer = await brain.complete([{ role: "system", content: PROMPT }, { role: "user", content: `Job:\n${text.slice(0, 1500)}` }], { schema: SCHEMA, name: "permissions", signal });
    const { permissions, dropped } = check(answer, text);
    if (permissions.length) return { permissions, by: "model", dropped };
    return { permissions: byRules, by: "rules", dropped };
  } catch (error) {
    if (error.name === "AbortError") throw error;
    return { permissions: byRules, by: "rules", dropped: [], error };
  }
}
