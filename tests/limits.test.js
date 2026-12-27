import { Interface, TypedDataEncoder, ZeroAddress, ZeroHash, solidityPacked, verifyTypedData } from "ethers";
import { afterAll, beforeAll, describe, expect, test } from "vitest";
import { deploy } from "../src/chain/deployment";
import { FOREVER, TYPES, abis, domain, redeemData } from "../src/chain/grant";
import { maxLossOf } from "../src/chain/loss";
import { nodeChain, pageChain, wallet } from "./chains";

const DAY = 86400;
const eur = (n) => BigInt(Math.round(n * 1e6));
const [owner, agent, thief, landlord, grocer, stranger] = [0, 1, 2, 3, 4, 5].map(wallet);
const gas = {};

describe.each([
  ["in the page", pageChain],
  ["on a full node", nodeChain],
])("the limit manager %s", (name, open) => {
  let chain;
  let deployment;
  let start;
  const sign = (...permissions) =>
    deployment.sign(
      agent.address,
      permissions.map((s) => ({ start, ...s })),
      { salt: 7n },
    );
  const pay = (policy, i, to, amount, by = agent) => deployment.pay(by, policy, i, to.address, eur(amount));
  const holds = (who) => deployment.balanceOf(deployment.token, who.address);
  const refused = (receipt, reason) => {
    expect(receipt.ok).toBe(false);
    expect(receipt.reason.name).toBe(reason);
    return receipt.reason.args;
  };

  beforeAll(async () => {
    chain = await open();
    deployment = await deploy(chain, owner);
    await deployment.mint(eur(100000));
    await chain.fund(deployment.account, 10n ** 18n);
    start = await chain.now();
  });
  afterAll(() => chain.close?.());

  test("a payment inside the limits goes through, and only the money asked for moves", async () => {
    const policy = await sign({
      payees: [landlord.address, grocer.address],
      limit: eur(500),
      perPayment: eur(300),
      period: DAY,
    });
    const before = await deployment.balanceOf(deployment.token);
    const receipt = await pay(policy, 0, landlord, 120.5);
    expect(receipt.ok).toBe(true);
    gas[name] = [receipt.gas];
    expect(await holds(landlord)).toBe(eur(120.5));
    expect(before - (await deployment.balanceOf(deployment.token))).toBe(eur(120.5));
    expect(await deployment.statesOf(policy)).toEqual([{ spent: eur(120.5), window: 1, revoked: false }]);
    const event = receipt.logs
      .map((l) => {
        try {
          return abis.LimitManager.parseLog(l);
        } catch {
          return null;
        }
      })
      .find(Boolean);
    expect(event.name).toBe("Paid");
  });

  test("no permission, no power", async () => {
    const policy = await sign({ payees: [landlord.address], limit: eur(500), perPayment: eur(300), period: DAY });
    expect(refused(await pay(policy, 0, stranger, 1), "PayeeNotAllowed")).toEqual([stranger.address]);
    refused(await pay(policy, 1, landlord, 1), "NoSuchPermission");
    refused(await pay(policy, 0, landlord, 301), "AbovePaymentCap");
    refused(await pay(policy, 0, landlord, 1, thief), "NotTheAgent");
    expect(await holds(stranger)).toBe(0n);
  });

  test("the limit holds within a period and comes back in the next", async () => {
    const policy = await sign({ payees: null, limit: eur(100), perPayment: eur(60), period: DAY });
    expect((await pay(policy, 0, grocer, 60)).ok).toBe(true);
    expect(refused(await pay(policy, 0, grocer, 41), "AbovePeriodLimit")).toEqual([eur(41), eur(40)]);
    expect((await pay(policy, 0, grocer, 40)).ok).toBe(true);
    refused(await pay(policy, 0, grocer, 0.01), "AbovePeriodLimit");
    await chain.wait(DAY);
    const again = await pay(policy, 0, grocer, 60);
    expect(again.ok).toBe(true);
    gas[name].push(again.gas);
  });

  test("a permission without a period is good once, for the whole of its life", async () => {
    const policy = await sign({ payees: null, limit: eur(10), period: 0 });
    expect((await pay(policy, 0, grocer, 10)).ok).toBe(true);
    await chain.wait(400 * DAY);
    refused(await pay(policy, 0, grocer, 1), "AbovePeriodLimit");
  });

  test("it only works between its first and last moment", async () => {
    const now = await chain.now();
    const early = await sign({ payees: null, limit: eur(10), start: now + 1000 });
    refused(await pay(early, 0, grocer, 1), "OutsideDates");
    const late = await sign({ payees: null, limit: eur(10), start: now, end: now + 100 });
    expect((await pay(late, 0, grocer, 1)).ok).toBe(true);
    await chain.wait(100);
    refused(await pay(late, 0, grocer, 1), "OutsideDates");
  });

  test("a revoked permission stops at once; the others keep working; restoring it keeps the count", async () => {
    const now = await chain.now();
    const policy = await sign(
      { payees: null, limit: eur(100), start: now },
      { payees: null, limit: eur(100), start: now },
    );
    await pay(policy, 0, grocer, 70);
    expect((await deployment.revoke(policy, 0)).ok).toBe(true);
    refused(await pay(policy, 0, grocer, 1), "PermissionRevoked");
    expect((await pay(policy, 1, grocer, 1)).ok).toBe(true);
    expect((await deployment.restore(policy, 0)).ok).toBe(true);
    refused(await pay(policy, 0, grocer, 31), "AbovePeriodLimit");
    expect((await pay(policy, 0, grocer, 30)).ok).toBe(true);
  });

  test("nobody but the owner can revoke, restore or approve, or use the account", async () => {
    const policy = await sign({ payees: null, limit: eur(100) });
    const data = abis.LimitManager.encodeFunctionData("revoke", [policy.digest, 1]);
    await chain.send(agent, { to: deployment.manager, data }); // writes to the agent's own record, not to ours
    expect((await deployment.statesOf(policy))[0].revoked).toBe(false);
    for (const who of [agent, thief]) {
      const r = await chain.send(who, {
        to: deployment.account,
        data: abis.Account.encodeFunctionData("execute", [
          deployment.token,
          0,
          abis.TestToken.encodeFunctionData("transfer", [who.address, 1]),
        ]),
      });
      expect(r.ok).toBe(false);
      const x = await chain.send(who, {
        to: deployment.account,
        data: abis.Account.encodeFunctionData("executeFromExecutor", [
          ZeroHash,
          solidityPacked(["address", "uint256", "bytes"], [deployment.token, 0, "0x"]),
        ]),
      });
      expect(x.ok).toBe(false);
    }
  });

  test("the approval threshold counts the whole period, so small payments cannot slip past it", async () => {
    const policy = await sign({ payees: null, limit: eur(1000), approvalAfter: eur(100), period: 0 });
    expect((await pay(policy, 0, grocer, 90)).ok).toBe(true);
    expect(refused(await pay(policy, 0, grocer, 20), "ApprovalRequired")).toEqual([eur(20), eur(10)]);
    expect((await deployment.approve(policy, 0, grocer.address, eur(500))).ok).toBe(true);
    refused(await pay(policy, 0, grocer, 499), "ApprovalRequired");
    refused(await pay(policy, 0, stranger, 500), "ApprovalRequired");
    expect((await pay(policy, 0, grocer, 500)).ok).toBe(true);
    refused(await pay(policy, 0, grocer, 500), "AbovePeriodLimit");
    refused(await pay(policy, 0, grocer, 5), "ApprovalRequired");
  });

  test("an approval runs out, and is good for one payment", async () => {
    const policy = await sign({ payees: null, limit: eur(1000), approvalAfter: 0n, period: 0 });
    await deployment.approve(policy, 0, grocer.address, eur(50), 600);
    expect((await pay(policy, 0, grocer, 50)).ok).toBe(true);
    refused(await pay(policy, 0, grocer, 50), "ApprovalRequired");
    await deployment.approve(policy, 0, grocer.address, eur(50), 600);
    await chain.wait(600);
    refused(await pay(policy, 0, grocer, 50), "ApprovalRequired");
  });

  test("revoking everything ends all policies of the account, and a new one starts clean", async () => {
    const a = await sign({ payees: null, limit: eur(100) });
    const b = await sign({ payees: null, limit: eur(100) });
    await pay(a, 0, grocer, 10);
    expect((await deployment.revokeAll()).ok).toBe(true);
    refused(await pay(a, 0, grocer, 1), "PolicyRevoked");
    refused(await pay(b, 0, grocer, 1), "PolicyRevoked");
    expect((await deployment.statesOf(a))[0].revoked).toBe(true);
    expect(await deployment.maxLossOnChain(a, 0, (await chain.now()) + DAY)).toBe(0n);
    await deployment.restore(a, 0);
    refused(await pay(a, 0, grocer, 1), "PolicyRevoked"); // there is no way back
    const c = await sign({ payees: null, limit: eur(101) }); // the salt is fixed here, so the same terms would be the same policy
    expect((await pay(c, 0, grocer, 101)).ok).toBe(true);
  });

  test("a payment of nothing is refused, and so is a list with nobody on it", async () => {
    const policy = await sign({ payees: null, limit: eur(100) });
    refused(await pay(policy, 0, grocer, 0), "NothingToPay");
    await expect(sign({ payees: [], limit: eur(100) })).rejects.toThrow("at least one payee");
  });

  test("the wallet shows every payee, and the contract agrees on what was signed", async () => {
    const policy = await sign({ payees: [landlord.address, grocer.address], limit: eur(40) });
    expect(policy.grant.permissions[0]).toMatchObject({ payees: [landlord.address, grocer.address], anyone: false });
    // Checked with the wallet library's own reading of EIP-712, from nothing but the message.
    expect(verifyTypedData(domain(chain.chainId, deployment.manager), TYPES, policy.grant, policy.signature)).toBe(
      owner.address,
    );
    for (const [who, ok] of [
      [landlord, true],
      [grocer, true],
      [stranger, false],
    ])
      expect((await pay(policy, 0, who, 1)).ok).toBe(ok);
    const wide = {
      ...policy,
      grant: {
        ...policy.grant,
        permissions: [{ ...policy.grant.permissions[0], payees: [landlord.address, grocer.address, thief.address] }],
      },
    };
    refused(await pay(wide, 0, thief, 1), "NotSigned");
  });

  test("a list and “anyone” at the same time are refused, because they would mislead whoever signs", async () => {
    const policy = await sign({ payees: null, limit: eur(41) });
    policy.grant.permissions[0].payees = [landlord.address];
    policy.signature = await owner.signTypedData(domain(chain.chainId, deployment.manager), TYPES, policy.grant);
    policy.digest = TypedDataEncoder.hash(domain(chain.chainId, deployment.manager), TYPES, policy.grant);
    for (const who of [landlord, thief]) refused(await pay(policy, 0, who, 1), "PayeeNotAllowed");
  });

  test("the agent can sign a payment and let somebody else bring it, once", async () => {
    const policy = await sign({ payees: [landlord.address], limit: eur(200), period: DAY });
    const bring = (who, order, amount = 20, to = landlord) =>
      deployment.pay(who, policy, 0, to.address, eur(amount), order);
    const before = await holds(landlord);
    const order = await deployment.order(agent, policy, 0, landlord.address, eur(20));
    refused(await bring(stranger, order, 21), "NotTheAgent"); // good for this amount only
    refused(await bring(stranger, order, 20, thief), "NotTheAgent"); // and for this payee
    expect((await bring(stranger, order)).ok).toBe(true);
    refused(await bring(stranger, order), "OrderUsed");
    refused(await bring(agent, order), "OrderUsed");
    expect((await holds(landlord)) - before).toBe(eur(20));

    const mine = await deployment.order(agent, policy, 0, landlord.address, eur(20), { redeemer: grocer.address });
    refused(await bring(stranger, mine), "OrderNotForYou");
    expect((await bring(grocer, mine)).ok).toBe(true);

    const late = await deployment.order(agent, policy, 0, landlord.address, eur(20), { seconds: 30 });
    await chain.wait(30);
    refused(await bring(stranger, late), "OrderExpired");
    refused(await bring(stranger, await deployment.order(thief, policy, 0, landlord.address, eur(20))), "NotTheAgent");
    refused(
      await bring(stranger, await deployment.order(agent, policy, 0, landlord.address, eur(500)), 500),
      "AbovePaymentCap",
    ); // the limits are the same
  });

  test("a guardian stops a policy with a signature, for good, and can do nothing else", async () => {
    const guardian = wallet(9);
    const policy = await deployment.sign(agent.address, [{ payees: [landlord.address], limit: eur(33), start }], {
      guardian: guardian.address,
    });
    refused(await deployment.stop(stranger, policy, await deployment.signStop(thief, policy)), "NotTheGuardian");
    refused(await deployment.stop(stranger, policy, "0x"), "NotTheGuardian");
    refused(await deployment.pay(guardian, policy, 0, landlord.address, 1n), "NotTheAgent");
    expect((await pay(policy, 0, landlord, 1)).ok).toBe(true);
    const order = await deployment.signStop(guardian, policy); // it costs nothing
    expect((await deployment.stop(stranger, policy, order)).ok).toBe(true); // anybody can carry it
    refused(await pay(policy, 0, landlord, 1), "PolicyStopped");
    expect((await deployment.statesOf(policy))[0].revoked).toBe(true);
    expect(await deployment.maxLossOnChain(policy, 0, (await chain.now()) + DAY)).toBe(0n);
    await deployment.restore(policy, 0);
    refused(await pay(policy, 0, landlord, 1), "PolicyStopped"); // not even the owner brings it back
    const next = await deployment.sign(agent.address, [{ payees: [landlord.address], limit: eur(33), start }], {
      guardian: guardian.address,
    });
    refused(await deployment.stop(stranger, next, order), "NotTheGuardian"); // an old order is only for its policy
    expect((await deployment.stop(guardian, next, "0x")).ok).toBe(true); // the guardian can also come in person
  });

  test("the owner can stop a policy without gas too, and nobody can when there is no guardian", async () => {
    const policy = await sign({ payees: null, limit: eur(34) });
    refused(await deployment.stop(stranger, policy, "0x"), "NotTheGuardian");
    refused(await deployment.stop(stranger, policy, await deployment.signStop(agent, policy)), "NotTheGuardian");
    expect((await deployment.stop(stranger, policy, await deployment.signStop(owner, policy))).ok).toBe(true);
    refused(await pay(policy, 0, grocer, 1), "PolicyStopped");
  });

  test("changing one thing in the signed permissions breaks the signature", async () => {
    const policy = await sign({ payees: [landlord.address], limit: eur(10) });
    const forge = (change) => {
      const c = { ...policy, grant: { ...policy.grant, permissions: [{ ...policy.grant.permissions[0], ...change }] } };
      return c;
    };
    for (const change of [
      { limit: eur(99999), perPayment: eur(99999), approvalAfter: eur(99999) },
      { payees: [], anyone: true },
      { payees: [thief.address] },
      { end: FOREVER - 1 },
    ]) {
      const forged = forge(change);
      refused(
        await deployment.pay(agent, forged, 0, change.payees ? thief.address : landlord.address, eur(5)),
        "NotSigned",
      );
    }
    const other = await deployment.sign(thief.address, [{ payees: null, limit: eur(10), start }]);
    refused(
      await deployment.pay(thief, { ...other, signature: policy.signature }, 0, thief.address, eur(5)),
      "NotSigned",
    );
    const bySelf = await deployAs(agent);
    refused(await deployment.pay(agent, bySelf, 0, agent.address, eur(5)), "NotSigned");
  });
  const deployAs = async (signer) => {
    const h = Object.assign(Object.create(Object.getPrototypeOf(deployment)), deployment, { owner: signer });
    return h.sign(agent.address, [{ payees: null, limit: eur(5), start }]);
  };

  test("the account confirms its owner's signature to the limit manager, and to nobody else", async () => {
    const policy = await sign({ payees: null, limit: eur(5) });
    const ask = (from) =>
      chain.call({
        from,
        to: deployment.account,
        data: abis.Account.encodeFunctionData("isValidSignature", [policy.digest, policy.signature]),
      });
    expect((await ask(deployment.manager)).slice(0, 10)).toBe("0x1626ba7e");
    expect((await ask(stranger.address)).slice(0, 10)).toBe("0xffffffff");
  });

  test("only a plain payment in the permission's own money gets through", async () => {
    const policy = await sign({ payees: null, limit: eur(100) });
    const send = (execution, mode = ZeroHash) => {
      const real = abis.LimitManager.decodeFunctionData(
        "redeemDelegations",
        redeemData({
          grant: policy.grant,
          signature: policy.signature,
          index: 0,
          token: deployment.token,
          payee: grocer.address,
          amount: 1n,
        }),
      );
      return chain.send(agent, {
        to: deployment.manager,
        data: abis.LimitManager.encodeFunctionData("redeemDelegations", [[...real[0]], [mode], [execution]]),
      });
    };
    const money = new Interface([
      "function approve(address,uint256)",
      "function transferFrom(address,address,uint256)",
      "function transfer(address,uint256)",
    ]);
    const call = (to, value, data) => solidityPacked(["address", "uint256", "bytes"], [to, value, data]);
    const transfer = money.encodeFunctionData("transfer", [thief.address, 5]);
    for (const [execution, mode] of [
      [call(deployment.token, 0, money.encodeFunctionData("approve", [thief.address, 5]))],
      [call(deployment.token, 0, money.encodeFunctionData("transferFrom", [deployment.account, thief.address, 5]))],
      [call(deployment.token, 1, transfer)],
      [call(deployment.token, 0, `${transfer}00`)],
      [call(deployment.manager, 0, transfer)],
      [call(deployment.account, 0, transfer)],
      [call(thief.address, 5, "0x")],
      ["0x"],
      [call(deployment.token, 0, transfer), `0x01${"00".repeat(31)}`],
    ])
      expect((await send(execution, mode)).ok).toBe(false);
    expect(await holds(thief)).toBe(0n);
    const plain = await send(call(deployment.token, 0, transfer));
    expect(
      plain.ok,
      JSON.stringify(plain.reason, (_, v) => String(v)),
    ).toBe(true);
  });

  test("ether works the same way", async () => {
    const policy = await sign({ token: ZeroAddress, payees: [landlord.address], limit: 5n * 10n ** 17n });
    const before = await chain.balance(landlord.address);
    expect((await deployment.pay(agent, policy, 0, landlord.address, 3n * 10n ** 17n)).ok).toBe(true);
    refused(await deployment.pay(agent, policy, 0, landlord.address, 3n * 10n ** 17n), "AbovePeriodLimit");
    refused(await deployment.pay(agent, policy, 0, thief.address, 1n), "PayeeNotAllowed");
    expect((await chain.balance(landlord.address)) - before).toBe(3n * 10n ** 17n);
  });

  test("the contract and the app agree on the most that can leave", async () => {
    const now = await chain.now();
    const permissions = [
      { payees: null, limit: eur(100), perPayment: eur(30), period: DAY, start: now - 1000 },
      {
        payees: null,
        limit: eur(100),
        approvalAfter: eur(40),
        period: 7 * DAY,
        start: now + 5 * DAY,
        end: now + 40 * DAY,
      },
      { payees: [grocer.address], limit: eur(70), period: 0, start: now },
      { payees: null, limit: eur(70), approvalAfter: 0n, period: DAY, start: now },
    ];
    const policy = await sign(...permissions);
    await pay(policy, 0, grocer, 25);
    await deployment.revoke(policy, 2);
    const states = await deployment.statesOf(policy);
    const at = await chain.now();
    for (const until of [at, at + 1, at + DAY, at + 30 * DAY, at + 30 * DAY + 1, at + 400 * DAY])
      for (let i = 0; i < 4; i++) {
        // A node answers with its own clock, one second ahead at most.
        const here = maxLossOf(policy.grant.permissions[i], { ...states[i], now: at, until });
        expect(await deployment.maxLossOnChain(policy, i, until), `permission ${i}, ${until - at}s`).toBe(here);
      }
  });
});

test("an ordinary address can take the account on with EIP-7702 and own itself", async () => {
  const chain = await nodeChain();
  try {
    const deployment = await deploy(chain, owner);
    const me = wallet(40);
    await chain.fund(me.address, 10n ** 18n);
    const authorization = await me.authorize({ address: deployment.account, chainId: 7710, nonce: 1 });
    const taken = await chain.send(me, {
      type: 4,
      to: me.address,
      gasLimit: 200000,
      authorizationList: [authorization],
    });
    expect(taken.ok).toBe(true);
    expect(await deployment.read("Account", me.address, "owner")).toBe(me.address);
    const mine = await deploy(chain, me, { manager: deployment.manager, token: deployment.token, account: me.address });
    await mine.mint(eur(50));
    const policy = await mine.sign(agent.address, [{ payees: null, limit: eur(20), start: await chain.now() }]);
    expect((await mine.pay(agent, policy, 0, grocer.address, eur(20))).ok).toBe(true);
    expect((await mine.pay(agent, policy, 0, grocer.address, eur(1))).reason.name).toBe("AbovePeriodLimit");
    expect((await mine.revoke(policy, 0)).ok).toBe(true);
    expect((await mine.pay(agent, policy, 0, grocer.address, 0n)).reason.name).toBe("PermissionRevoked");
  } finally {
    chain.close();
  }
});

test("both chains charge the same gas", () => {
  expect(gas["in the page"]).toEqual(gas["on a full node"]);
});
