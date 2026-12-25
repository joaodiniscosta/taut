// A session on a full node, through a wallet like the one a browser has.
import { JsonRpcProvider } from "ethers";
import { spawn } from "node:child_process";
import { afterAll, beforeAll, expect, test } from "vitest";
import { Session } from "../src/session";
import { toMoney } from "../src/lib/money";

let anvil; let provider;
const port = 9700 + (process.pid % 200);
beforeAll(async () => {
  anvil = spawn(process.execPath, ["node_modules/@foundry-rs/anvil/bin.mjs", "--port", String(port), "--silent"], { stdio: "ignore", detached: true });
  provider = new JsonRpcProvider(`http://127.0.0.1:${port}`, 31337, { staticNetwork: true, batchMaxCount: 1, cacheTimeout: -1 });
  for (let i = 0; ; i++) { try { await provider.send("eth_chainId", []); break; } catch (e) { if (i > 80) throw e; await new Promise((r) => { setTimeout(r, 100); }); } }
});
afterAll(() => { provider.destroy(); process.kill(-anvil.pid); });

/** A browser wallet, as the page sees it. */
const walletOf = ({ refuse = () => false, chainId } = {}) => ({
  asked: [],
  async request({ method, params }) {
    this.asked.push(method);
    if (refuse(method)) throw Object.assign(new Error("User rejected the request."), { code: 4001 });
    if (method === "eth_chainId" && chainId) return chainId;
    if (method === "wallet_switchEthereumChain") throw Object.assign(new Error("Unknown chain"), { code: 4902 });
    if (method === "eth_requestAccounts") return provider.send("eth_accounts", []);
    return provider.send(method, params ?? []);
  },
});
const moved = async (wallet) => { const s = new Session(); await s.open(); await s.move("wallet", wallet, { poll: 40 }); return s; };

test("a whole session runs on a real network, with real signatures from the wallet", async () => {
  const wallet = walletOf();
  const s = await moved(wallet);
  expect(s.state.problem).toBeNull();
  expect(s.state.place).toMatchObject({ kind: "wallet", name: "a local network" });
  await s.sign();
  expect([s.state.problem, s.state.signed, s.state.balance]).toEqual([null, true, toMoney(20000)]);
  expect(wallet.asked).toContain("eth_signTypedData_v4");
  s.subscribe(() => { if (s.state.approval) queueMicrotask(() => s.answer(true)); });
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
