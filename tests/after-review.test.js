// @vitest-environment node
// What the independent review left open: the half of I-03 that still needed the tab,
// the attacks that nothing stopped (R09, R10, R13), a node that lies about everything,
// and the suspicions S-1 to S-3. S-1 and S-3 are also in x402.test.js.
import { spawn } from "node:child_process";
import { mkdtempSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Client, InMemoryTransport } from "@modelcontextprotocol/client";
import { JsonRpcProvider, Wallet } from "ethers";
import { afterAll, beforeAll, describe, expect, test } from "vitest";
import { fromAgentFile, sandbox, server } from "../cli/mcp";
import { hostsOf } from "../cli/net";
import { Monitor, readWatchFile } from "../cli/watch";
import { deploy } from "../src/chain/deployment";
import { abis } from "../src/chain/grant";
import { localChain } from "../src/chain/local";
import { rpcChain } from "../src/chain/rpc";
import { ownerWith } from "../src/chain/stop";
import { toMoney } from "../src/lib/money";
import { addressOf } from "../src/lib/payees";
import { linkOf, readLink } from "../src/lib/stop-link";
import { Session } from "../src/session";

const port = 41000 + (process.pid % 9000);
const url = `http://127.0.0.1:${port}`;
const dir = mkdtempSync(join(tmpdir(), "taut-"));
const DAY = 86400;
let anvil;
let provider;
let accounts;
beforeAll(async () => {
  anvil = spawn(process.execPath, ["node_modules/@foundry-rs/anvil/bin.mjs", "--port", String(port), "--silent"], {
    stdio: "ignore",
    detached: true,
  });
  provider = new JsonRpcProvider(url, 31337, { staticNetwork: true, batchMaxCount: 1, cacheTimeout: -1 });
  for (let i = 0; !accounts; i++) {
    try {
      accounts = await provider.send("eth_accounts", []);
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
const walletOf = ({ account = 0, refuse = () => false } = {}) => ({
  async request({ method, params }) {
    if (refuse(method)) throw Object.assign(new Error("User rejected the request."), { code: 4001 });
    return /^eth_(requestA|a)ccounts$/.test(method) ? [accounts[account]] : provider.send(method, params ?? []);
  },
});
const moved = async (before = () => {}) => {
  const s = new Session();
  await s.open();
  await s.move("wallet", walletOf(), { poll: 40 });
  before(s);
  await s.sign();
  expect(s.state.problem).toBeNull();
  return s;
};
const linkFor = (s, change = {}) =>
  readLink(new URL(linkOf({ ...s.stopRequest(), ...change }, "https://a.test/")).hash);
const back = (r, options) => ownerWith(r, walletOf(options), { poll: 40 });
const euros = (n) => Number(n) / 1e6;

describe("I-03, the rest. The owner comes back with only the link and the wallet", () => {
  test("and sees what the policy did, revokes one permission and brings it back", async () => {
    const s = await moved();
    const r = linkFor(s);
    const pay = (i, n) =>
      s.deployment.pay(new Wallet(s.agent.privateKey), s.policy, i, s.policy.payees[i][0], toMoney(n));
    expect((await pay(1, 80)).ok).toBe(true);
    const o = await back(r);
    let l = await o.look();
    expect(l.over).toBeNull();
    expect(l.rows.map((x) => euros(x.spent))).toEqual([0, 80, 0]);
    expect(euros(l.balances[0].amount)).toBe(19920);
    await o.revoke(1);
    l = await o.look();
    expect(l.rows.map((x) => x.revoked)).toEqual([false, true, false]);
    expect((await pay(1, 1)).reason.name).toBe("PermissionRevoked");
    expect((await pay(0, 1)).ok).toBe(true); // only that one
    await o.restore(1);
    expect((await pay(1, 1)).ok).toBe(true);
  });
  test("approves one payment, once, and only to a payee on the list", async () => {
    const s = await moved();
    const o = await back(linkFor(s));
    const to = s.policy.payees[2][0];
    const pay = () => s.deployment.pay(new Wallet(s.agent.privateKey), s.policy, 2, to, toMoney(1200));
    expect((await pay()).reason.name).toBe("ApprovalRequired");
    await expect(o.approve(2, accounts[5], toMoney(1200))).rejects.toThrow("not on the list");
    await o.approve(2, to, toMoney(1200));
    expect((await pay()).ok).toBe(true);
    expect((await pay()).ok).toBe(false);
  });
  test("ends everything and takes the money out, to the own wallet", async () => {
    const s = await moved();
    const o = await back(linkFor(s));
    await o.revokeAll();
    expect((await o.look()).over).toBe("revoked");
    const before = await s.deployment.balanceOf(s.deployment.token, accounts[0]);
    await o.withdraw(s.deployment.token);
    expect(euros((await s.deployment.balanceOf(s.deployment.token, accounts[0])) - before)).toBe(20000);
    expect(euros((await o.look()).balances[0].amount)).toBe(0);
    await expect(o.withdraw(s.deployment.token)).rejects.toThrow("nothing to take out");
  });
  test("nobody else gets in, and a false link does not either", async () => {
    const s = await moved();
    await expect(back(linkFor(s), { account: 1 })).rejects.toThrow("not the owner");
    const real = s.stopRequest();
    await expect(back(linkFor(s, { grant: { ...real.grant, salt: 1n } }))).rejects.toThrow("never signed");
    await expect(back(linkFor(s, { signed: undefined }))).rejects.toThrow("never signed");
    const other = await moved();
    await expect(back(linkFor(s, { manager: other.deployment.manager }))).rejects.toThrow("never signed"); // a manager that is not the one of the account
    await expect(back(linkFor(s, { grant: { ...real.grant, account: accounts[3] } }))).rejects.toThrow("not the owner");
  });
  test("a refusal in the wallet, or of the network, is not shown as done", async () => {
    const s = await moved();
    let no = false;
    const w = walletOf({ refuse: (m) => no && m === "eth_sendTransaction" });
    const o = await ownerWith(linkFor(s), w, { poll: 40 });
    no = true;
    await expect(o.revoke(0)).rejects.toThrow("did not confirm");
    expect((await o.look()).rows[0].revoked).toBe(false);
  });
});

describe("R09, R10 and R13. What the contract cannot tell, a person is asked", () => {
  const POLICY = JSON.stringify({
    taut: 1,
    account_holds: 20000,
    valid_days: 90,
    permissions: [
      { name: "Hosting", pays: ["alder-cloud.test"], limit: 180, every: "week" },
      { name: "Invoices", pays: ["vale-print.test"], limit: 1500, every: "month", approval_above: 900 },
      { name: "Data", pays: ["meteo-feed.test"], limit: 5, every: "day" },
    ],
  });
  /** The tools as a client sees them. `answer` is what the owner says, and `null` a client that cannot ask. */
  const open = async (d, answer = true) => {
    const c = new Client(
      { name: "x", version: "1" },
      { capabilities: answer === null ? {} : { elicitation: { form: {} } } },
    );
    const asked = [];
    if (answer !== null)
      c.setRequestHandler("elicitation/create", async (r) => {
        asked.push(r.params.message);
        return { action: "accept", content: { approve: answer } };
      });
    const [a, b] = InMemoryTransport.createLinkedPair();
    await Promise.all([server(d).connect(b), c.connect(a)]);
    const call = async (name, args) => {
      const r = await c.callTool({ name, arguments: args });
      return { ...r, text: r.content[0].text, data: r.structuredContent };
    };
    return {
      asked,
      c,
      pay: (to, amount, reason = "a bill") => call("taut_pay", { to, amount, reason }),
      get: (u, most = 1000) => call("taut_fetch", { url: u, most }),
    };
  };
  const gone = async (d) => 20000 - euros(await d.deployment.balanceOf(d.deployment.token));

  test("the same bill again waits for the owner, and only the owner can say yes", async () => {
    const d = await sandbox(POLICY);
    const no = await open(d, false);
    expect((await no.pay("alder-cloud.test", 80)).data.paid).toBe(true);
    expect(no.asked).toEqual([]);
    const r = await no.pay("alder-cloud.test", 80, "really, a new one");
    expect(r).toMatchObject({ isError: true, data: { paid: false, refused_because: "Declined" } });
    expect(no.asked[0]).toMatch(/already got exactly €80.*same bill again.*“really, a new one”/s);
    expect(await gone(d)).toBe(80);
    const yes = await open(d, true);
    expect((await yes.pay("alder-cloud.test", 80)).data.paid).toBe(true);
    expect(await gone(d)).toBe(160);
  });
  test("a program that cannot ask pays nothing", async () => {
    const d = await sandbox(POLICY);
    const t = await open(d, null);
    await t.pay("alder-cloud.test", 80);
    const r = await t.pay("alder-cloud.test", 80);
    expect(r).toMatchObject({ isError: true, data: { paid: false, refused_because: "NotAsked" } });
    expect(r.text).toMatch(/Nothing was paid.*no way to ask/s);
    expect(await gone(d)).toBe(80);
  });
  test("next week's bill is not the same bill", async () => {
    const d = await sandbox(POLICY);
    const t = await open(d, false);
    for (let i = 0; i < 4; i++) {
      expect((await t.pay("alder-cloud.test", 80)).data.paid).toBe(true);
      await d.chain.wait(7 * DAY);
    }
    expect(t.asked).toEqual([]);
  });
  test("a payee that wants half as much again is looked at", async () => {
    const d = await sandbox(POLICY);
    const t = await open(d, false);
    for (let i = 0; i < 3; i++) {
      await t.pay("alder-cloud.test", 80);
      await d.chain.wait(7 * DAY);
    }
    expect((await t.pay("alder-cloud.test", 95)).data.paid).toBe(true);
    await d.chain.wait(7 * DAY);
    expect((await t.pay("alder-cloud.test", 160)).data.paid).toBe(false);
    expect(t.asked).toHaveLength(1);
    expect(t.asked[0]).toMatch(/usually gets about €80, and now wants €160/);
  });
  test("one yes is enough when the contract needs an approval too", async () => {
    const d = await sandbox(POLICY);
    const t = await open(d, true);
    await t.pay("vale-print.test", 600);
    expect((await t.pay("vale-print.test", 600)).data.paid).toBe(true);
    expect(t.asked).toHaveLength(1);
    expect(await gone(d)).toBe(1200);
    expect((await t.pay("alder-cloud.test", 999)).data.refused_because).toBe("AbovePaymentCap");
    expect(t.asked).toHaveLength(1); // what the contract refuses needs no question
  });
  test("an API that wants most of the day for one request is looked at, and a price can be capped", async () => {
    const d = await sandbox(POLICY, { sellers: ["meteo-feed.test=3"] });
    const no = await open(d, false);
    for (let i = 0; i < 2; i++)
      expect((await no.get("https://meteo-feed.test/x?price=0.5")).data.payment.paid).toBe(true); // the same price twice is normal here
    expect((await no.get("https://meteo-feed.test/x?price=2.6")).data.payment).toMatchObject({
      paid: false,
      refused_because: "Declined",
    });
    expect(no.asked[0]).toMatch(/meteo-feed\.test for €2\.6.*more than half of the €5/s);
    expect((await no.get("https://meteo-feed.test/x?price=3.5")).text).toContain("more than you said");
    expect(no.asked).toHaveLength(1);
    expect(await gone(d)).toBe(1);
    const yes = await open(d, true);
    expect((await yes.get("https://meteo-feed.test/x?price=2.6")).data.payment.paid).toBe(true);
    expect(await gone(d)).toBeCloseTo(3.6);
  });
  test("a yes is for that price and that payee, and not for what the seller says next", async () => {
    const d = await sandbox(POLICY);
    const honest = d.fetch;
    let n = 0;
    d.fetch = (u, i) => honest(i?.headers ? u : `https://meteo-feed.test/x?price=${(n += 1) === 1 ? 2.6 : 4}`, i);
    const t = await open(d, true);
    await t.get("https://meteo-feed.test/x");
    expect(t.asked).toHaveLength(2); // it is asked again
  });
  test("it does not forget when it starts again, and says so when it cannot know", async () => {
    const s = await moved((x) => {
      x.edit(x.state.permissions[1].id, { limit: 180 });
    });
    const paidPath = join(dir, "a.paid.json");
    const start = (path = paidPath) => fromAgentFile(s.agentFile(), { rpc: url, paidPath: path });
    const first = await start();
    expect((await (await open(first, false)).pay("alder-cloud.test", 80)).data.paid).toBe(true);
    expect(statSync(paidPath).mode & 0o077).toBe(0);
    expect(readFileSync(paidPath, "utf8")).not.toContain(s.agent.privateKey.slice(2));
    const second = await open(await start(), false);
    expect((await second.pay("alder-cloud.test", 80)).data.paid).toBe(false);
    expect(second.asked[0]).toContain("same bill");
    const lost = await open(await start(join(dir, "other.json")), true);
    expect((await lost.pay("alder-cloud.test", 20)).data.paid).toBe(true);
    expect(lost.asked[0]).toMatch(/already paid €80 in this period that this program knows nothing about/);
    await lost.pay("alder-cloud.test", 21);
    expect(lost.asked).toHaveLength(1);
    writeFileSync(paidPath, "{");
    const broken = await open(await start(), false);
    expect((await broken.pay("alder-cloud.test", 5)).data.paid).toBe(false); // a file that cannot be read is not an empty one
    for (const x of [first]) x.chain.close();
  });
  test("a cap is read with care", () => {
    expect([...hostsOf(["api.example.com", "b.example.com:8443=0.5"])]).toEqual([
      ["api.example.com", null],
      ["b.example.com:8443", 0.5],
    ]);
    for (const bad of ["a.com=", "a.com=x", "a.com=0", "a.com=-1", "a.com=1e9", "https://a.com=1", "a.com/x=1"])
      expect(() => hostsOf([bad]), bad).toThrow();
  });
});

describe("A node that lies about the logs and about the state too", () => {
  /** The monitor asks a node that hides every payment. `honest` are others. */
  const watching = async ({ lie, honest = 1, ...options } = {}) => {
    const guardian = Wallet.createRandom();
    await provider.send("anvil_setBalance", [guardian.address, "0xde0b6b3a7640000"]);
    const s = await moved((x) => x.setGuardian({ kind: "address", address: guardian.address }));
    const file = readWatchFile(s.watchFile());
    const m = new Monitor({
      file,
      key: guardian.privateKey,
      stopAt: "high",
      patience: 10,
      connect: async () => ({
        ...(await rpcChain(url, 31337)),
        url: "liar",
        ...(await lie?.(await rpcChain(url, 31337), file)),
      }),
      witnesses: [
        {
          url: "liar",
          open: async () => {
            throw new Error("never asked");
          },
        },
        ...Array.from({ length: honest }, (_, i) => ({ url: `honest${i}`, open: () => rpcChain(url, 31337) })),
      ],
      ...options,
    });
    const pay = async (i, n) => {
      const r = await s.deployment.pay(s.agent, s.policy, i, s.policy.payees[i][0], toMoney(n));
      await provider.send("anvil_mine", ["0x2"]);
      return r;
    };
    return { m, s, pay, file };
  };
  const spent = abis.LimitManager.getFunction("spent").selector;
  const stopped = abis.LimitManager.getFunction("stopped").selector;
  const word = (n) => n.toString(16).padStart(64, "0");
  const blind = async (c) => ({
    logs: async () => [],
    call: async (x) => (x.data.startsWith(spent) ? `0x${word(0)}${word(0)}` : c.call(x)),
  });
  test("is found out by another node, and the agent is stopped", async () => {
    const { m, pay } = await watching({ lie: blind });
    await m.look();
    await pay(0, 2000);
    await m.look();
    await m.look();
    await m.look();
    expect(m.over).toBe("stopped");
    expect((await pay(1, 1)).reason.name).toBe("PolicyStopped");
  });
  test("alone, it is believed: that is why there are two", async () => {
    const { m, pay } = await watching({ lie: blind, honest: 0 });
    await pay(0, 2000);
    for (let i = 0; i < 3; i++) expect((await m.look()).filter((f) => f.rule !== "alone")).toEqual([]);
  });
  test("cannot say that the policy ended", async () => {
    const e = abis.LimitManager.getEvent("Stopped");
    const lie = async (c, file) => {
      const { topics, data } = abis.LimitManager.encodeEventLog(e, [file.grant.account, file.digest, file.grant.agent]);
      return {
        logs: async (f) => [
          ...(await c.logs(f)),
          {
            topics,
            data,
            address: file.manager,
            blockNumber: file.from,
            transactionHash: `0x${"ab".repeat(32)}`,
            index: 0,
          },
        ],
        call: async (x) => (x.data.startsWith(stopped) ? `0x${word(1)}` : c.call(x)),
      };
    };
    const { m, pay } = await watching({ lie });
    await provider.send("anvil_mine", ["0x2"]);
    const found = [];
    for (let i = 0; i < 3; i++) found.push(...(await m.look()));
    expect(m.over).toBeNull();
    expect(found.map((f) => f.rule)).toContain("forged");
    await pay(0, 2400);
    await m.look();
    await pay(1, 180);
    await m.look();
    expect(m.over).toBe("stopped");
    expect((await pay(2, 1)).reason.name).toBe("PolicyStopped"); // the order went through the other node
  });
  test("cannot keep the order to stop for itself", async () => {
    const lie = async (c) => ({ send: async () => ({ ok: true, hash: `0x${"cd".repeat(32)}`, time: await c.now() }) });
    const { m, pay } = await watching({ lie });
    await pay(0, 2400);
    await pay(1, 180);
    await m.look();
    expect(m.over).toBe("stopped");
    expect((await pay(2, 1)).reason.name).toBe("PolicyStopped");
  });
  test("a real end is still an end, and a node that is only behind does no harm", async () => {
    const { m, s } = await watching();
    await s.revokeAll();
    await provider.send("anvil_mine", ["0x2"]);
    await m.look();
    expect(m.over).toBe("revoked");
  });
  test("when nobody else answers, it says so", async () => {
    let now = 1000;
    const { m } = await watching({
      honest: 0,
      clock: () => now,
      witnesses: [
        {
          url: "gone",
          open: async () => {
            throw new Error("gone");
          },
        },
      ],
    });
    expect(await m.look()).toEqual([]);
    now += 400;
    expect((await m.look()).map((f) => f.rule)).toEqual(["alone"]);
    now += 400;
    expect(await m.look()).toEqual([]);
  });
});

test("S-2. A node cannot say where the new contracts are", async () => {
  const chain = await localChain();
  const owner = Wallet.createRandom();
  const send = chain.send;
  chain.send = async (...a) => ({ ...(await send(...a)), created: Wallet.createRandom().address });
  await expect(deploy(chain, owner)).rejects.toThrow("where they cannot be");
  chain.send = send;
  const d = await deploy(chain, owner);
  expect(await d.read("Account", d.account, "MANAGER")).toBe(d.manager);
  expect(await d.read("Account", d.account, "owner")).toBe(owner.address);
  expect((await d.mint(5n)).ok).toBe(true);
  expect(await d.balanceOf(d.token)).toBe(5n);
  const lied = {
    ...chain,
    call: async () => {
      throw new Error("a node that is not asked cannot lie");
    },
  };
  const e = await deploy(lied, owner);
  expect(e.manager).not.toBe(d.manager);
  expect(addressOf("x.test")).toMatch(/^0x/);
});
