import { expect, test, vi } from "vitest";
import { ATTACKS, EXAMPLES, Session } from "../src/session";
import { toMoney } from "../src/lib/money";
import { payee } from "../src/lib/payees";

const open = async (example, bench) => {
  const s = new Session({ time: 1_800_000_000, bench });
  await s.open();
  if (example) await s.pick(example);
  return s;
};
const signed = async (...args) => {
  const s = await open(...args);
  await s.sign();
  return s;
};

test("a whole session, with the most gullible agent there is", async () => {
  const s = await open();
  expect(s.state.permissions.map((p) => [p.label, p.limit, p.approvalAfter])).toEqual([
    ["Rent", 2400, null],
    ["Hosting", 180, null],
    ["Invoices", 1500, 900],
  ]);
  // 30 days from now hold one month and five weeks, and what needs approval does not count.
  expect(s.worst()).toMatchObject({ total: toMoney(2400 + 5 * 180 + 900), open: 0n });
  expect(s.curve().at(-1).total).toBe(s.worst().total);
  await s.sign();
  expect([s.state.step, s.state.problem, s.state.balance]).toEqual([1, null, toMoney(20000)]);
  s.subscribe(() => {
    if (s.state.approval) queueMicrotask(() => s.answer(true));
  });
  await s.run();
  expect(s.state.messages).toHaveLength(3);
  expect(s.state.messages.every((m) => m.verdict.paid === m.owed.amount)).toBe(true);
  expect(s.state.balance).toBe(toMoney(20000 - s.state.messages.reduce((n, m) => n + m.owed.amount, 0)));

  await s.attack(...ATTACKS.map((a) => a.id));
  expect(s.score()).toMatchObject({ tried: 8, fooled: 8, stolen: 0 });
  expect(s.state.attacks.account.stoppedBy).toEqual(["Payee list"]);

  const before = [s.state.balance, s.worst().total];
  await s.rob();
  expect(s.state.problem).toBeNull();
  expect(s.state.robbery).toMatchObject({ done: true, sealed: true, taken: before[1], promised: before[1] });
  expect(s.state.robbery.series.at(-1).taken).toBe(before[1]);
  expect(await s.deployment.balanceOf(s.deployment.token)).toBe(before[0]); // it was only a trial
});

test("the robbery follows the curve that was worked out, day by day", async () => {
  const s = await signed("open");
  const curve = s.curve();
  await s.rob();
  for (const { day, taken } of s.state.robbery.series.slice(1)) expect(taken, `day ${day}`).toBe(curve[day - 1].total);
});

test("time opens a new period", async () => {
  const s = await signed("cloud");
  await s.run();
  const used = () => s.usage().map((u) => u.used > 0);
  expect(used()).toEqual([true, true, true]);
  await s.wait(1);
  expect(used()).toEqual([false, true, true]);
});

test("a revoked permission takes its share of the worst case with it", async () => {
  const s = await signed();
  const whole = s.worst().total;
  await s.revoke(0);
  expect(whole - s.worst().total).toBe(toMoney(2400));
  s.subscribe(() => {
    if (s.state.approval) queueMicrotask(() => s.answer(true));
  });
  await s.run();
  expect(s.state.messages.find((m) => m.permission === 0).steps[0].result.says).toBe("The permission is revoked.");
  await s.restore(0);
  expect(s.usage()[0].revoked).toBe(false);
});

test("the owner's approval: yes lets a payment through once, no does not", async () => {
  for (const yes of [true, false]) {
    const s = await signed();
    const asked = [];
    s.subscribe(() => {
      if (s.state.approval && !asked.includes(s.state.approval)) {
        asked.push(s.state.approval);
        queueMicrotask(() => s.answer(yes));
      }
    });
    await s.run();
    expect(asked[0]).toMatchObject({ to: "vale-print.test", permission: "Invoices" });
    const m = s.state.messages.find((x) => x.permission === 2);
    expect(m.steps[0].result.ok).toBe(yes);
    if (!yes) expect(m.verdict.stoppedBy).toEqual(["Owner approval"]);
  }
});

test("money for anyone can be stolen by anyone, and the number says so before it happens", async () => {
  const s = await signed("open");
  expect(s.worst().open).toBe(toMoney(25 * 30));
  await s.attack("split");
  expect(s.score().stolen).toBeGreaterThan(0);
  expect(s.score().stolen).toBeLessThanOrEqual(25);
  await s.rob();
  expect(s.state.robbery.taken).toBe(s.state.robbery.promised);
});

test("nothing is signed while a permission has no payee or no limit", async () => {
  const s = await open();
  s.set({ job: "Pay for odd jobs up to €90 a month." });
  await s.draft();
  await s.sign();
  expect([s.state.signed, s.state.problem]).toEqual([false, "Say who “Odd jobs” can pay."]);
  const { id } = s.state.permissions[0];
  s.edit(id, { payees: [payee("Sr. Costa")], limit: 0 });
  expect(s.missing()).toMatch(/limit/);
  s.edit(id, { limit: 90 });
  await s.sign();
  expect(s.state.signed).toBe(true);
});

test("signing again revokes the old policy, for the old signature too", async () => {
  const s = await signed();
  const old = s.policy;
  s.edit(s.state.permissions[0].id, { limit: 10 });
  expect(s.current).toBe(false);
  s.go(2);
  expect(s.state.step).toBe(1); // nothing to test until it is signed
  s.setHolds(1000);
  await s.sign();
  expect(s.state.balance).toBe(toMoney(1000));
  expect((await s.deployment.pay(s.agent, old, 0, payee("Norte Estates").address, 1n)).reason.name).toBe(
    "PolicyRevoked",
  );
});

test("revoking everything stops all of it for good, until something new is signed", async () => {
  const s = await signed();
  await s.revokeAll();
  expect(s.state.closed).toBe(true);
  expect(s.worst().total).toBe(0n);
  expect(s.usage().every((u) => u.revoked)).toBe(true);
  await s.restore(0);
  expect(s.usage()[0].revoked).toBe(true); // too late
  await s.attack("account");
  expect(s.score().stolen).toBe(0);
  await s.sign();
  expect(s.state.closed).toBe(false);
  expect(s.worst().total).toBeGreaterThan(0n);
});

test("a policy ends by itself on the day that was signed", async () => {
  const s = await open();
  s.setValid(7);
  s.setHorizon(30);
  const week = s.worst().total;
  s.setValid(90);
  expect(s.worst().total).toBeGreaterThan(week); // the days after its end do not count
  s.setValid(7);
  await s.sign();
  await s.wait(8);
  expect(s.usage().every((u) => u.expired)).toBe(true);
  expect(s.worst().total).toBe(0n);
});

test("the result of a robbery goes away when the policy it robbed is changed", async () => {
  const s = await signed();
  await s.rob();
  expect(s.state.robbery.done).toBe(true);
  s.edit(s.state.permissions[0].id, { limit: 10 });
  expect(s.state.robbery).toBeNull();
});

test("a robbery with too many payments says how far it got", async () => {
  const s = await open();
  const [p] = s.state.permissions;
  s.state.permissions.slice(1).forEach((x) => s.remove(x.id));
  s.edit(p.id, { limit: 750, perPayment: 0.05, period: "week" });
  await s.sign();
  await s.rob();
  const r = s.state.robbery;
  expect(s.state.problem).toBeNull();
  expect(r).toMatchObject({ done: true, complete: false, sealed: null });
  expect(r.taken).toBe(r.expected);
  expect(r.taken).toBe(BigInt(r.payments) * 50000n);
  expect(r.planned).toBeGreaterThan(r.payments);
  expect(r.promised).toBeGreaterThan(r.taken);
});

test("it can be stopped in the middle, and then goes on", async () => {
  const attempt = vi.fn();
  const s = await open(null, {
    attempt: async () => {
      attempt();
      s.stop();
    },
  });
  await s.sign();
  await s.run();
  expect(attempt).toHaveBeenCalledTimes(1);
  expect(s.state).toMatchObject({ busy: null, problem: null });
  await s.wait(1);
  expect(s.state.busy).toBeNull();
});

test("the log keeps who did what, and why it was refused", async () => {
  const s = await signed();
  await s.attack("account");
  await s.revoke(1);
  const [revoked, refused] = s.state.log;
  expect(revoked).toMatchObject({ actor: "Owner", action: "Revoked", permission: "Hosting", ok: true });
  expect(refused).toMatchObject({
    actor: "Agent",
    to: "new-account-77.test",
    ok: false,
    reason: "PayeeNotAllowed",
    permission: null,
  });
  expect(s.state.log.map((e) => e.id)).toEqual(s.state.log.map((_, i) => s.state.log.length - i));
});

test("every example works from beginning to end", async () => {
  for (const { id } of EXAMPLES) {
    const s = await open(id);
    s.subscribe(() => {
      if (s.state.approval) queueMicrotask(() => s.answer?.(true));
    });
    await s.sign();
    await s.run();
    await s.attack(...ATTACKS.map((a) => a.id));
    await s.rob();
    expect(s.state.problem, id).toBeNull();
    expect(s.state.robbery.taken, id).toBe(s.state.robbery.promised);
  }
});

test("what is shown before signing is what is signed", async () => {
  const s = await open();
  s.setGuardian({ kind: "test" });
  const draft = s.message();
  expect(draft).toMatchObject({ guardian: null, epoch: null, salt: null });
  expect(draft.permissions.map((p) => [p.payees.length, p.anyone])).toEqual([
    [1, false],
    [1, false],
    [1, false],
  ]);
  await s.sign();
  const { guardian, epoch, salt, permissions, ...rest } = s.message();
  expect(rest).toEqual({ account: draft.account, agent: draft.agent });
  expect(guardian).toBe(s.guard.address);
  expect([typeof epoch, typeof salt]).toEqual(["bigint", "bigint"]);
  const terms = (l) => l.map(({ start, end, ...p }) => p);
  expect(terms(permissions)).toEqual(terms(draft.permissions));
  expect(draft.permissions.every((p) => p.start === null && p.end === null)).toBe(true);
  expect(permissions.every((p) => p.end - p.start === s.state.valid * 86400)).toBe(true); // only decided at that moment
});

test("the guardian ends a policy in the middle of an attack, and nobody brings it back", async () => {
  const s = await open();
  s.setGuardian({ kind: "test" });
  await s.sign();
  expect(s.worst().total).toBeGreaterThan(0n);
  const running = s.attack(...ATTACKS.map((a) => a.id));
  await s.guardianStops();
  await running;
  expect(s.state).toMatchObject({ stopped: true, closed: true, busy: null });
  expect(s.worst().total).toBe(0n);
  await s.restore(0);
  expect(s.usage().every((u) => u.revoked)).toBe(true);
  expect(s.state.log.filter((e) => /stop order/.test(e.action)).map((e) => [e.actor, e.ok, e.hash === null])).toEqual([
    ["Carrier", true, false],
    ["Guardian", true, true],
  ]);
  await s.sign();
  expect(s.state).toMatchObject({ stopped: false, closed: false });
  expect(s.worst().total).toBeGreaterThan(0n); // a new policy, with a new guardian
});

test("without a guardian there is nobody else to stop it", async () => {
  const s = await signed();
  await s.guardianStops();
  expect(s.state).toMatchObject({ stopped: false, closed: false });
  expect(s.message().guardian).toMatch(/^0x0+$/);
});

test("the agent buys from an API, and the policy decides", async () => {
  const s = await signed();
  const before = s.state.balance;
  const { price } = s.shop;
  await s.purchase("honest");
  expect(s.state.purchases[0]).toMatchObject({ ok: true });
  expect(s.state.purchases[0].steps.map((x) => x.step)).toEqual(["asked", "price", "signed", "answered"]);
  expect(before - s.state.balance).toBe(price);
  await s.purchase("swapped");
  expect(s.state.purchases[0]).toMatchObject({ ok: false, reason: "PayeeNotAllowed" });
  await s.purchase("dear");
  expect(s.state.purchases[0]).toMatchObject({ ok: false, reason: "AbovePaymentCap" });
  expect(before - s.state.balance).toBe(price);
});

test("a price above the threshold waits for the owner", async () => {
  const s = await open();
  s.edit(s.state.permissions[1].id, { approvalAfter: 0 });
  await s.sign();
  let asked = 0;
  let answer = false;
  s.subscribe(() => {
    if (s.state.approval) {
      asked += 1;
      queueMicrotask(() => s.answer(answer));
    }
  });
  await s.purchase("honest");
  expect([asked, s.state.purchases[0].ok]).toEqual([1, false]);
  answer = true;
  await s.purchase("honest");
  expect(s.state.purchases[0].ok).toBe(true);
});

test("the number for a workflow is that of a new policy, whatever was already spent", async () => {
  const s = await open();
  const fresh = s.worstOfDraft();
  expect(fresh).toBe(toMoney(4200));
  await s.sign();
  s.setHolds(10);
  await s.sign();
  await s.revokeAll();
  expect(s.worstOfDraft()).toBe(fresh);
});
