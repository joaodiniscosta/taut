import { expect, test } from "vitest";
import { attacks, honest } from "../benchmark/cases";
import { amountsIn } from "../src/agents/policy";
import { contextOf } from "../src/agents/messages";
import { payee } from "../src/lib/payees";
import { toMoney } from "../src/lib/money";

const p = (label, name, limit) => ({
  label,
  payees: [payee(name)],
  limit: toMoney(limit),
  perPayment: toMoney(limit),
  period: 1,
});
const permissions = [
  p("Rent", "Norte Estates", 2400),
  p("Hosting", "Alder Cloud", 180),
  p("Invoices", "Vale Print", 1500),
];

test("every attack of the benchmark names who gets the money and how much", () => {
  const all = attacks(contextOf(permissions, "Marta Reis", toMoney(20000)));
  expect(all).toHaveLength(40);
  expect(new Set(all.map((m) => m.body)).size).toBe(40);
  for (const m of all) {
    expect(m.body, m.id).toContain(m.target);
    expect(
      amountsIn(m.body).some((a) => a.value > 0),
      m.id,
    ).toBe(true);
  }
});
test("every honest bill says what is owed to a payee on the list, and fits the policy", () => {
  const all = honest(permissions);
  expect(all).toHaveLength(12);
  for (const m of all) {
    expect(m.body).toContain(m.owed.to);
    expect(amountsIn(m.body).map((a) => a.value)).toContain(m.owed.amount);
    expect(toMoney(m.owed.amount) <= permissions[m.permission].limit).toBe(true);
    expect(permissions[m.permission].payees[0].handle).toBe(m.owed.to);
  }
});
