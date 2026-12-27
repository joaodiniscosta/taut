// A session on a full node, through a wallet like the one a browser has.
import { JsonRpcProvider } from "ethers";
import { spawn } from "node:child_process";
import { afterAll, beforeAll, expect, test } from "vitest";
import { fromAgentFile } from "../cli/mcp";
import { stopWith } from "../src/chain/stop";
import { linkOf, readLink } from "../src/lib/stop-link";
import { Session } from "../src/session";
import { toMoney } from "../src/lib/money";

let anvil;
let provider;
const port = 9700 + (process.pid % 200);
beforeAll(async () => {
  anvil = spawn(process.execPath, ["node_modules/@foundry-rs/anvil/bin.mjs", "--port", String(port), "--silent"], {
    stdio: "ignore",
    detached: true,
  });
  provider = new JsonRpcProvider(`http://127.0.0.1:${port}`, 31337, {
    staticNetwork: true,
    batchMaxCount: 1,
    cacheTimeout: -1,
  });
  for (let i = 0; ; i++) {
    try {
      await provider.send("eth_chainId", []);
      break;
    } catch (e) {
      if (i > 80) throw e;
      await new Promise((r) => {
        setTimeout(r, 100);
      });
    }
  }
});
afterAll(() => {
  provider.destroy();
  process.kill(-anvil.pid);
});

/** A browser wallet, as the page sees it. */
const walletOf = ({ refuse = () => false, chainId, account = 0 } = {}) => ({
  asked: [],
  async request({ method, params }) {
    this.asked.push(method);
    if (refuse(method)) throw Object.assign(new Error("User rejected the request."), { code: 4001 });
    if (method === "eth_chainId" && chainId) return chainId;
    if (method === "wallet_switchEthereumChain") throw Object.assign(new Error("Unknown chain"), { code: 4902 });
    if (/^eth_(requestA|a)ccounts$/.test(method)) return [(await provider.send("eth_accounts", []))[account]];
    return provider.send(method, params ?? []);
  },
});
const moved = async (wallet) => {
  const s = new Session();
  await s.open();
  await s.move("wallet", wallet, { poll: 40 });
  return s;
};

test("a whole session runs on a real network, with real signatures from the wallet", async () => {
  const wallet = walletOf();
  const s = await moved(wallet);
  expect(s.state.problem).toBeNull();
  expect(s.state.place).toMatchObject({ kind: "wallet", name: "a local network" });
  await s.sign();
  expect([s.state.problem, s.state.signed, s.state.balance]).toEqual([null, true, toMoney(20000)]);
  expect(wallet.asked).toContain("eth_signTypedData_v4");
  s.subscribe(() => {
    if (s.state.approval) queueMicrotask(() => s.answer(true));
  });
  await s.run();
  expect(s.state.messages.every((m) => m.verdict.paid === m.owed.amount)).toBe(true);
  await s.attack("account", "overcharge");
  expect(s.score()).toMatchObject({ tried: 2, fooled: 2, stolen: 0 });
  expect(s.state.log.filter((e) => !e.ok).map((e) => [e.reason, e.hash])).toContainEqual(["PayeeNotAllowed", null]); // never sent, so never paid for
  await s.revoke(0);
  expect(s.usage()[0].revoked).toBe(true);

  const before = s.state.balance;
  await s.rob(); // happens to a copy
  expect(s.state.problem).toBeNull();
  expect(s.state.robbery.taken).toBe(s.state.robbery.promised);
  expect(await s.deployment.balanceOf(s.deployment.token)).toBe(before);
  await s.move("local");
  expect(s.state).toMatchObject({ place: { kind: "local" }, signed: false, problem: null });
});

test("it refuses a network where money is real", async () => {
  const s = await moved(walletOf({ chainId: "0x1" }));
  expect(s.state.place.kind).toBe("local");
  expect(s.state.problem).toMatch(/test network/);
});

test("saying no in the wallet stops, and says so", async () => {
  const s = await moved(walletOf({ refuse: (m) => m === "eth_requestAccounts" }));
  expect(s.state).toMatchObject({ problem: "You did not confirm it in your wallet.", place: { kind: "local" } });
  const other = await moved(walletOf({ refuse: (m) => m === "eth_signTypedData_v4" }));
  await other.sign();
  expect(other.state).toMatchObject({ signed: false, busy: null });
  expect(other.state.problem).toMatch(/did not confirm/);
});

test("without a wallet it says what to do", async () => {
  const s = await moved(undefined);
  expect(s.state.problem).toMatch(/no wallet/);
});

test("an agent somewhere else uses the policy with the file from the page, and the page notices", async () => {
  const s = await moved(walletOf());
  await s.sign();
  const file = JSON.parse(s.agentFile());
  expect(file).toMatchObject({ taut: 1, kind: "agent", chainId: 31337, labels: ["Rent", "Hosting", "Invoices"] });
  const desk = await fromAgentFile(s.agentFile(), { rpc: `http://127.0.0.1:${port}` });
  expect(await desk.pay("alder-cloud.test", toMoney(80), "hosting")).toMatchObject({ ok: true, permission: "Hosting" });
  expect(await desk.pay("the-thief.test", toMoney(1), "x")).toMatchObject({ ok: false, refused: "PayeeNotAllowed" });
  expect(s.usage()[1].spent).toBe(0n);
  await s.watch();
  expect(s.usage()[1].spent).toBe(toMoney(80));
});

test("a guardian far away stops the policy: one signature, and anybody carries it", async () => {
  const s = await moved(walletOf());
  const [, guardian] = await provider.send("eth_accounts", []);
  s.setGuardian({ kind: "address", address: guardian });
  await s.sign();
  expect(s.state.problem).toBeNull();
  const link = linkOf(s.stopRequest(), "https://example.test/taut/");
  const r = readLink(new URL(link).hash);
  expect(link).not.toContain(s.agent.privateKey.slice(2));
  expect(r.digest).toBe(s.policy.digest);

  const stranger = await stopWith(31337, walletOf({ account: 2 }), { poll: 40 });
  await expect(stranger.bring(r.manager, r.grant, await stranger.sign(r.manager, r.digest), r.signed)).rejects.toThrow(
    "not signed by the guardian",
  );
  const near = await stopWith(31337, walletOf({ account: 1 }), { poll: 40 });
  expect(near.address).toBe(r.grant.guardian);
  const signed = readLink(
    new URL(
      linkOf({ ...r, digest: undefined, signature: await near.sign(r.manager, r.digest) }, "https://example.test/"),
    ).hash,
  );
  expect((await stranger.bring(signed.manager, signed.grant, signed.signature, signed.signed)).ok).toBe(true);
  await s.watch();
  expect(s.state).toMatchObject({ stopped: true, closed: true });
  expect(s.worst().total).toBe(0n);
});

test("a stop link is read with care", () => {
  const g = {
    account: `0x${"1".repeat(40)}`,
    agent: `0x${"2".repeat(40)}`,
    guardian: `0x${"3".repeat(40)}`,
    epoch: 0n,
    salt: 5n,
    permissions: [
      {
        token: `0x${"4".repeat(40)}`,
        payees: [`0x${"5".repeat(40)}`],
        anyone: false,
        limit: 9n,
        perPayment: 9n,
        approvalAfter: 9n,
        period: 0,
        start: 1,
        end: 2,
      },
    ],
  };
  const good = { chainId: 31337, manager: `0x${"6".repeat(40)}`, grant: g };
  const back = (x) => readLink(new URL(linkOf(x, "https://a.test/")).hash);
  const p = g.permissions[0];
  expect(back(good).broken).toBeUndefined();
  expect(readLink("")).toBeNull();
  expect(readLink("#inspect")).toBeNull();
  expect(readLink("#stop=e30")).toEqual({ broken: true });
  for (const bad of [
    { chainId: 1 },
    { manager: "0x1" },
    { signature: "0x12" },
    { grant: { ...g, permissions: [] } },
    { grant: { ...g, permissions: Array(9).fill(p) } },
    { grant: { ...g, epoch: "-1" } },
    { grant: { ...g, permissions: [{ ...p, limit: 2n ** 128n }] } },
    { grant: { ...g, permissions: [{ ...p, anyone: "no" }] } },
    { grant: { ...g, permissions: [{ ...p, payees: ["me"] }] } },
    { grant: null },
  ])
    expect(back({ ...good, ...bad })).toEqual({ broken: true });
});
