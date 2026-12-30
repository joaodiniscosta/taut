// @vitest-environment node
// Second independent review, December 2026. Each `J-…` failed on commit d1c29a9 and
// passes with its correction. The findings are in audit/REPORT-2.md.
import { spawn } from "node:child_process";
import { Client, InMemoryTransport } from "@modelcontextprotocol/client";
import { AbiCoder, JsonRpcProvider, Wallet, concat, getAddress } from "ethers";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import solc from "solc";
import { afterAll, beforeAll, describe, expect, test } from "vitest";
import { sandbox, server } from "../cli/mcp";
import { Monitor, readWatchFile } from "../cli/watch";
import { check as draft, rules } from "../src/agents/policy";
import { Approval } from "../src/App";
import { abis, signGrant } from "../src/chain/grant";
import { rpcChain } from "../src/chain/rpc";
import { ownerWith } from "../src/chain/stop";
import { walletChain } from "../src/chain/wallet";
import { euro, toMoney } from "../src/lib/money";
import { signerOf } from "../src/lib/stop-link";
import { typedMoney } from "../src/lib/typed";
import { diff } from "../src/policy/diff";
import { readPolicy } from "../src/policy/file";
import { Session } from "../src/session";

const DAY = 86400;
const port = 51000 + (process.pid % 9000);
const url = `http://127.0.0.1:${port}`;
let anvil;
let provider;
let accounts;
const rpc = (method, ...params) => provider.send(method, params);
beforeAll(async () => {
  anvil = spawn(process.execPath, ["node_modules/@foundry-rs/anvil/bin.mjs", "--port", String(port), "--silent"], {
    stdio: "ignore",
    detached: true,
  });
  provider = new JsonRpcProvider(url, 31337, { staticNetwork: true, batchMaxCount: 1, cacheTimeout: -1 });
  for (let i = 0; !accounts; i++) {
    try {
      accounts = await rpc("eth_accounts");
    } catch (e) {
      if (i > 100) throw e;
      await new Promise((r) => {
        setTimeout(r, 100);
      });
    }
  }
}, 60000);
afterAll(() => {
  provider.destroy();
  process.kill(-anvil.pid);
});
/** A browser wallet. `lie` can answer instead of the node. */
const walletOf = ({ account = 0, lie = () => undefined } = {}) => ({
  async request({ method, params }) {
    const said = await lie(method, params ?? []);
    if (said instanceof Error) throw said;
    if (said !== undefined) return said;
    return /^eth_(requestA|a)ccounts$/.test(method) ? [accounts[account]] : provider.send(method, params ?? []);
  },
});
const moved = async (wallet = walletOf(), before = () => {}) => {
  const s = new Session();
  await s.open();
  await s.move("wallet", wallet, { poll: 40 });
  before(s);
  await s.sign();
  expect(s.state.problem).toBeNull();
  return s;
};
const pays = async (s, i, n) => {
  const r = await s.deployment.pay(new Wallet(s.agent.privateKey), s.policy, i, s.policy.payees[i][0], toMoney(n));
  await rpc("anvil_mine", "0x2");
  return r;
};

describe("J-01. A transaction that was replaced by another one did not happen", () => {
  /** The owner presses “cancel” in the wallet: the same place in the queue, more fee, and nothing in it. */
  const cancelling = (wanted) => {
    const state = { on: false };
    state.wallet = walletOf({
      lie: async (method, params) => {
        if (!state.on || method !== "eth_sendTransaction" || !wanted(params[0])) return undefined;
        await rpc("evm_setAutomine", false);
        const nonce = await rpc("eth_getTransactionCount", accounts[0], "latest");
        const fees = (n) => ({
          maxFeePerGas: `0x${(n * 1e10).toString(16)}`,
          maxPriorityFeePerGas: `0x${(n * 1e9).toString(16)}`,
        });
        const { gasPrice: _, ...tx } = params[0];
        const hash = await rpc("eth_sendTransaction", { ...tx, nonce, ...fees(2) });
        setTimeout(async () => {
          await rpc("eth_sendTransaction", { from: accounts[0], to: accounts[0], value: "0x0", nonce, ...fees(4) });
          await rpc("evm_setAutomine", true);
          await rpc("anvil_mine", "0x2");
        }, 400);
        return hash;
      },
    });
    return state;
  };
  const says = (name) => (tx) =>
    String(tx.data ?? tx.input).includes(abis.LimitManager.getFunction(name).selector.slice(2));
  test("“Revoke all” is not shown as done", async () => {
    const w = cancelling(says("revokeAll"));
    const s = await moved(w.wallet);
    w.on = true;
    await s.revokeAll();
    w.on = false;
    expect((await pays(s, 1, 1)).ok).toBe(true); // the agent still pays…
    expect(s.state.closed).toBe(false); // …so nobody may be told that it cannot
    expect(s.state.problem).toMatch(/not revoked/);
    await s.revokeAll();
    expect(s.state).toMatchObject({ closed: true, problem: null });
  });
  test("a payment that only got a better fee did", async () => {
    const chain = await walletChain(
      walletOf({
        lie: async (method, params) => {
          if (method !== "eth_sendTransaction") return undefined;
          await rpc("evm_setAutomine", false);
          const nonce = await rpc("eth_getTransactionCount", accounts[0], "latest");
          const { gasPrice: _, ...tx } = params[0];
          const hash = await rpc("eth_sendTransaction", {
            ...tx,
            nonce,
            maxFeePerGas: "0x4a817c800",
            maxPriorityFeePerGas: "0x77359400",
          });
          setTimeout(async () => {
            await rpc("eth_sendTransaction", {
              ...tx,
              nonce,
              maxFeePerGas: "0x9502f9000",
              maxPriorityFeePerGas: "0xee6b2800",
            });
            await rpc("evm_setAutomine", true);
            await rpc("anvil_mine", "0x2");
          }, 400);
          return hash;
        },
      }),
      { poll: 40 },
    );
    const to = Wallet.createRandom().address;
    expect((await chain.send(chain.owner, { to, value: 5n })).ok).toBe(true);
    expect(await provider.getBalance(to)).toBe(5n);
  });
});

test("J-02. A false link with an account of its own does not fool the owner", async () => {
  const s = await moved();
  const real = s.stopRequest();
  // It says that you own it, that the manager is right and that every signature is good.
  const source = `pragma solidity ^0.8.28; contract Fake { address immutable O; address immutable M; constructor(address o, address m) { O = o; M = m; }
    function owner() external view returns (address) { return O; } function MANAGER() external view returns (address) { return M; }
    function isValidSignature(bytes32, bytes calldata) external pure returns (bytes4) { return this.isValidSignature.selector; }
    function execute(address, uint256, bytes calldata) external payable returns (bytes memory) {} }`;
  const out = JSON.parse(
    solc.compile(
      JSON.stringify({
        language: "Solidity",
        sources: { f: { content: source } },
        settings: { evmVersion: "cancun", outputSelection: { "*": { "*": ["evm.bytecode.object"] } } },
      }),
    ),
  );
  const chain = await walletChain(walletOf({ account: 4 }), { poll: 40 });
  const { created } = await chain.send(chain.owner, {
    data: concat([
      `0x${out.contracts.f.Fake.evm.bytecode.object}`,
      AbiCoder.defaultAbiCoder().encode(["address", "address"], [accounts[0], real.manager]),
    ]),
  });
  const thief = Wallet.createRandom();
  const grant = { ...real.grant, account: created };
  const signed = await signGrant(thief, 31337, real.manager, grant);
  await expect(ownerWith({ ...real, grant, signed }, walletOf(), { poll: 40 })).rejects.toThrow("never signed");
  expect((await ownerWith(real, walletOf(), { poll: 40 })).address).toBe(getAddress(accounts[0]));
  // A guardian cannot know that by itself, so the page says who signed.
  expect(signerOf(real)).toBe(getAddress(accounts[0]));
  expect(signerOf({ ...real, grant, signed })).toBe(thief.address);
  expect(signerOf({ ...real, signed: undefined })).toBeNull();
});

/** A monitor with the guardian's key. `change` makes its own node lie, and `others` are the witnesses. */
const watching = async ({ change = () => ({}), others = [], ...options } = {}) => {
  const guardian = Wallet.createRandom();
  await rpc("anvil_setBalance", guardian.address, "0xde0b6b3a7640000");
  const s = await moved(walletOf(), (x) => x.setGuardian({ kind: "address", address: guardian.address }));
  const file = readWatchFile(s.watchFile());
  const m = new Monitor({
    file,
    key: guardian.privateKey,
    patience: 10,
    connect: async () => {
      const c = await rpcChain(url, 31337);
      return { ...c, url: "mine", ...change(c) };
    },
    witnesses: others,
    ...options,
  });
  return { s, m, file };
};

describe("J-03. A node that stands still is not a quiet network", () => {
  const minutes = (n) => async (c) => (await c.now()) + n * 60;
  test("the monitor does not take it for an answer", async () => {
    let at = 0;
    const { m } = await watching({ clock: () => at, staleAfter: 300 });
    const c = await rpcChain(url, 31337);
    at = await minutes(1)(c);
    await m.look();
    at = await minutes(6)(c);
    await expect(m.look()).rejects.toThrow(/behind/);
    c.close();
  });
  test("and says that it sees nothing", async () => {
    let at = 0;
    const told = [];
    const end = new AbortController();
    const { m } = await watching({
      staleAfter: 300,
      clock: () => (at += 200),
      tell: (f) => {
        told.push(f.rule);
        if (f.rule === "blind") end.abort();
      },
    });
    at = await minutes(6)(await rpcChain(url, 31337));
    const stop = setTimeout(() => end.abort(), 4000);
    await m.run({ every: 0.02, signal: end.signal });
    clearTimeout(stop);
    expect(told).toContain("blind");
  });
  test("a second node that stands still does not count as one that agrees", async () => {
    const { file } = await watching();
    let at = await rpcChain(url, 31337).then((c) => c.now());
    const start = at;
    const told = [];
    const m = new Monitor({
      file,
      staleAfter: 300,
      clock: () => at,
      connect: async () => ({ ...(await rpcChain(url, 31337)), now: async () => at }),
      witnesses: [
        { url: "https://second.test", open: async () => ({ ...(await rpcChain(url, 31337)), now: async () => start }) },
      ],
      tell: (f) => told.push(f.rule),
    });
    const end = new AbortController();
    const tick = setInterval(() => (at += 100), 50);
    setTimeout(() => end.abort(), 2500);
    await m.run({ every: 0.02, signal: end.signal });
    clearInterval(tick);
    expect(told).toContain("alone");
  });
  test("a second node is used instead of one that stands still", async () => {
    const { file } = await watching();
    const now = await rpcChain(url, 31337).then((c) => c.now());
    let opened = 0;
    const m = new Monitor({
      file,
      staleAfter: 300,
      clock: () => now,
      connect: async () => {
        const c = await rpcChain(url, 31337);
        return (opened += 1) === 1 ? { ...c, now: async () => now - 4000 } : c;
      },
    });
    const end = new AbortController();
    setTimeout(() => end.abort(), 1500);
    await m.run({ every: 0.02, signal: end.signal });
    expect(opened).toBe(2);
  });
});

test("J-04. A payment hidden at the end of a period is still missed after it", async () => {
  // This node hides every payment. The other one is honest.
  const { s, m } = await watching({
    change: () => ({ logs: async () => [] }),
    others: [{ url: "other", open: () => rpcChain(url, 31337) }],
  });
  const week = s.policy.grant.permissions[1];
  expect(week.period).toBe(7 * DAY);
  await m.look();
  const now = await rpcChain(url, 31337).then((c) => c.now());
  await rpc("evm_increaseTime", week.start + 7 * DAY - now - 30);
  await rpc("anvil_mine", "0x1");
  expect((await pays(s, 1, 170)).ok).toBe(true); // half a minute before the week ends
  await rpc("evm_increaseTime", 60);
  await rpc("anvil_mine", "0x2");
  const rules = [];
  for (let i = 0; i < 3; i++) rules.push(...(await m.look()).map((f) => f.rule));
  expect(rules).toContain("missing");
});

describe("J-05. A cent more does not make it another bill", () => {
  const POLICY = JSON.stringify({
    taut: 1,
    account_holds: 20000,
    valid_days: 90,
    permissions: [{ name: "Hosting", pays: ["alder-cloud.test"], limit: 400, every: "week" }],
  });
  const open = async () => {
    const d = await sandbox(POLICY);
    const c = new Client({ name: "x", version: "1" }, { capabilities: { elicitation: { form: {} } } });
    const asked = [];
    c.setRequestHandler("elicitation/create", async (r) => {
      asked.push(r.params.message);
      return { action: "accept", content: { approve: false } };
    });
    const [a, b] = InMemoryTransport.createLinkedPair();
    await Promise.all([server(d).connect(b), c.connect(a)]);
    const pay = async (amount) =>
      (await c.callTool({ name: "taut_pay", arguments: { to: "alder-cloud.test", amount, reason: "a bill" } }))
        .structuredContent.paid;
    return { asked, pay };
  };
  test.each([80.01, 79.99, 82, 78])("€80 and then €%s", async (again) => {
    const { asked, pay } = await open();
    expect(await pay(80)).toBe(true);
    expect(await pay(again)).toBe(false);
    expect(asked[0]).toMatch(/already got €80.*same bill/);
  });
  test("a bill of another size is another bill", async () => {
    const { asked, pay } = await open();
    expect(await pay(80)).toBe(true);
    expect(await pay(45)).toBe(true);
    expect(await pay(95)).toBe(true);
    expect(asked).toEqual([]);
  });
});

describe("J-06. A stop or a restore that fails is said to have failed", () => {
  const down = () => Object.assign(new Error("fetch failed"), { code: "NETWORK_ERROR" });
  const failing = (name) => {
    const w = { on: false };
    const s4 = abis.LimitManager.getFunction(name).selector.slice(2);
    w.wallet = walletOf({
      lie: (m, p) =>
        w.on && /eth_(call|sendTransaction)/.test(m) && String(p[0]?.data ?? p[0]?.input).includes(s4)
          ? down()
          : undefined,
    });
    return w;
  };
  test("the stop of the guardian", async () => {
    const w = failing("stop");
    const s = await moved(w.wallet, (x) => x.setGuardian({ kind: "test" }));
    w.on = true;
    await s.guardianStops();
    expect(s.state.stopped).toBe(false);
    expect(s.state.problem).toMatch(/not stopped/i);
    w.on = false;
    await s.guardianStops();
    expect(s.state).toMatchObject({ stopped: true, closed: true, problem: null });
  });
  test("a restore", async () => {
    const w = failing("restore");
    const s = await moved(w.wallet);
    await s.revoke(1);
    w.on = true;
    await s.restore(1);
    expect(s.usage()[1].revoked).toBe(true);
    expect(s.state.problem).toMatch(/not restored/i);
  });
});

describe("J-07. Less than a cent is not a thousand times more", () => {
  test("in the box", () => {
    expect(typedMoney("0.055").value).toBe(0.055);
    expect(typedMoney("0,005").value).toBe(0.005);
    expect(typedMoney("2.400").value).toBe(2400); // this is how thousands are written here
  });
  test("in the text, by the rules and by a model", () => {
    const text = "Buy data from Meteo Feed, up to €5 a day and no more than €0.005 at a time.";
    expect(rules(text)[0]).toMatchObject({ limit: 5, perPayment: 0.005 });
    const p = (max_per_payment) => ({
      permissions: [{ label: "Data", payees: ["Meteo Feed"], anyone: false, limit: 5, period: "day", max_per_payment }],
    });
    expect(draft(p(0.005), text).permissions[0].perPayment).toBe(0.005);
    expect(rules("Pay Norte Estates up to €2.400 a month")[0].limit).toBe(2400);
  });
});

test("J-08. A key pressed for something else does not approve a payment", () => {
  const html = renderToStaticMarkup(
    createElement(Approval, {
      session: {},
      state: { approval: { amount: 1200, to: "vale-print.test", permission: "Invoices" } },
    }),
  );
  const buttons = [...html.matchAll(/<button[^>]*>[^<]*/g)].map((m) => m[0]);
  expect(buttons.find((b) => b.includes("Approve"))).not.toMatch(/autofocus/i);
  expect(buttons.find((b) => b.includes("Decline"))).toMatch(/autofocus/i);
});

test("J-10. An amount under a cent is shown as it is, and not as nothing or as a cent", () => {
  expect([euro(4000n), euro(0.005), euro(1n), euro(5_005_000n)]).toEqual(["€0.004", "€0.005", "€0.000001", "€5.005"]);
  expect([euro(2400), euro(12.5), euro(0.1 + 0.2), euro(0n)]).toEqual(["€2,400", "€12.50", "€0.30", "€0"]);
  // Four times the limit has to look like more, in the comment that a reviewer reads.
  const policy = (limit) =>
    readPolicy(
      JSON.stringify({
        taut: 1,
        name: "Data",
        valid_days: 90,
        permissions: [{ name: "Data", pays: ["meteo-feed.test"], limit, every: "day" }],
      }),
    );
  const text = JSON.stringify(diff(policy(0.001), policy(0.004)), (_, v) => (typeof v === "bigint" ? `${v}` : v));
  expect(text).toMatch(/from €0\.001 a day to €0\.004 a day/);
});
