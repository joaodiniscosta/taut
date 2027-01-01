// @vitest-environment node
import { spawn, spawnSync } from "node:child_process";
import { createHmac } from "node:crypto";
import { existsSync, mkdtempSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { JsonRpcProvider, NonceManager, Wallet } from "ethers";
import { afterAll, beforeAll, describe, expect, test } from "vitest";
import { Monitor, Outbox, connectTo, readWatchFile } from "../cli/watch";
import { bundle } from "../scripts/bundle.js";
import { deploy } from "../src/chain/deployment";
import { rpcChain } from "../src/chain/rpc";
import { toMoney } from "../src/lib/money";
import { readLink } from "../src/lib/stop-link";

const port = 21000 + (process.pid % 9000);
const url = `http://127.0.0.1:${port}`;
const dir = mkdtempSync(join(tmpdir(), "taut-"));
const KEY = (i) =>
  [
    "0xac0974bec39a17e36ba4a6b4d238ff944bacb478cbed5efcae784d7bf4f2ff80",
    "0x59c6995e998f97a5a0044966f0945389dc9e86dae88c7a8412f4603b6b78690d",
    "0x5de4111afa1a4b94908f83103eb1f1706367c2e68ca870fc3fb9a804cdab365a",
  ][i]; // anvil's own, known to everybody
let anvil;
let provider;
let chain;
let cli;
/** Sends one transaction after another, as each key can only do here. */
const signer = (key) => {
  const w = new Wallet(key);
  const m = {
    address: w.address,
    signTypedData: (...a) => w.signTypedData(...a),
    connect: (p) => {
      m.managed ??= new NonceManager(w.connect(p));
      return m.managed;
    },
  };
  return m;
};
let owner;
beforeAll(async () => {
  anvil = spawn(process.execPath, ["node_modules/@foundry-rs/anvil/bin.mjs", "--port", String(port), "--silent"], {
    stdio: "ignore",
    detached: true,
  });
  for (let i = 0; !chain; i++) {
    try {
      chain = await rpcChain(url, 31337);
    } catch (e) {
      if (i > 100) throw e;
      await new Promise((r) => {
        setTimeout(r, 100);
      });
    }
  }
  provider = new JsonRpcProvider(url, undefined, { cacheTimeout: -1 });
  owner = signer(KEY(0));
  cli = await bundle("cli/taut.js", join(dir, "taut.mjs"));
}, 60000);
afterAll(() => {
  chain?.close();
  provider?.destroy();
  process.kill(-anvil.pid);
});
const mine = (n = 2) => provider.send("anvil_mine", [`0x${n.toString(16)}`]);

/** A policy on the network, with an agent that has gas, and the file that its monitor gets. */
async function setup({ guardian = Wallet.createRandom(), gas = true } = {}) {
  const from = await chain.height();
  const deployment = await deploy(chain, owner);
  await deployment.mint(toMoney(20000));
  const agent = Wallet.createRandom();
  const shops = [1, 2, 3].map(() => Wallet.createRandom().address);
  await provider.send("anvil_setBalance", [agent.address, "0xde0b6b3a7640000"]);
  if (gas) await provider.send("anvil_setBalance", [guardian.address, "0xde0b6b3a7640000"]);
  const now = await chain.now();
  const limits = [2400, 180, 1500];
  const policy = await deployment.sign(
    agent.address,
    shops.map((s, i) => ({
      payees: [s],
      limit: toMoney(limits[i]),
      period: 30 * 86400,
      start: now,
      end: now + 90 * 86400,
    })),
    { guardian: guardian.address },
  );
  const text = JSON.stringify(
    {
      taut: 1,
      kind: "watch",
      chainId: 31337,
      manager: deployment.manager,
      block: from,
      grant: policy.grant,
      labels: ["Rent", "Hosting", "Invoices"],
      names: shops.map((s, i) => [s, ["rent.test", "host.test", "print.test"][i]]),
    },
    (_, v) => (typeof v === "bigint" ? String(v) : v),
  );
  const pay = async (i, amount) => {
    const r = await deployment.pay(agent, policy, i, shops[i], toMoney(amount));
    await mine();
    return r;
  };
  return { deployment, policy, agent, guardian, text, pay, shops, file: readWatchFile(text) };
}
/** A collector, as a SIEM has one. */
async function collector() {
  const got = [];
  const c = { got, down: false };
  const server = createServer((q, r) => {
    let b = "";
    q.on("data", (d) => {
      b += d;
    });
    q.on("end", () => {
      if (c.down) {
        r.writeHead(503);
        r.end();
        return;
      }
      got.push({ headers: q.headers, body: b, event: JSON.parse(b) });
      r.end("ok");
    });
  });
  await new Promise((r) => {
    server.listen(0, "127.0.0.1", r);
  });
  c.url = `http://127.0.0.1:${server.address().port}/`;
  c.close = () => {
    server.closeAllConnections();
    server.close();
  };
  return c;
}
const rulesOf = (l) => l.map((f) => f.rule);
const watch = (s, more = {}) =>
  new Monitor({
    file: s.file,
    connect: connectTo([url], 31337),
    key: s.guardian.privateKey,
    stopAt: "high",
    version: "1.1.0",
    ...more,
  });

describe("the monitor on a network", () => {
  test("it sees a robbery, stops the agent, and tells the SIEM, in that order", async () => {
    const s = await setup();
    const siem = await collector();
    const outbox = new Outbox({ url: siem.url, auth: "Splunk abc", secret: "s3cret" });
    const m = watch(s, { outbox });
    expect(await m.look()).toEqual([]);
    await s.pay(0, 2400);
    expect(rulesOf(await m.look())).toEqual(["emptied"]);
    expect(m.over).toBeNull();
    await s.pay(1, 180);
    const alerts = await m.look();
    expect(alerts.map((a) => [a.rule, a.severity])).toEqual([
      ["emptied", "high"],
      ["stop", "high"],
    ]);
    expect(m.over).toBe("stopped");
    expect(alerts[1].says).toContain("Rent, Hosting");
    expect((await s.pay(2, 1)).reason.name).toBe("PolicyStopped");
    await outbox.flush();
    expect(siem.got.map((g) => g.event.finding_info.types[0])).toEqual(["emptied", "emptied", "stop"]);
    expect(siem.got[0].event.unmapped).toMatchObject({ payee_name: "rent.test", amount_eur: 2400 });
    const g = siem.got[0];
    expect(g.headers.authorization).toBe("Splunk abc");
    expect(g.headers["taut-signature"]).toBe(
      `sha256=${createHmac("sha256", "s3cret").update(`${g.headers["taut-timestamp"]}.${g.body}`).digest("hex")}`,
    );
    siem.close();
  });
  test("a guardian without ether still signs, and the alert has a link that works", async () => {
    const s = await setup({ gas: false });
    const m = watch(s, { page: "https://example.test/taut/" });
    await s.pay(0, 2400);
    await s.pay(1, 180);
    const alerts = await m.look();
    const last = alerts.at(-1);
    expect(last).toMatchObject({ rule: "stop", severity: "critical" });
    expect(last.says).toContain("no ether");
    expect(m.over).toBeNull();
    expect(rulesOf(await m.look())).toEqual([]); // said once, tried again
    const order = readLink(new URL(last.data.stop_link).hash);
    expect(order.digest).toBe(s.policy.digest);
    expect(last.data.stop_link).not.toContain(s.guardian.privateKey.slice(2));
    expect((await s.deployment.stop(signer(KEY(1)), s.policy, order.signature)).ok).toBe(true);
    await mine();
    expect(rulesOf(await m.look())).toEqual(["stopped"]);
    expect(m.over).toBe("stopped");
  });
  test("without --stop it only tells", async () => {
    const s = await setup();
    const m = watch(s, { stopAt: null, key: null });
    await s.pay(0, 2400);
    await s.pay(1, 180);
    expect(rulesOf(await m.look())).toEqual(["emptied", "emptied"]);
    expect((await s.pay(2, 5)).ok).toBe(true);
  });
  test("a SIEM that is down does not keep it from stopping, and gets everything later", async () => {
    const s = await setup();
    const siem = await collector();
    siem.down = true;
    const outbox = new Outbox({ url: siem.url });
    const m = watch(s, { outbox });
    await s.pay(0, 2400);
    await s.pay(1, 180);
    await m.look();
    await outbox.flush();
    expect(m.over).toBe("stopped");
    expect([siem.got.length, outbox.waiting.length]).toEqual([0, 3]);
    siem.down = false;
    await outbox.flush();
    expect([siem.got.length, outbox.waiting.length]).toEqual([3, 0]);
    siem.close();
  });
  test("it says when it cannot see, and when it can again", async () => {
    const s = await setup();
    let time = 1000;
    let gone = false;
    const real = connectTo([url], 31337);
    const m = watch(s, {
      clock: () => time,
      connect: async () => {
        if (gone) throw new Error("no line");
        return real();
      },
    });
    const told = [];
    m.tell = (f) => told.push([f.rule, f.severity]);
    await m.run({ once: true });
    m.chain = null;
    gone = true;
    const end = new AbortController();
    const running = m.run({ every: 0.02, signal: end.signal });
    await new Promise((r) => {
      setTimeout(r, 120);
    });
    expect(told).toEqual([]);
    time += 301;
    await new Promise((r) => {
      setTimeout(r, 120);
    });
    expect(told).toEqual([["blind", "high"]]);
    await s.pay(0, 2400);
    gone = false;
    await new Promise((r) => {
      setTimeout(r, 400);
    });
    end.abort();
    await running;
    expect(told).toEqual([
      ["blind", "high"],
      ["emptied", "medium"],
      ["blind", "informational"],
    ]);
  });
  test("it remembers what it told, between two runs", async () => {
    const s = await setup();
    const statePath = join(dir, "state.json");
    await s.pay(0, 2400);
    expect(rulesOf(await watch(s, { statePath }).look())).toEqual(["emptied"]);
    const again = watch(s, { statePath });
    expect(await again.look()).toEqual([]);
    await s.pay(1, 180);
    expect(rulesOf(await again.look())).toEqual(["emptied", "stop"]);
  });
  test("payments and stops of other policies are not its business", async () => {
    const s = await setup();
    const other = await s.deployment.sign(s.agent.address, [
      { payees: [s.shops[0]], limit: toMoney(50), period: 0, start: await chain.now(), end: 2 ** 40 - 1 },
    ]);
    await s.deployment.pay(s.agent, other, 0, s.shops[0], toMoney(50));
    const fake = { ...s.policy, grant: { ...s.policy.grant, salt: 1n, guardian: owner.address } };
    expect((await s.deployment.stop(owner, fake, "0x")).ok).toBe(true);
    await mine(); // anybody can write a stop of a policy that was never signed
    const m = watch(s);
    expect(await m.look()).toEqual([]);
    expect(m.over).toBeNull();
    expect(m.count).toBe(0);
  });
  test("a node that leaves payments out is found out", async () => {
    const s = await setup();
    const real = connectTo([url], 31337);
    const m = watch(s, { connect: async () => ({ ...(await real()), logs: async () => [] }) });
    expect(await m.look()).toEqual([]);
    await s.pay(0, 30);
    expect(rulesOf(await m.look())).toEqual([]);
    const a = await m.look();
    expect(rulesOf(a)).toEqual(["missing", "stop"]);
    expect(a[0].says).toContain("“Rent” spent €30 in this period, and the network only showed €0");
    const honest = watch(await setup());
    await honest.look();
    await honest.look();
    expect(honest.lost).toBeNull();
  });
  test("what was over long before it came is told, and is no reason to stop", async () => {
    const s = await setup();
    await s.pay(0, 2400);
    await s.pay(1, 180);
    const later = Math.floor(Date.now() / 1000) + 3 * 86400;
    const statePath = join(dir, "late.json");
    const m = watch(s, { clock: () => later, statePath });
    expect(rulesOf(await m.look())).toEqual(["emptied", "emptied"]);
    expect(m.over).toBeNull();
    const t = await setup();
    const kept = join(dir, "kept.json");
    await watch(t, { statePath: kept }).look();
    await t.pay(0, 2400);
    await t.pay(1, 180);
    const back = watch(t, { clock: () => later, statePath: kept });
    await back.look();
    expect(back.over).toBe("stopped"); // it was away when it happened, and that is another thing
  });
  test("a stop that did not work is tried again by the next one", async () => {
    const s = await setup({ gas: false });
    const statePath = join(dir, "again.json");
    await s.pay(0, 2400);
    await s.pay(1, 180);
    const m = watch(s, { statePath });
    expect(rulesOf(await m.look())).toContain("stop");
    expect(m.over).toBeNull();
    await provider.send("anvil_setBalance", [s.guardian.address, "0xde0b6b3a7640000"]);
    const n = watch(s, { statePath });
    await n.look();
    expect(n.over).toBe("stopped");
  });
  test("a name in the file cannot write to the terminal", async () => {
    const s = await setup();
    const f = JSON.parse(s.text);
    f.labels[0] = "Rent\u001b[2J\nX";
    expect(readWatchFile(JSON.stringify(f)).labels[0]).toBe("Rent [2J X");
  });
  test("what the owner does is told too", async () => {
    const s = await setup();
    const m = watch(s);
    await s.deployment.revoke(s.policy, 1);
    await s.deployment.approve(s.policy, 0, s.shops[0], toMoney(10));
    await s.deployment.revokeAll();
    await mine();
    const a = await m.look();
    expect(a.map((f) => [f.rule, f.severity])).toEqual([
      ["revoked", "low"],
      ["approved", "informational"],
      ["revoked", "medium"],
    ]);
    expect(a[0].says).toBe("Hosting");
    expect(m.over).toBe("revoked");
  });
  test("the wrong key, and files that are not one", async () => {
    const s = await setup();
    expect(() => watch(s, { key: KEY(2) })).toThrow("the guardian of this policy is");
    expect(() => watch(s, { key: null })).toThrow("--key");
    const f = JSON.parse(s.text);
    for (const bad of [
      "{",
      "null",
      "[]",
      JSON.stringify({ ...f, kind: "agent" }),
      JSON.stringify({ ...f, chainId: 1 }),
      JSON.stringify({ ...f, grant: { ...f.grant, permissions: [] } }),
      JSON.stringify({ ...f, grant: { ...f.grant, agent: "x" } }),
      JSON.stringify({
        ...f,
        grant: { ...f.grant, permissions: f.grant.permissions.map((p) => ({ ...p, limit: String(2n ** 128n) })) },
      }),
    ])
      expect(() => readWatchFile(bad)).toThrow(/watch file/);
  });
});

describe("the commands", () => {
  const taut = (args, env = {}) =>
    spawnSync(process.execPath, [cli, ...args], {
      encoding: "utf8",
      env: { ...process.env, TAUT_GUARDIAN_KEY: "", ...env },
      timeout: 60000,
    });
  test("taut key makes a key that only you can read, and never writes over one", () => {
    const f = join(dir, "g.key");
    const r = taut(["key", f]);
    expect(r.status).toBe(0);
    const key = readFileSync(f, "utf8").trim();
    expect(r.stdout).toContain(new Wallet(key).address);
    expect(r.stdout).not.toContain(key);
    expect(statSync(f).mode & 0o777).toBe(0o600);
    expect(taut(["key", f]).stderr).toContain("left as it is");
    expect(readFileSync(f, "utf8").trim()).toBe(key);
  });
  test("taut watch, from the file to the stop", async () => {
    const s = await setup();
    const f = join(dir, "w.json");
    const k = join(dir, "k.key");
    writeFileSync(f, s.text);
    writeFileSync(k, s.guardian.privateKey, { mode: 0o600 });
    await s.pay(0, 2400);
    await s.pay(1, 180);
    const r = await new Promise((done) => {
      const c = spawn(
        process.execPath,
        [cli, "watch", f, "--rpc", url, "--key", k, "--stop", "high", "--json", "--once"],
        { env: { ...process.env } },
      );
      let out = "";
      let err = "";
      c.stdout.on("data", (d) => {
        out += d;
      });
      c.stderr.on("data", (d) => {
        err += d;
      });
      c.on("close", (code) => done({ out, err, code }));
    });
    expect(r.err).toContain("the policy is stopped");
    expect(r.code).toBe(0);
    expect(
      r.out
        .trim()
        .split("\n")
        .map((l) => JSON.parse(l).finding_info.types[0]),
    ).toEqual(["emptied", "emptied", "stop"]);
    expect(r.out + r.err).not.toContain(s.guardian.privateKey.slice(2));
  });
  test("what it does not accept", async () => {
    const s = await setup();
    const f = join(dir, "x.json");
    writeFileSync(f, s.text);
    const says = (...a) => {
      const r = taut(["watch", f, "--rpc", url, "--once", ...a]);
      expect(r.status, a.join(" ")).toBe(2);
      return r.stderr;
    };
    expect(says("--stop", "high")).toContain("needs the key");
    expect(says("--stop", "sometimes")).toContain("--stop has to be");
    expect(says("--webhook", "http://siem.example/")).toContain("https");
    expect(says("--webhook", "nothing")).toContain("address");
    expect(existsSync(join(dir, "nothing"))).toBe(false);
  });
  test("taut diff", () => {
    const p = (limit) => {
      const f = join(dir, `${limit}.json`);
      writeFileSync(
        f,
        JSON.stringify({
          taut: 1,
          name: "P",
          valid_days: 90,
          permissions: [{ name: "Hosting", pays: ["alder-cloud.test"], limit, every: "week" }],
        }),
      );
      return f;
    };
    const r = taut(["diff", p(180), p(500)]);
    expect(r.status).toBe(0);
    expect(r.stdout).toContain("from €900 to €2,500");
    expect(taut(["diff", p(180), p(500), "--max-increase", "1000"]).status).toBe(1);
    expect(JSON.parse(taut(["diff", p(500), p(180), "--json"]).stdout)).toMatchObject({
      increase: -1600,
      wider: false,
      passed: true,
    });
  });
});

test("a flood of small alerts does not push a big one out", () => {
  const o = new Outbox({ url: "https://x.example", most: 3 });
  for (const [i, severity_id] of [1, 4, 3, 3, 3, 3].entries()) o.add({ i, severity_id });
  expect(o.waiting.map((e) => e.severity_id)).toEqual([1, 4, 3]);
});
