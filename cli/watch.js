// A monitor. It reads the payments of one policy from the chain, looks for what
// is not normal, tells whoever has to know, and can stop the policy by itself:
// it holds the key of the guardian, which can stop and nothing else.
import { createHmac } from "node:crypto";
import { existsSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { Wallet, getAddress, isAddress } from "ethers";
import { Deployment } from "../src/chain/deployment";
import { abis, digestOf } from "../src/chain/grant";
import { NETWORKS } from "../src/chain/networks";
import { rpcChain } from "../src/chain/rpc";
import { windowAt } from "../src/chain/loss";
import { euro } from "../src/lib/money";
import { linkOf } from "../src/lib/stop-link";
import { toOcsf } from "../src/monitor/ocsf";
import { atLeast, readRules, watcher } from "../src/monitor/rules";
import { shown } from "../src/policy/file";

const PAGE = "https://joaodiniscosta.github.io/taut/";
const friendly = (m) => Object.assign(new Error(m), { friendly: true });
const events = abis.LimitManager;
const topic = (name) => events.getEvent(name).topicHash;
const word = (a) => `0x${a.slice(2).toLowerCase().padStart(64, "0")}`;

/** The file that the app saves for a monitor. Nothing in it is secret. The policy is worked out again from its terms; the names, the labels and the first block are taken as they are, so whoever can write the file can rename a payee. */
export function readWatchFile(text) {
  let f;
  try {
    f = JSON.parse(text);
  } catch {
    throw friendly("The watch file is not JSON.");
  }
  try {
    if (f.taut !== 1 || f.kind !== "watch" || !NETWORKS[f.chainId]) throw new Error();
    const number = (v) => {
      const n = BigInt(v);
      if (n < 0n) throw new Error();
      return n;
    };
    const address = (a) => {
      if (!isAddress(a)) throw new Error();
      return getAddress(a);
    };
    const g = f.grant;
    const grant = {
      account: address(g.account),
      agent: address(g.agent),
      guardian: address(g.guardian),
      epoch: number(g.epoch),
      salt: number(g.salt),
      permissions: g.permissions.map((p) => ({
        token: address(p.token),
        payees: p.payees.map(address),
        anyone: p.anyone === true,
        limit: number(p.limit),
        perPayment: number(p.perPayment),
        approvalAfter: number(p.approvalAfter),
        period: Number(p.period),
        start: Number(p.start),
        end: Number(p.end),
      })),
    };
    if (!grant.permissions.length) throw new Error();
    return {
      chainId: f.chainId,
      manager: address(f.manager),
      grant,
      digest: digestOf(f.chainId, address(f.manager), grant),
      labels: grant.permissions.map((_, i) => shown(f.labels?.[i] ?? `Permission ${i + 1}`)),
      signed: /^0x[0-9a-f]{130}$/i.test(f.signed ?? "") ? f.signed : undefined,
      names: new Map((f.names ?? []).map(([a, n]) => [address(a), shown(n)])),
      from: Math.max(0, Number(f.block) || 0),
    };
  } catch {
    throw friendly("That is not a watch file. Save one in the app, under Connect, after signing on a test network.");
  }
}

/** Sends alerts out, in order, and keeps those that could not be sent. A SIEM that is down never keeps the monitor from stopping an agent. */
export class Outbox {
  constructor({ url, auth, secret, fetch: go = fetch, most = 1000 }) {
    Object.assign(this, { url, auth, secret, go, most, waiting: [], busy: false, failed: 0 });
  }
  /** When there are too many, the least serious goes first. A thief could make a thousand small alerts to push out a big one. */
  add(event) {
    if (!this.url) return;
    this.waiting.push(event);
    if (this.waiting.length > this.most) {
      const least = Math.min(...this.waiting.slice(1).map((e) => e.severity_id));
      this.waiting.splice(
        this.waiting.findIndex((e, i) => i > 0 && e.severity_id === least),
        1,
      );
    } // the first may be on its way
  }
  async flush() {
    if (this.busy) return;
    this.busy = true;
    try {
      while (this.waiting.length) {
        const body = JSON.stringify(this.waiting[0]);
        const stamp = String(Math.floor(Date.now() / 1000));
        const r = await this.go(this.url, {
          method: "POST",
          body,
          redirect: "error",
          signal: AbortSignal.timeout(10_000),
          headers: {
            "content-type": "application/json",
            ...(this.auth ? { authorization: this.auth } : {}),
            ...(this.secret
              ? {
                  "taut-timestamp": stamp,
                  "taut-signature": `sha256=${createHmac("sha256", this.secret).update(`${stamp}.${body}`).digest("hex")}`,
                }
              : {}),
          },
        });
        if (!r.ok) throw new Error(`it answered ${r.status}`);
        this.waiting.shift();
        this.failed = 0;
      }
    } catch (error) {
      this.failed += 1;
      if (this.failed === 1 || this.failed % 20 === 0)
        console.error(`taut: the webhook did not take an alert (${error.message}). ${this.waiting.length} waiting.`);
    } finally {
      this.busy = false;
    }
  }
}

export class Monitor {
  /**
   * `connect` opens a connection to the network; it is called again when one breaks. `witnesses`, { url, open },
   * are other nodes, of other people. They only answer what the contract keeps, and what one
   * node says about the end of the policy, or about what was spent, has to be what the others say.
   */
  constructor({
    file,
    connect,
    witnesses = [],
    patience = 2000,
    key,
    rules,
    stopAt = null,
    outbox = new Outbox({}),
    version = "1",
    tell = () => {},
    statePath,
    page = PAGE,
    blindAfter = 300,
    staleAfter = file.chainId === 31337 ? Infinity : 300, // a local network only makes a block when something happens
    delay = 1,
    clock = () => Math.floor(Date.now() / 1000),
  }) {
    Object.assign(this, {
      file,
      connect,
      patience,
      others: witnesses.map(({ url, open }) => ({ url, open, chain: null, gap: null, seen: clock() })),
      unsure: 0,
      alone: false,
      stopAt,
      outbox,
      version,
      tell,
      statePath,
      page,
      blindAfter,
      staleAfter,
      delay,
      clock,
      rules: readRules(rules ?? {}),
      count: 0,
      told: new Set(),
      cause: null,
      born: null,
      at: file.from,
      over: null,
      seen: clock(),
      blind: false,
      chain: null,
      gap: null,
      lost: null,
    });
    this.guardian = key ? new Wallet(key) : null;
    this.about = {
      chainId: file.chainId,
      network: NETWORKS[file.chainId].name,
      account: file.grant.account,
      digest: file.digest,
      agent: file.grant.agent,
    };
    if (this.guardian && this.guardian.address !== file.grant.guardian)
      throw friendly(
        `The key is of ${this.guardian.address}, and the guardian of this policy is ${file.grant.guardian}.`,
      );
    if (stopAt && !this.guardian)
      throw friendly(
        "To stop the agent, the monitor needs the key of the guardian: --key <file>, or TAUT_GUARDIAN_KEY.",
      );
    if (statePath && existsSync(statePath)) {
      const s = JSON.parse(readFileSync(statePath, "utf8"));
      if (s.policy === file.digest)
        Object.assign(this, { at: s.at, told: new Set(s.told), count: s.count, cause: s.cause, memory: s.memory });
    }
    this.born = this.memory ? 0 : clock();
    this.watcher = watcher({
      permissions: file.grant.permissions,
      labels: file.labels,
      nameOf: this.nameOf,
      rules: this.rules,
      memory: this.memory,
    });
  }
  nameOf = (a) => this.file.names.get(a) ?? a;
  #save() {
    if (!this.statePath) return;
    const next = `${this.statePath}.new`;
    writeFileSync(
      next,
      JSON.stringify({
        policy: this.file.digest,
        at: this.at,
        told: [...this.told].slice(-5000),
        count: this.count,
        cause: this.cause,
        memory: this.watcher.memory(),
      }),
    );
    renameSync(next, this.statePath);
  }
  #tell(finding) {
    if (this.told.has(finding.uid)) return false;
    this.told.add(finding.uid);
    const event = toOcsf(finding, this.about, { version: this.version });
    this.outbox.add(event);
    this.tell(finding, event);
    return true;
  }

  /** The first thing serious enough to stop for. What was over a day before a new monitor came is told, and is no reason to stop now. */
  #blame(f) {
    if (this.stopAt && atLeast(f.severity, this.stopAt) && f.time >= this.born - 86400)
      this.cause ??= { uid: f.uid, says: f.says };
  }

  /** Every log of this policy between two blocks. Public nodes only give a few at a time, so it asks for less when they refuse. */
  async #logs(from, to) {
    const topics = [
      [
        topic("Paid"),
        topic("Stopped"),
        topic("PaymentApproved"),
        topic("Revoked"),
        topic("Restored"),
        topic("EverythingRevoked"),
      ],
      word(this.file.grant.account),
    ];
    const out = [];
    let step = 2000;
    for (let a = from; a <= to;) {
      const b = Math.min(to, a + step - 1);
      try {
        out.push(...(await this.chain.logs({ address: this.file.manager, topics, fromBlock: a, toBlock: b })));
        a = b + 1;
      } catch (error) {
        if (step === 1) throw error;
        step = Math.max(1, step >> 2);
      }
    }
    return out;
  }

  /** Whether the policy is really over. One log is not enough to stop watching: the contract is asked too. */
  async #ended(logs) {
    if (!logs.some((l) => l.topics[0] === topic("Stopped") || l.topics[0] === topic("EverythingRevoked"))) return false;
    return (await this.#endedOn(this.chain))
      ? (await this.#witnesses((c) => this.#endedOn(c))).every((x) => x.says) || "disputed"
      : false;
  }
  async #endedOn(chain) {
    const { manager, grant, digest } = this.file;
    const deployment = new Deployment(chain, null, { manager, account: grant.account });
    return (
      (await deployment.read("LimitManager", manager, "stopped", [grant.account, digest])) ||
      (await deployment.read("LimitManager", manager, "epochs", [grant.account])) !== grant.epoch
    );
  }
  /** A node that stands still answers everything, and nothing that it says is news. It counts as one that does not answer. */
  async #fresh(chain) {
    const late = this.clock() - (await chain.now());
    if (late >= this.staleAfter)
      throw friendly(
        `The node is ${Math.round(late / 60)} minutes behind, or the clock of this computer is ahead. Try another node with --rpc.`,
      );
  }
  #rest() {
    return this.others.filter((o) => o.url !== this.chain?.url);
  }
  /** Asks every other node the same. One that does not answer is left out this time. */
  async #witnesses(ask) {
    const out = [];
    await Promise.all(
      this.#rest().map(async (o) => {
        try {
          o.chain ??= await o.open();
          await this.#fresh(o.chain);
          const says = await ask(o.chain, o);
          o.seen = this.clock();
          out.push({ o, says });
        } catch {
          try {
            o.chain?.close();
          } catch {
            /* it was gone already */
          }
          o.chain = null;
        }
      }),
    );
    return out;
  }

  /** A node can answer and still leave things out. The contract keeps the sum of each period, so the two have to agree. */
  async #missing() {
    const mine = await this.#gaps(this.chain, this);
    const theirs = await this.#witnesses((c, o) => this.#gaps(c, o));
    const found = [mine, ...theirs.map((x) => x.says)];
    this.lost = found.find((x) => x) ?? null;
    return this.lost;
  }
  async #gaps(chain, source) {
    const { grant, labels } = this.file;
    const now = await chain.now();
    const deployment = new Deployment(chain, null, { manager: this.file.manager, account: grant.account });
    const states = await deployment.statesOf({ grant, digest: this.file.digest });
    const gaps = grant.permissions.flatMap((p, i) => {
      // The last period in which something was paid, even if it is over: what was hidden just before its end counts too.
      const w = states[i].window;
      if (!w || w < this.watcher.lastWindow(i)) return []; // a node that is a little behind
      const seen = this.watcher.spentIn(i, w);
      return states[i].spent > seen
        ? [
            {
              i,
              w,
              says: `“${labels[i]}” spent ${euro(states[i].spent)} in ${w === windowAt(p, now) ? "this period" : "a period that is over"}, and the network only showed ${euro(seen)} of it.`,
            },
          ]
        : [];
    });
    const key = gaps.map((g) => g.says).join(" ");
    const same = key && source.gap === key;
    source.gap = key; // a payment of this very moment is seen on the next look
    return same
      ? {
          uid: `missing:${gaps.map((g) => `${g.i}.${g.w}`).join("-")}`,
          rule: "missing",
          severity: "high",
          time: now,
          title: "There are payments that the monitor cannot see",
          says: `${key} The node may be behind, or hide something. Try another one with --rpc.`,
        }
      : null;
  }

  /** One look at the chain. Answers with what is new. */
  async look() {
    this.chain ??= await this.connect();
    await this.#fresh(this.chain);
    const fresh = [];
    const add = (f) => {
      if (this.#tell(f)) fresh.push(f);
    };
    const head = (await this.chain.height()) - this.delay; // the last block can still be replaced
    if (head >= this.at) {
      // Everything is fetched before anything is judged, so that a connection that breaks half-way leaves nothing counted twice.
      const logs = await this.#logs(this.at, head);
      const times = new Map();
      for (const { blockNumber: n } of logs) if (!times.has(n)) times.set(n, await this.chain.timeOf(n));
      let ended = await this.#ended(logs);
      // Another node may only be a block behind, so nothing is decided until it says the same a second time.
      // A node that was caught once does not get that time again, or it could hold everything up for ever.
      if (ended === "disputed") {
        this.unsure += 1;
        if (this.unsure < 3) return fresh;
        ended = false;
      } else if (this.unsure < 3) this.unsure = 0;
      for (const log of logs) {
        const e = events.parseLog(log);
        if (e.name !== "EverythingRevoked" && e.args.policy !== this.file.digest) continue; // other policies of the same account, or made-up ones
        const time = times.get(log.blockNumber);
        const id = `${log.transactionHash}-${log.index}`;
        const base = { uid: `${e.name}:${id}`, time, data: { transaction: log.transactionHash } };
        if (e.name === "Paid") {
          this.count += 1;
          for (const f of this.watcher.see({
            id,
            time,
            index: Number(e.args.index),
            payee: e.args.payee,
            amount: e.args.amount,
            hash: log.transactionHash,
          })) {
            add({ ...f, payment: { ...f.payment, to: this.file.names.get(f.payment.payee) ?? null } });
            this.#blame(f);
          }
        } else if (e.name === "PaymentApproved")
          add({
            ...base,
            rule: "approved",
            severity: "informational",
            title: "The owner approved a payment",
            says: `${euro(e.args.amount)} to ${this.nameOf(e.args.payee)}, under “${this.file.labels[Number(e.args.index)]}”.`,
          });
        else if (
          (e.name === "Stopped" || (e.name === "EverythingRevoked" && e.args.epoch > this.file.grant.epoch)) &&
          !ended
        )
          add({
            ...base,
            uid: `forged:${id}`,
            rule: "forged",
            severity: "high",
            title: "A node says that the policy ended, and the contract says that it did not",
            says: "The monitor goes on watching. That node may be hiding something. Try another one with --rpc.",
          });
        else if (e.name === "Stopped") {
          this.over ??= "stopped";
          add({
            ...base,
            rule: "stopped",
            severity: "high",
            activity: "close",
            title: "The policy was stopped",
            says: "The agent cannot pay anything more with this policy. It cannot be undone.",
          });
        } else if (e.name === "EverythingRevoked") {
          if (e.args.epoch > this.file.grant.epoch) {
            this.over ??= "revoked";
            add({
              ...base,
              rule: "revoked",
              severity: "medium",
              activity: "close",
              title: "The owner revoked every policy",
              says: "The agent cannot pay anything more with this policy.",
            });
          }
        } else
          add({
            ...base,
            rule: e.name.toLowerCase(),
            severity: "low",
            title: e.name === "Revoked" ? "The owner revoked a permission" : "The owner restored a permission",
            says:
              this.file.labels.filter((_, i) => e.args.which & (1n << BigInt(i))).join(", ") || "None of this policy",
          });
      }
      this.at = head + 1;
    }
    if (
      this.unsure >= 3 &&
      !this.over &&
      (await this.#endedOn(this.chain)) &&
      (await this.#witnesses((c) => this.#endedOn(c))).every((x) => x.says)
    ) {
      this.over = "over";
      add({
        uid: `over:${this.file.digest}`,
        rule: "stopped",
        severity: "medium",
        activity: "close",
        time: await this.chain.now(),
        title: "The policy is over",
        says: "Every node says so now.",
      });
    }
    const lost = this.over ? null : await this.#missing();
    if (lost) {
      add(lost);
      this.#blame(lost);
    }
    // Stopping comes before telling: a webhook can be slow, a thief is not. Until it is done, it is tried on every look.
    if (this.stopAt && this.cause && !this.over) await this.#stop(this.cause, add);
    if (this.others.length && !this.over) {
      // with one node left nobody can say that it lies
      const alone = this.#rest().every((o) => this.clock() - o.seen >= this.blindAfter);
      if (alone && !this.alone)
        add({
          uid: `alone:${this.clock()}`,
          rule: "alone",
          severity: "medium",
          time: this.clock(),
          title: "Only one node is answering",
          says: "The monitor goes on, but nobody can say whether that node tells the truth. Add another one with --rpc.",
        });
      this.alone = alone;
    }
    this.seen = this.clock();
    if (this.blind) {
      this.blind = false;
      add({
        uid: `sight:${this.seen}`,
        rule: "blind",
        severity: "informational",
        activity: "close",
        time: this.seen,
        title: "The monitor can see the network again",
        says: "It is looking at every payment made in the meantime.",
      });
    }
    this.#save();
    return fresh;
  }

  async #stop(cause, add) {
    const deployment = new Deployment(this.chain, null, {
      manager: this.file.manager,
      account: this.file.grant.account,
    });
    const policy = { grant: this.file.grant, digest: this.file.digest };
    const { account } = this.file.grant;
    const isStopped = (c) =>
      new Deployment(c, null, { manager: this.file.manager, account }).read(
        "LimitManager",
        this.file.manager,
        "stopped",
        [account, policy.digest],
      );
    if ((await isStopped(this.chain)) && (await this.#witnesses(isStopped)).every((x) => x.says)) {
      this.over = "stopped";
      return;
    }
    const signature = await deployment.signStop(this.guardian, policy);
    const time = await this.chain.now();
    try {
      let r = null;
      let trouble = null;
      try {
        r = await deployment.stop(this.guardian, policy, signature);
        if (!r.ok) throw new Error(r.reason?.name ?? "the transaction failed");
      } catch (error) {
        trouble = error;
      }
      // A node could take the order, say that it is done and keep it. The others have to see it, and get the order too if they do not.
      for (let i = 0; i < 3; i++) {
        const not = (await this.#witnesses(isStopped)).filter((x) => !x.says);
        if (!not.length) break;
        if (i < 2 && !trouble) {
          await new Promise((ready) => {
            setTimeout(ready, this.patience);
          });
          continue;
        }
        for (const { o } of not) {
          try {
            const again = await new Deployment(o.chain, null, { manager: this.file.manager, account }).stop(
              this.guardian,
              policy,
              signature,
            );
            if (again.ok) {
              r = again;
              trouble = null;
            }
          } catch (error) {
            trouble ??= error;
          }
        }
      }
      if (trouble) throw trouble;
      if ((await this.#witnesses(isStopped)).some((x) => !x.says)) throw new Error("another node does not see it");
      this.over = "stopped";
      add({
        uid: `stop:${policy.digest}`,
        rule: "stop",
        severity: "high",
        activity: "update",
        time: r.time,
        title: "The monitor stopped the agent",
        says: `Because of this: ${cause.says}`,
        data: { transaction: r.hash, because: cause.uid },
      });
    } catch (error) {
      // Without gas of its own the order is still good: anybody can bring it, with this link.
      const link = linkOf(
        {
          chainId: this.file.chainId,
          manager: this.file.manager,
          grant: this.file.grant,
          signature,
          signed: this.file.signed,
        },
        this.page,
      );
      add({
        uid: `unstopped:${policy.digest}`,
        rule: "stop",
        severity: "critical",
        activity: "update",
        time,
        title: "The agent has to be stopped by hand",
        says: `The monitor signed the order, but could not bring it to the network${/insufficient funds/i.test(error.message) ? ", because the guardian has no ether for the fee" : ""}. Open the link and bring it: ${cause.says}`,
        data: { stop_link: link, because: cause.uid },
      });
    }
  }

  #close() {
    for (const c of [this.chain, ...this.others.map((o) => o.chain)]) {
      try {
        c?.close();
      } catch {
        /* it was gone already */
      }
    }
  }

  /** The same, for ever. Not seeing is also something to tell: a thief may start by cutting the line. */
  async run({ every = 12, heartbeat = 0, once = false, signal } = {}) {
    let beat = 0;
    for (;;) {
      try {
        await this.look();
      } catch (error) {
        if (once) throw error;
        try {
          this.chain?.close();
        } catch {
          /* it was gone already */
        }
        this.chain = null;
        const gone = this.clock() - this.seen;
        if (gone >= this.blindAfter && !this.blind) {
          this.blind = true;
          this.#tell({
            uid: `blind:${this.seen}`,
            rule: "blind",
            severity: "high",
            time: this.clock(),
            title: "The monitor cannot see the network",
            says: `Nothing was seen for ${Math.round(gone / 60)} minutes. The limits of the contract still hold.`,
          });
        }
      }
      if (heartbeat && this.clock() - beat >= heartbeat * 60) {
        beat = this.clock();
        this.#tell({
          uid: `heartbeat:${beat}`,
          rule: "heartbeat",
          severity: "informational",
          time: beat,
          title: "The monitor is running",
          says: `Up to block ${this.at - 1}, ${this.count} payments.`,
        });
      }
      const sent = this.outbox.flush();
      if (once || this.over) {
        await sent;
        for (let i = 0; i < 5 && this.outbox.waiting.length; i++) {
          await new Promise((r) => {
            setTimeout(r, 1000 * 2 ** i);
          });
          await this.outbox.flush();
        }
        this.#close();
        return this.over;
      }
      await new Promise((r) => {
        const t = setTimeout(r, every * 1000);
        signal?.addEventListener(
          "abort",
          () => {
            clearTimeout(t);
            r();
          },
          { once: true },
        );
      });
      if (signal?.aborted) {
        this.#close();
        return this.over;
      }
    }
  }
}

/** Tries each address in turn until one answers. */
export const connectTo = (urls, chainId, timeout) => {
  let n = 0;
  return async () => {
    let last;
    for (let i = 0; i < urls.length; i++) {
      const url = urls[n++ % urls.length];
      try {
        return await rpcChain(url, chainId, { timeout });
      } catch (error) {
        last = error;
      }
    }
    throw last;
  };
};
