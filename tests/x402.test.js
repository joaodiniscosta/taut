import { Wallet } from "ethers";
import { beforeAll, describe, expect, test } from "vitest";
import { deploy } from "../src/chain/deployment";
import { HEADERS, buy, chooseOption, decode, encode, seller } from "../src/x402/x402";
import { digestOf } from "../src/chain/grant";
import { nodeChain, pageChain, wallet } from "./chains";

const eur = (n) => BigInt(Math.round(n * 1e6));
const [owner, agent, shop, other, thief] = [0, 1, 2, 3, 4].map(wallet);
const carrier = wallet(7);

describe.each([
  ["in the page", pageChain],
  ["on a full node", nodeChain],
])("paying for a request %s", (_, open) => {
  let chain;
  let d;
  let policy;
  const url = "https://meteo-feed.test/forecast";
  beforeAll(async () => {
    chain = await open();
    d = await deploy(chain, owner);
    await d.mint(eur(100));
    policy = await d.sign(agent.address, [
      { payees: [shop.address], limit: eur(10), perPayment: eur(4), period: 86400, start: await chain.now() },
    ]);
    return () => chain.close?.();
  });
  const sign =
    (key = agent) =>
    async (o) => ({
      delegationManager: d.manager,
      delegator: d.account,
      permissionContext: d.context(
        policy,
        0,
        await d.order(key, policy, 0, o.payTo, BigInt(o.amount), {
          redeemer: o.extra.facilitators[0],
          seconds: o.maxTimeoutSeconds,
        }),
      ),
    });
  const at = (options) => {
    const answer = seller({
      chain,
      manager: d.manager,
      carrier,
      token: d.token,
      payTo: shop.address,
      amount: eur(0.5),
      content: { sky: "clear" },
      ...options,
      ...(options?.chain ? { chain: { ...chain, ...options.chain } } : {}),
    });
    return (u, init) => answer(new Request(u, init));
  };
  const go = (options, more) =>
    buy({ fetch: at(options), url, chainId: chain.chainId, token: d.token, sign: sign(), ...more });
  const has = (who) => d.balanceOf(d.token, who.address);

  test("402, a signed order, 200, and the seller has the money", async () => {
    const before = await has(shop);
    const steps = [];
    const { response, receipt } = await go({}, { tell: (s) => steps.push(s.step) });
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ sky: "clear" });
    expect(receipt).toMatchObject({ success: true, network: `eip155:${chain.chainId}`, payer: d.account });
    expect((await has(shop)) - before).toBe(eur(0.5));
    expect(steps).toEqual(["asked", "price", "signed", "answered"]);
  });
  test("the agent needs no ether: the seller's facilitator brings the order", async () => {
    expect(await chain.balance(agent.address)).toBe(0n);
  });
  test("a payee that is not on the list gets nothing, whoever asks", async () => {
    const { response, receipt } = await go({ payTo: thief.address });
    expect(response.status).toBe(402);
    expect(receipt).toMatchObject({ success: false, errorReason: "PayeeNotAllowed" });
    expect(await has(thief)).toBe(0n);
  });
  test("a price above the cap is refused by the contract", async () => {
    expect((await go({ amount: eur(5) })).receipt.errorReason).toBe("AbovePaymentCap");
  });
  test("a price above what the agent was told is not even signed", async () => {
    await expect(go({ amount: eur(2) }, { most: eur(1) })).rejects.toMatchObject({ code: "too-dear" });
  });
  test("the same payment does not open the door twice", async () => {
    const fetch = at({});
    let kept;
    const spy = (u, init) => {
      if (init?.headers?.[HEADERS.payment]) kept = init.headers[HEADERS.payment];
      return fetch(u, init);
    };
    expect((await buy({ fetch: spy, url, chainId: chain.chainId, token: d.token, sign: sign() })).response.status).toBe(
      200,
    );
    const again = await fetch(url, { headers: { [HEADERS.payment]: kept } });
    expect(again.status).toBe(402);
    expect(decode(again.headers.get(HEADERS.settled)).errorReason).toBe("OrderUsed");
  });
  test("a client cannot settle at a price of its own", async () => {
    const order = await d.order(agent, policy, 0, shop.address, 1n, { redeemer: carrier.address });
    const header = encode({
      x402Version: 2,
      accepted: { amount: "1" },
      payload: { delegationManager: d.manager, delegator: d.account, permissionContext: d.context(policy, 0, order) },
    });
    expect((await at({})(url, { headers: { [HEADERS.payment]: header } })).status).toBe(402);
  });
  test("S-1. only the manager that the seller knows is ever called", async () => {
    // An address without code says yes to anything, and any other contract could burn the fee that the seller pays.
    let called = 0;
    const count = {
      call: (x) => {
        called += 1;
        return chain.call(x);
      },
      send: (...x) => {
        called += 1;
        return chain.send(...x);
      },
    };
    const header = encode({
      x402Version: 2,
      payload: { delegationManager: Wallet.createRandom().address, delegator: d.account, permissionContext: "0x00" },
    });
    const r = await at({ chain: count })(url, { headers: { [HEADERS.payment]: header } });
    expect(r.status).toBe(402);
    expect(decode(r.headers.get(HEADERS.settled)).errorReason).toBe("UnknownManager");
    expect(called).toBe(0);
  });
  test("S-1. an account that says yes to everything and pays nothing does not fool the seller, and cannot burn much", async () => {
    // It answers every signature with yes and every payment with done. The manager is the real one.
    const yes = `0x${"60398060095f395ff3"}${"5f3560e01c631626ba7e14602a57"}${"60205f52600160205260206040526020606052600160805260a05ff3"}${"5b631626ba7e60e01b5f5260205ff3"}`;
    const account = (await chain.send(owner, { data: yes })).created;
    const grant = { ...policy.grant, account };
    const digest = digestOf(chain.chainId, d.manager, grant);
    const false_ = { ...policy, grant, digest };
    let gas;
    const watch = {
      send: (who, tx) => {
        gas = tx.gas;
        return chain.send(who, tx);
      },
    };
    const { response, receipt } = await go(
      { chain: watch },
      {
        sign: async (o) => ({
          delegationManager: d.manager,
          delegator: account,
          permissionContext: d.context(
            false_,
            0,
            await d.order(agent, false_, 0, o.payTo, BigInt(o.amount), { redeemer: carrier.address }),
          ),
        }),
      },
    );
    expect([response.status, receipt.errorReason]).toEqual([402, "NothingArrived"]);
    expect(gas).toBeLessThan(1_000_000n);
  });
  test("S-3. an order that anybody could bring first is not taken", async () => {
    const open = async (o) => ({
      delegationManager: d.manager,
      delegator: d.account,
      permissionContext: d.context(policy, 0, await d.order(agent, policy, 0, o.payTo, BigInt(o.amount))),
    });
    expect((await go({}, { sign: open })).receipt.errorReason).toBe("OrderNotForYou");
  });
  test("only the agent's key buys", async () => {
    expect((await go({}, { sign: sign(other) })).receipt.errorReason).toBe("NotTheAgent");
  });
  test("rubbish is a 400, not a payment", async () => {
    for (const h of ["x", encode({}), encode({ payload: { delegationManager: "0x1" } })])
      expect((await at({})(url, { headers: { [HEADERS.payment]: h } })).status).toBe(400);
  });
  test("what is free stays free", async () => {
    const { response, receipt } = await go({}, { fetch: async () => new Response("hello") });
    expect([await response.text(), receipt]).toEqual(["hello", null]);
  });
});

test("the option is checked before anything is signed", () => {
  const token = shop.address;
  const o = {
    scheme: "exact",
    network: "eip155:84532",
    amount: "10000",
    asset: token,
    payTo: other.address,
    extra: { assetTransferMethod: "erc7710" },
  };
  const pick = (accepts) => chooseOption({ x402Version: 2, accepts }, { chainId: 84532, token });
  expect(pick([{ ...o, amount: "20000" }, o])).toEqual(o); // the cheaper one
  const named = { ...o, amount: "20000", extra: { ...o.extra, facilitators: [agent.address] } };
  expect(pick([o, named])).toEqual(named); // S-3: rather one that says who will bring it
  for (const bad of [
    { network: "eip155:8453" },
    { asset: other.address },
    { scheme: "upto" },
    { extra: { assetTransferMethod: "eip3009" } },
    { amount: "-1" },
    { amount: "0" },
    { amount: "1.5" },
    { payTo: "bob" },
  ])
    expect(() => pick([{ ...o, ...bad }])).toThrow("takes no payment");
  expect(() => chooseOption({ x402Version: 1, accepts: [o] }, { chainId: 84532, token })).toThrow("version 2");
});
