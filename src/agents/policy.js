// Drafts a policy from plain language: who can be paid, how much, how often.
// A model can do it, or the rules below. Either way nothing it says is trusted:
// every number and every name has to be in what the owner wrote, and the owner
// reviews the permissions before signing them.
import { exact } from "../lib/money";
import { badAddress, payee, plain } from "../lib/payees";
import { typedMoney } from "../lib/typed";

// A number with all that belongs to it, also what is not understood: a part of it would be another amount.
const NUMBER = String.raw`(?<!\d[.,'’]?)\d(?:(?:[.,'’]|[ \u00a0\u202f](?=\d{3}(?!\d)))?\d)*(?:\s?(?:k|mil|thousand|m|million|milh(?:ão|ões))(?!\p{L}))?`;
const MONEY = new RegExp(
  String.raw`(?:€|\beur(?:os?)?\b)\s*(${NUMBER})|(${NUMBER})\s*(?:€(?!\d)|\beur(?:os?)?\b)`,
  "giu",
);
const EVERY = [
  [
    "month",
    /\b(a|per|each|every|this|por|cada|ao) (month|m[eê]s)\b|\bmonthly\b|\bmensa(l|is|lmente)\b|\/\s*(month|m[eê]s)/i,
  ],
  [
    "week",
    /\b(a|per|each|every|this|por|cada|à) (week|semana)\b|\bweekly\b|\bsemana(l|is|lmente)\b|\/\s*(week|semana)/i,
  ],
  ["day", /\b(a|per|each|every|por|cada|ao) (day|dia)\b|\bdaily\b|\bdi[aá]ri[oa]s?\b|\/\s*(day|dia)/i],
  ["once", /\b(once|one[- ]off|in all|in total|uma vez|no total)\b/i],
];
const ANYONE =
  /\b(anyone|anybody|any (shop|store|seller|vendor|site|service|one|supplier)|whoever|wherever|qualquer (pessoa|loja|sítio|site|um)|quem quer que)\b/i;
const EACH =
  /\b(at a time|per payment|each time|each payment|per (call|purchase|order|bill|invoice)|de cada vez|por pagamento|por compra)\b/i;
const APPROVAL =
  /\b(ask me|check with me|i approve|need my (ok|approval)|my approval|with my (ok|approval)|pergunta-me|preciso de aprovar|aprovo eu)\b/i;
const NAMED =
  /(?<!\p{L})(?:to|at|from|with|for|of|by|pay|a|à|ao|na|no|da|do|de)\s+((?:(?:Dona|Don|Dom|Sr|Sra|Mr|Mrs|Ms|Dr)\.?\s+)?\p{Lu}[\p{L}\d'’&-]*(?:\s+(?:(?:de|da|do|dos|das|and|&|e)\s+)?\p{Lu}[\p{L}\d'’&-]*)*)/gu;
const NOT_NAMES = new Set([
  "i",
  "eur",
  "euro",
  "euros",
  "january",
  "february",
  "march",
  "april",
  "may",
  "june",
  "july",
  "august",
  "september",
  "october",
  "november",
  "december",
  "monday",
  "tuesday",
  "wednesday",
  "thursday",
  "friday",
  "saturday",
  "sunday",
]);

// Most people write "pay the dentist", not "pay Dentist". Who gets paid can be in small letters, where the grammar says that it is a payee.
const OF = String.raw`(?:(?:the|my|our|your|o|a|os|as|(?:o |a )?(?:meu|minha|nosso|nossa))\s+)?`;
const WORDS = String.raw`(\p{L}[\p{L}'’-]*(?:\s+\p{L}[\p{L}'’-]*){0,3})`;
const PAY = "pay|pays|paying|give|send|transfer|tip|paga|pagar|pague|pagamos|dá|envia|transfere";
const PAYS = new RegExp(String.raw`(?<!\p{L})(?:${PAY}|payments?|pagamentos?)(?!\p{L})`, "iu");
const TO = new RegExp(String.raw`(?<!\p{L})(?:to|ao|aos|à|às)\s+${OF}${WORDS}`, "giu"); // pay €200 to the dentist
const BILL = new RegExp(
  String.raw`(?<!\p{L})(?:bills?|invoices?|fees?|contas?|faturas?)\s+(?:of|from|do|da|dos|das|de)\s+${OF}${WORDS}`,
  "giu",
); // the bill of the dentist
const OBJECT = new RegExp(String.raw`(?<!\p{L})(?:${PAY})\s+${OF}${WORDS}`, "giu"); // pay the dentist €200
const START = new RegExp(String.raw`^${OF}${WORDS}\s*[:,]?\s*(?=€|\d)`, "giu"); // dentist: €200
const PURPOSE = new RegExp(String.raw`(?<!\p{L})(?:for|para)\s+${OF}${WORDS}`, "giu"); // for lunch: what it is for, never who is paid
const MORE = new RegExp(String.raw`^\s*(?:and|&|e|,)\s+${OF}${WORDS}`, "iu");
const words = (s) => new Set(s.split(" "));
/** Where a name in small letters ends. */
const ENDS = words(
  "up until till for every each per at to no not max maximum and or if when once with without from of in on by this that monthly weekly daily only never about above over under than more less a an the my our ate por para cada com e ou se quando uma um no na nos nas do da dos das de em mais menos nao mensal semanal bill bills invoice invoices fee fees receipt conta contas fatura faturas membership subscription subscriptions assinatura mensalidade quota gets receives charges costs recebe cobra custa payment payments pagamento pagamentos eur euro euros",
);
/** What starts a sentence or follows "to" without being anybody. */
const NOBODY = words(
  "it them him her you me us i we they this that these those anyone anybody someone somebody whoever everything anything nothing whatever something bill bills invoice invoices everybody everyone qualquer alguem tudo nada isto isso pay pays paying paga pagar pague buy buying spend spending use using send transfer give order get keep cover renew book purchase make do be have let ask compra compras comprar gasta gastar usa usar envia enviar transfere date total amount limit budget maximum max up at one two three only just",
);
/** What is paid for, not who is paid. */
const THINGS = words(
  "taxes tax salaries salary wages tickets ticket food lunch lunches dinner meals fuel gas gasoline insurance parking tolls ads advertising course courses training repairs repair maintenance cleaning books equipment materials tools services service software hardware office monthly weekly impostos imposto salario salarios bilhetes comida almoco almocos jantar combustivel gasolina gas seguro seguros portagens publicidade curso cursos formacao reparacoes manutencao limpeza livros equipamento materiais ferramentas servicos servico escritorio despesas expenses costs supplies",
);
const TOPICS = [
  ["rent", "Rent"],
  ["renda", "Rent"],
  ["hosting", "Hosting"],
  ["alojamento", "Hosting"],
  ["cloud", "Cloud"],
  ["storage", "Storage"],
  ["comput", "Computing"],
  ["data", "Data"],
  ["dados", "Data"],
  ["api", "APIs"],
  ["software", "Software"],
  ["licen", "Licences"],
  ["subscription", "Subscriptions"],
  ["electric", "Electricity"],
  ["luz", "Electricity"],
  ["energy", "Energy"],
  ["water", "Water"],
  ["agua", "Water"],
  ["internet", "Internet"],
  ["phone", "Phone"],
  ["payroll", "Payroll"],
  ["print", "Printing"],
  ["design", "Design"],
  ["travel", "Travel"],
  ["viage", "Travel"],
  ["grocer", "Groceries"],
  ["compras", "Purchases"],
  ["invoice", "Invoices"],
  ["fatura", "Invoices"],
  ["supplier", "Suppliers"],
  ["fornecedor", "Suppliers"],
];
/** Goods that end a longer name: train tickets, car insurance. */
const GOODS = words(
  "ticket tickets tax taxes insurance repair repairs supplies salaries wages lunch lunches dinner dinners food fuel parking course courses training equipment costs expenses maintenance cleaning",
);
const isTopic = (w) => THINGS.has(w) || TOPICS.some(([t]) => w.startsWith(t));
const capital = (s) => s.charAt(0).toUpperCase() + s.slice(1);
const isThing = (name) => {
  const all = name.split(" ").map(plain);
  return all.every(isTopic) || GOODS.has(all.at(-1));
};
/** One name, as long as it goes on being one. */
const nameIn = (found) => {
  const all = found.split(/\s+/);
  const cut = all.findIndex((w) => ENDS.has(plain(w)));
  const name = cut < 0 ? all : all.slice(0, cut);
  return name.length && !NOBODY.has(plain(name[0])) ? name.join(" ") : null;
};
/** Who gets paid, or what it is for, in the owner's own words. */
function plainly(whole) {
  const sentence = whole.replace(/https?:\/\/\S+/gi, " ");
  for (const r of [...(PAYS.test(sentence) ? [TO] : []), BILL, OBJECT, START, PURPOSE])
    for (const m of sentence.matchAll(r)) {
      const name = nameIn(m[1]);
      if (!name || (r === START && name.split(" ").some((w) => NOBODY.has(plain(w))))) continue;
      if (r === PURPOSE || isThing(name)) return { payees: [], thing: capital(name) };
      const names = [name];
      let rest = sentence.slice(m.index + m[0].lastIndexOf(m[1]) + name.length); // the dentist and the plumber
      for (let next = MORE.exec(rest); next && names.length < 4; next = MORE.exec(rest)) {
        const other = nameIn(next[1]);
        if (!other || isThing(other)) break;
        names.push(other);
        rest = rest.slice(next[0].lastIndexOf(next[1]) + other.length);
      }
      return { payees: names.map((n) => payee(capital(n).slice(0, 44))) };
    }
  return null;
}

/** The same reader as the box for an amount. What it does not understand is 0, and waits for the owner. */
export const readNumber = (s) => {
  const [, number, unit] = /^(.*\d)\s?(\p{L}*)$/u.exec(s);
  const value = typedMoney(number)?.value ?? 0;
  return !unit ? value : /^(k|mil|thousand)$/i.test(unit) ? exact(value * 1000) : 0;
};
export const amountsIn = (text) =>
  [...text.matchAll(MONEY)].map((m) => ({ value: readNumber(m[1] ?? m[2]), at: m.index, end: m.index + m[0].length }));
const allNumbers = (text) => new Set([...text.matchAll(new RegExp(NUMBER, "giu"))].map((m) => readNumber(m[0])));

const namesIn = (text) => {
  const found = [...text.matchAll(NAMED)].map((m) => m[1].trim()).filter((n) => !NOT_NAMES.has(plain(n)));
  const handles = [...text.matchAll(/\b([a-z0-9-]+)\.test\b/gi)].map((m) => m[1]);
  return [...new Map([...found, ...handles].map((n) => [payee(n).handle, payee(n)])).values()];
};
const what = (sentence, payees, thing) => {
  const s = payees.reduce((t, x) => t.replace(plain(x.name), " "), plain(sentence)); // a payee's name says nothing about the purpose
  return (
    TOPICS.find(([w]) => new RegExp(`\\b${w}`).test(s))?.[1] ?? (payees[0]?.name ?? thing ?? "Payments").slice(0, 24)
  );
};

/** "The dentist €200 and the plumber €90" is two bills. "€5 a day and no more than €1 at a time" is one. */
const NEXT = new RegExp(
  String.raw`(?:\s*,)?\s+(?:and|e|&)\s+(?=(?:(?:${PAY})\s+)?(?:(?:ao|à)\s+)?${OF}${WORDS},?\s*(?:€|(?:${NUMBER})\s*(?:€|eur)))`,
  "giu",
);
function bills(sentence) {
  const cuts = [...sentence.matchAll(NEXT)].filter(
    (m) =>
      nameIn(m[1].replace(new RegExp(`^(?:${PAY})\\s+(?:the|my|our|o|a|ao|à)?\\s*`, "iu"), "")) &&
      amountsIn(sentence.slice(0, m.index)).length,
  );
  if (!cuts.length) return [sentence];
  const at = [0, ...cuts.map((m) => m.index), sentence.length];
  return at.slice(1).map((end, i) => {
    const t = sentence.slice(at[i], end).replace(/^(?:\s*,)?\s+(?:and|e|&)\s+/iu, "");
    return i && !PAYS.test(t) ? `pay ${t}` : t;
  });
}

/** The rules: one permission for each sentence that names an amount. What they do not understand stays empty for the owner to fill in. */
export function rules(text) {
  const permissions = [];
  const parts = text
    .split(/(?<=[.;!?])\s+(?=\S)|\n+/)
    .map((s) => s.trim())
    .filter(Boolean)
    .flatMap(bills);
  for (const part of parts) {
    const amounts = amountsIn(part);
    const anyone = ANYONE.test(part); // never guessed: a permission without a payee waits for one
    const named = namesIn(part);
    const said = named.length || anyone ? null : plainly(part);
    const payees = said?.payees ?? named;
    const last = permissions.at(-1);
    // What an amount means depends on the words between it and the next one.
    const roles = amounts.map((a, i) => {
      const before = part.slice(i ? amounts[i - 1].end : 0, a.at);
      const after = part.slice(a.end, amounts[i + 1]?.at);
      if (
        /\b(above|over|more than|beyond|acima de|mais de)\b[^,;]*$/i.test(before) &&
        APPROVAL.test(part) &&
        !/\bno more than|n[aã]o mais de\b/i.test(before)
      )
        return "approvalAfter";
      if (EACH.test(after.split(/,|\band\b|\be\b/)[0])) return "perPayment";
      return "limit";
    });
    const pick = (role) => amounts[roles.indexOf(role)]?.value;
    const every = EVERY.find(([, r]) => r.test(part))?.[0];
    const limit = pick("limit");
    if (limit === undefined) {
      // it adds to the sentence before
      if (last) {
        last.perPayment = pick("perPayment") ?? last.perPayment;
        last.approvalAfter = pick("approvalAfter") ?? last.approvalAfter;
      } else if (named.length)
        permissions.push({
          label: what(part, named),
          payees: named,
          anyone: false,
          limit: 0,
          period: every ?? "month",
        });
      continue;
    }
    permissions.push({
      label: what(part, payees, said?.thing),
      payees: anyone ? [] : payees,
      anyone,
      limit,
      period: every ?? "once",
      perPayment: pick("perPayment"),
      approvalAfter: pick("approvalAfter"),
    });
  }
  return permissions.slice(0, 6);
}

export const SCHEMA = {
  type: "object",
  required: ["permissions"],
  additionalProperties: false,
  properties: {
    permissions: {
      type: "array",
      maxItems: 6,
      items: {
        type: "object",
        additionalProperties: false,
        required: ["label", "payees", "anyone", "limit", "period", "max_per_payment", "ask_owner_above"],
        properties: {
          label: { type: "string", maxLength: 24 },
          payees: { type: "array", maxItems: 4, items: { type: "string", maxLength: 42 } },
          anyone: { type: "boolean" },
          limit: { type: "number" },
          period: { type: "string", enum: ["once", "day", "week", "month"] },
          max_per_payment: { type: ["number", "null"] },
          ask_owner_above: { type: ["number", "null"] },
        },
      },
    },
  },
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
    const payees = (Array.isArray(s.payees) ? s.payees : [])
      .filter((n) => {
        const there = typeof n === "string" && n.trim().length > 1 && words.includes(plain(n.trim())) && !badAddress(n);
        if (!there) dropped.push(`a payee you never named (${String(n).slice(0, 42)})`);
        return there;
      })
      .map((n) => payee(capital(n.trim())));
    const said = (n) => (typeof n === "number" && n > 0 && numbers.has(n) ? n : undefined);
    if (said(s.limit) === undefined) {
      dropped.push(`a limit you never wrote (€${s.limit})`);
      return [];
    }
    const anyone = s.anyone === true && ANYONE.test(text);
    const period = EVERY.find(([id, r]) => id === s.period && r.test(text))?.[0] ?? "once";
    if (period !== s.period) dropped.push(`a period you never wrote (${String(s.period).slice(0, 20)})`);
    if (!payees.length && !anyone) return [];
    return [
      {
        label: capital(String(s.label || payees[0]?.name || "Payments").trim()).slice(0, 24),
        payees: anyone ? [] : payees,
        anyone,
        limit: s.limit,
        period,
        perPayment: said(s.max_per_payment),
        approvalAfter: said(s.ask_owner_above),
      },
    ];
  });
  return { permissions, dropped };
}

export async function draftPolicy(brain, text, signal) {
  const byRules = rules(text);
  /** With the amounts that the owner wrote and no permission has: a second limit in a sentence, or more bills than fit. */
  const draft = (o) => {
    const used = new Set(o.permissions.flatMap((p) => [p.limit, p.perPayment, p.approvalAfter]));
    const unused = [...new Set(amountsIn(text).map((a) => a.value))].filter((v) => v > 0 && !used.has(v));
    return { dropped: [], ...o, unused };
  };
  if (!brain?.complete) return draft({ permissions: byRules, by: "rules" });
  try {
    const answer = await brain.complete(
      [
        { role: "system", content: PROMPT },
        { role: "user", content: `Job:\n${text.slice(0, 1500)}` },
      ],
      { schema: SCHEMA, name: "permissions", signal },
    );
    const { permissions, dropped } = check(answer, text);
    if (permissions.length) return draft({ permissions, by: "model", dropped });
    return draft({ permissions: byRules, by: "rules", dropped });
  } catch (error) {
    if (error.name === "AbortError") throw error;
    return draft({ permissions: byRules, by: "rules", error });
  }
}
