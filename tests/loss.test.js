// The promise of the whole app: nobody ever takes more than the number shown,
// and somebody can take exactly that. Tried here on the real contracts.
import { beforeAll, expect, test } from "vitest";
import { deploy } from "../src/chain/deployment";
import { exposure, robbery, maxLossOf, worstCase } from "../src/chain/loss";
import { pageChain, wallet } from "./chains";

const HOUR = 3600;
const DAY = 24 * HOUR;
const eur = (n) => BigInt(Math.round(n * 1e6));
const [owner, agent, supplier, other, thief] = [0, 1, 2, 3, 4].map(wallet);
let chain;
let deployment;

// The same "random" every time, so a failure can be found again.
const dice = (seed) => {
  let s = seed;
  return (n) => {
    s = (s + 0x6d2b79f5) | 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) % n;
  };
};

beforeAll(async () => {
  chain = await pageChain();
  deployment = await deploy(chain, owner);
});

const somePermissions = (roll, now) =>
  Array.from({ length: 1 + roll(4) }, () => ({
    payees: [null, null, [supplier.address], [supplier.address, other.address]][roll(4)],
    limit: eur(5 + roll(200)),
    perPayment: eur(1 + roll(120)),
    approvalAfter: roll(3) ? eur(roll(250)) : undefined,
    period: [0, 7 * HOUR, DAY, 7 * DAY][roll(4)],
    start: now - roll(3) * 40 * HOUR + roll(2) * DAY,
    end: roll(2) ? now + (1 + roll(40)) * DAY : undefined,
  }));

const measure = async (work) => {
  const before = await deployment.balanceOf(deployment.token);
  await work();
  return before - (await deployment.balanceOf(deployment.token));
};

const situation = async (policy, until) => ({
  permissions: policy.grant.permissions,
  states: await deployment.statesOf(policy),
  balances: { [deployment.token]: await deployment.balanceOf(deployment.token) },
  now: await chain.now(),
  until,
});

const rob = async (policy, plan) => {
  for (const step of plan) {
    const wait = step.at - (await chain.now());
    if (wait > 0) await chain.wait(wait);
    const r = await deployment.pay(
      agent,
      policy,
      step.index,
      policy.payees[step.index]?.[0] ?? thief.address,
      step.amount,
    );
    expect(
      r.ok,
      JSON.stringify(r.reason, (_, v) => (typeof v === "bigint" ? String(v) : v)),
    ).toBe(true);
  }
};

test("a random thief with the agent's key never passes the number", async () => {
  let tried = 0;
  let through = 0;
  for (let round = 0; round < 26; round++) {
    const roll = dice(round * 977 + 5);
    await chain.trial(async () => {
      await deployment.mint(eur(roll(4) ? 5000 : 60 + roll(100)));
      const policy = await deployment.sign(agent.address, somePermissions(roll, await chain.now()));
      for (let i = 0; i < roll(5); i++)
        await deployment.pay(agent, policy, roll(policy.payees.length), supplier.address, eur(roll(60)));
      const until = (await chain.now()) + (1 + roll(30)) * DAY;
      const { total } = worstCase(await situation(policy, until));
      const taken = await measure(async () => {
        for (let i = 0; i < 60; i++) {
          if (!roll(3)) await chain.wait(roll(2) ? roll(HOUR) : roll(2 * DAY));
          if ((await chain.now()) + 1 >= until) break;
          const index = roll(policy.payees.length);
          const cap = policy.grant.permissions[index].limit;
          const r = await deployment.pay(
            agent,
            policy,
            index,
            policy.payees[index]?.[0] ?? thief.address,
            [cap, cap / 2n, eur(roll(130)), 1n][roll(4)],
          );
          tried += 1;
          through += Number(r.ok);
        }
      });
      expect(taken <= total, `round ${round}: took ${taken}, promised ${total}`).toBe(true);
    });
  }
  expect(through).toBeGreaterThan(200); // the thief did get to steal
  expect(tried - through).toBeGreaterThan(200); // and was stopped as well
});

test("the best thief takes exactly the number, to the last cent", async () => {
  let robbed = 0;
  for (let round = 0; round < 26; round++) {
    const roll = dice(round * 613 + 11);
    await chain.trial(async () => {
      await deployment.mint(eur(roll(4) ? 50000 : 60 + roll(100)));
      const policy = await deployment.sign(agent.address, somePermissions(roll, await chain.now()));
      for (let i = 0; i < roll(5); i++)
        await deployment.pay(agent, policy, roll(policy.payees.length), supplier.address, eur(roll(60)));
      if (!roll(3)) await deployment.revoke(policy, roll(policy.payees.length));
      const here = await situation(policy, (await chain.now()) + (1 + roll(30)) * DAY);
      // Every payment takes a second on this chain, so leave the thief the time to make them.
      const { total } = worstCase(here);
      const { steps: plan, payments, complete } = robbery(here, 100000);
      expect([complete, payments]).toEqual([true, plan.length]);
      expect(plan.reduce((n, s) => n + s.amount, 0n)).toBe(total);
      if (tooTight(plan, here)) return;
      expect(await measure(() => rob(policy, plan))).toBe(total);
      robbed += 1;
    });
  }
  expect(robbed).toBeGreaterThan(20);
});
const tooTight = (plan, { permissions, until }) => {
  // A window so short at its edge that its payments do not fit in it, one per second.
  let clock = 0;
  return plan.some((s) => {
    clock = Math.max(clock + 1, s.at + 1);
    const t = permissions[s.index];
    const ends = t.period ? s.at - ((s.at - t.start) % t.period) + t.period : t.end;
    return clock >= Math.min(ends, t.end, until);
  });
};

test("money for listed payees is told apart from money for anyone", async () => {
  const now = 1000;
  const t = (anyone, limit) => ({
    token: "0x01",
    anyone,
    limit,
    perPayment: limit,
    approvalAfter: limit,
    period: 0,
    start: 0,
    end: 2 ** 40 - 1,
  });
  const permissions = [t(true, 30n), t(false, 50n)];
  const all = worstCase({ permissions, now, until: 2000 });
  expect([all.total, all.open, all.listed]).toEqual([80n, 30n, 50n]);
  const poor = worstCase({ permissions, balances: { "0x01": 20n }, now, until: 2000 });
  expect([poor.total, poor.open, poor.listed]).toEqual([20n, 20n, 0n]);
});

test("a day can hold two periods, and the number knows it", () => {
  const t = {
    token: "0x01",
    anyone: true,
    limit: 100n,
    perPayment: 100n,
    approvalAfter: 100n,
    period: DAY,
    start: 0,
    end: 2 ** 40 - 1,
  };
  expect(maxLossOf(t, { now: 0, until: DAY })).toBe(100n);
  expect(maxLossOf(t, { now: HOUR, until: HOUR + DAY })).toBe(200n);
  expect(maxLossOf(t, { now: HOUR, until: HOUR + DAY, spent: 100n, window: 1 })).toBe(100n);
});

test("a trial leaves no trace", async () => {
  const before = [await deployment.balanceOf(deployment.token), await chain.now(), await chain.height()];
  await chain.trial(async () => {
    await deployment.mint(5n);
    await chain.wait(DAY);
  });
  expect([await deployment.balanceOf(deployment.token), await chain.now(), await chain.height()]).toEqual(before);
});

test("the exposure grows day by day up to the worst case, and never goes down", async () => {
  const policy = await deployment.sign(agent.address, somePermissions(dice(3), await chain.now()));
  const here = await situation(policy, (await chain.now()) + 30 * DAY);
  const curve = exposure(here);
  expect(curve).toHaveLength(30);
  expect(curve.every((d, i) => i === 0 || d.total >= curve[i - 1].total)).toBe(true);
  expect(curve.at(-1).total).toBe(worstCase(here).total);
});

test("many small payments are counted in full, and only the first are listed", async () => {
  const now = await chain.now();
  await chain.trial(async () => {
    await deployment.mint(eur(100000));
    const policy = await deployment.sign(agent.address, [
      { payees: null, limit: eur(750), perPayment: eur(0.05), period: 7 * DAY, start: now },
    ]);
    const here = await situation(policy, now + 30 * DAY);
    const { steps, payments, complete } = robbery(here, 40);
    expect(payments).toBe(5 * 15000);
    expect(steps).toHaveLength(40);
    expect(complete).toBe(false);
    expect(worstCase(here).total).toBe(eur(3750));
    expect(await measure(() => rob(policy, steps))).toBe(eur(2));
  });
});

test("the number says what happens if more money comes in", () => {
  const t = {
    token: "0x01",
    anyone: true,
    limit: 100n,
    perPayment: 100n,
    approvalAfter: 100n,
    period: DAY,
    start: 0,
    end: 2 ** 40 - 1,
  };
  const w = worstCase({ permissions: [t], balances: { "0x01": 150n }, now: 0, until: 3 * DAY });
  expect([w.total, w.topped]).toEqual([150n, 300n]);
});
