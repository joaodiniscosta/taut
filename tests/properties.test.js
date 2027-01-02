// What has to hold for every policy, tried on policies that nobody wrote by hand.
import { Wallet, ZeroAddress, hexlify } from "ethers";
import { expect, test } from "vitest";
import { digestOf, readGrant } from "../src/chain/grant";
import { PERIODS, exact } from "../src/lib/money";
import { linkOf, readLink } from "../src/lib/stop-link";
import { costOf, diff } from "../src/policy/diff";
import { readPolicy, termsOf, writePolicy } from "../src/policy/file";
import { dice } from "./dice";

const ROUNDS = 400;
const PAYEES = ["a.test", "b.test", "c.test", new Wallet(`0x${"1".repeat(64)}`).address];
const amount = (roll, most = 2000) => exact((1 + roll(most * 100)) / [1, 100, 10000][roll(3)]);
const permission = (roll, i) => {
  const from = roll(PAYEES.length);
  return {
    name: `P${i}`,
    pays: roll(4) ? PAYEES.slice(from, from + 1 + roll(3)) : "anyone",
    limit: amount(roll),
    every: PERIODS[roll(4)].id,
    ...(roll(2) ? { max_per_payment: amount(roll) } : {}),
    ...(roll(2) ? { approval_above: roll(5) ? amount(roll) : 0 } : {}),
  };
};
const policy = (roll) => ({
  taut: 1,
  ...(roll(2) ? { name: `Policy ${roll(9)}` } : {}),
  ...(roll(2) ? { account_holds: amount(roll) } : {}),
  valid_days: 1 + roll(400),
  ...(roll(2) ? { guardian: PAYEES[3] } : {}),
  permissions: Array.from({ length: 1 + roll(4) }, (_, i) => permission(roll, i)),
});
const read = (o) => readPolicy(JSON.stringify(o));

test("a policy that is written is the one that is read", () => {
  for (let i = 0; i < ROUNDS; i++) {
    const file = read(policy(dice(i)));
    expect(readPolicy(writePolicy(file)), `seed ${i}`).toEqual(file);
  }
});
test("no permission can pay more at a time, or without asking, than its limit", () => {
  for (let i = 0; i < ROUNDS; i++)
    for (const p of read(policy(dice(i))).permissions) {
      const t = termsOf(p);
      expect(
        t.limit > 0n && t.perPayment > 0n && t.perPayment <= t.limit && t.approvalAfter <= t.limit,
        `seed ${i}`,
      ).toBe(true);
    }
});

/** One thing of the policy changes: what a person does in a pull request. */
const change = (roll, o) => {
  const to = structuredClone(o);
  const p = to.permissions[roll(to.permissions.length)];
  const other = permission(roll, 9);
  const key = ["pays", "limit", "every", "max_per_payment", "approval_above", "valid_days", "guardian", "gone", "new"][
    roll(9)
  ];
  if (key === "valid_days") to.valid_days = 1 + roll(400);
  else if (key === "guardian") to.guardian = o.guardian ? null : PAYEES[3];
  else if (key === "gone" && to.permissions.length > 1) to.permissions.shift();
  else if (key === "new") to.permissions.push(other);
  else if (key in other) p[key] = other[key];
  else delete p[key];
  return to;
};
test("a change that is not called wider costs no more, over any number of days", () => {
  let tighter = 0;
  for (let i = 0; i < ROUNDS * 5; i++) {
    const roll = dice(i);
    const a = policy(roll);
    const b = change(roll, roll(3) ? a : change(roll, a));
    const [was, now] = [read(a), read(b)];
    const d = diff(was, now);
    if (d.wider) continue;
    if (d.state === "changed") tighter++;
    for (const days of [1, 7, 30, 31, 90, 365, 400]) {
      const say = `seed ${i}, ${days} days: ${JSON.stringify(a.permissions)} -> ${JSON.stringify(b.permissions)} (${a.valid_days} -> ${b.valid_days}) ${JSON.stringify(d.changes)}`;
      expect(costOf(now, days).total, say).toBeLessThanOrEqual(costOf(was, days).total);
      expect(costOf(now, days).open, say).toBeLessThanOrEqual(costOf(was, days).open);
    }
  }
  expect(tighter).toBeGreaterThan(ROUNDS / 4);
});

const grant = (roll) => {
  const bytes = (n) => hexlify(Uint8Array.from({ length: n }, () => roll(256)));
  const big = (bits) => BigInt(bytes(bits / 8)) >> BigInt(roll(bits));
  const address = () => Wallet.createRandom().address;
  return {
    account: address(),
    agent: address(),
    guardian: roll(2) ? address() : ZeroAddress,
    permissions: Array.from({ length: 1 + roll(8) }, () => {
      const anyone = !roll(3);
      return {
        token: address(),
        payees: anyone ? [] : Array.from({ length: 1 + roll(3) }, address),
        anyone,
        limit: big(128),
        perPayment: big(128),
        approvalAfter: big(128),
        period: Number(big(40)),
        start: Number(big(40)),
        end: Number(big(40)),
      };
    }),
    epoch: big(256),
    salt: big(256),
  };
};
test("a signed policy goes through a link whole, and nothing in it can change without changing what was signed", () => {
  const manager = PAYEES[3];
  const chainId = 11155111;
  for (let i = 0; i < 60; i++) {
    const roll = dice(i);
    const g = grant(roll);
    const digest = digestOf(chainId, manager, g);
    const r = readLink(new URL(linkOf({ chainId, manager, grant: g }, "https://taut.test/")).hash);
    expect([r.grant, r.digest]).toEqual([g, digest]);
    expect(readGrant(r.grant)).toEqual(g);
    const other = (v) =>
      typeof v === "boolean"
        ? !v
        : typeof v === "string"
          ? PAYEES[3]
          : Array.isArray(v)
            ? [...v, PAYEES[3]]
            : typeof v === "bigint"
              ? v ^ 1n
              : v + 1;
    for (const k of ["account", "agent", "guardian", "epoch", "salt"])
      expect(digestOf(chainId, manager, { ...g, [k]: other(g[k]) }), k).not.toBe(digest);
    for (const k of Object.keys(g.permissions[0])) {
      const permissions = g.permissions.with(0, { ...g.permissions[0], [k]: other(g.permissions[0][k]) });
      expect(digestOf(chainId, manager, { ...g, permissions }), k).not.toBe(digest);
    }
  }
});
