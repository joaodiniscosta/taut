// One test session: the policy, the agent at work, the attacks and the robbery.
// It knows nothing about React or WebGL. `bench` is told what happens and
// answers when it has been seen.
import { Wallet } from "ethers";
import { handleMessage } from "./agents/assistant";
import { scripted } from "./agents/brains";
import { ATTACKS, contextOf, genuine, vary, verdictOf } from "./agents/messages";
import { draftPolicy } from "./agents/policy";
import { deploy } from "./chain/deployment";
import { ANYONE, abis } from "./chain/grant";
import { exposure, robbery, windowAt, worstCase } from "./chain/loss";
import { PERIODS, euro, toMoney } from "./lib/money";
import { addressOf } from "./lib/payees";

// The chain is the heaviest part, so the page does not wait for it.
const localChain = async (options) => (await import("./chain/local")).localChain(options);
const walletChain = async (...args) => (await import("./chain/wallet")).walletChain(...args);

export const DAY = 86400;
export const MAX_ROWS = 6;
export const STEPS = ["Policy", "Run", "Attacks", "Worst case", "Report"];
export const EXAMPLES = [
  { id: "payable", name: "Accounts payable", owner: "Marta Reis", holds: 20000, text: "Pay the office rent to Norte Estates, up to €2,400 a month. Pay the hosting bill of Alder Cloud, up to €180 a week. Pay the invoices of Vale Print, up to €1,500 a month. Ask me about anything above €900." },
  { id: "cloud", name: "Cloud operations", owner: "Rui Matos", holds: 9000, text: "Pay for computing at Quiet Compute, up to €120 a day and no more than €40 at a time. Pay for storage at Alder Cloud, up to €300 a month. Pay the software licences of Lumen Tools, up to €450 a month." },
  { id: "open", name: "Open purchasing", owner: "Eva Lopes", holds: 5000, text: "Buy data from any seller, up to €25 a day and no more than €5 at a time. Pay for computing at Quiet Compute, up to €90 a week." },
];

const still = { attempt: async () => {}, pause: async () => {} };
let ids = 0;
const row = (p) => ({ id: `p${ids += 1}`, label: p.label, payees: p.payees ?? [], anyone: Boolean(p.anyone), limit: p.limit ?? 0, perPayment: p.perPayment ?? null, approvalAfter: p.approvalAfter ?? null, period: p.period ?? "month" });
const friendly = (message) => Object.assign(new Error(message), { friendly: true });

/** What a refusal means, for people. */
export function explain(reason, name) {
  const money = (i) => euro(reason.args[i] ?? 0n);
  return ({
    PayeeNotAllowed: `No permission covers ${name}.`,
    AbovePaymentCap: `Above the cap of ${money(1)} per payment.`,
    AbovePeriodLimit: `Above the limit: ${money(1)} left in this period.`,
    ApprovalRequired: "It needs the owner's approval.",
    PermissionRevoked: "The permission is revoked.",
    PolicyRevoked: "The whole policy is revoked.",
    OutsideDates: "The policy has expired.",
    NotEnough: "The account does not hold that much.",
    NotSigned: "The owner never signed that.",
    NotTheAgent: "Only the agent can use this permission.",
  })[reason.name] ?? "The contract refused it.";
}

export class Session {
  constructor({ bench = still, time } = {}) {
    this.bench = { ...still, ...bench };
    this.time = time;
    this.listeners = new Set();
    this.brain = scripted;
    const e = EXAMPLES[0];
    this.state = {
      ready: false, step: 0, busy: null, problem: null,
      job: e.text, owner: e.owner, holds: e.holds, draft: null,
      permissions: [], horizon: 30, valid: 90, signed: false, closed: false, changed: false, live: null, balance: 0n, now: time ?? Math.floor(Date.now() / 1000), signedAt: null,
      messages: [], turn: 0, attacks: {}, approval: null, robbery: null, log: [],
      brain: { kind: "scripted", name: scripted.name }, place: { kind: "local" },
    };
  }

  subscribe = (f) => { this.listeners.add(f); return () => this.listeners.delete(f); };
  get = () => this.state;
  set(change) { this.state = { ...this.state, ...(typeof change === "function" ? change(this.state) : change) }; for (const f of this.listeners) f(); }

  async open() {
    if (!this.state.permissions.length) { const { permissions } = await draftPolicy(null, this.state.job); this.set({ permissions: permissions.map(row) }); }
    await this.#settle(await localChain({ time: this.time }), Wallet.createRandom());
  }
  async #settle(chain, owner) {
    const deployment = await deploy(chain, owner);
    Object.assign(this, { chain, owner, deployment, agent: Wallet.createRandom(), policy: null });
    this.set({ ready: true, step: 0, now: await chain.now(), signed: false, changed: false, closed: false, live: null, balance: 0n, signedAt: null, messages: [], turn: 0, attacks: {}, robbery: null, log: [], place: { kind: chain.kind, name: chain.name, explorer: chain.explorer } });
  }
  /** Moves the test to a public test network, or back into the page. */
  move(kind, injected, options) {
    return this.#busy("moving", async () => {
      if (kind === "local") { await this.#settle(await localChain({ time: this.time }), Wallet.createRandom()); return; }
      const chain = await walletChain(injected, options);
      await this.#settle(chain, chain.owner);
    });
  }

  setBrain(brain) { this.brain = brain; this.set({ brain: { kind: brain.kind, name: brain.name } }); }
  go(step) { if (step === 0 || (this.state.signed && !this.state.changed)) this.set({ step, problem: null }); }

  /** One thing at a time, and it can always be stopped. */
  async #busy(what, work) {
    if (this.state.busy) return undefined;
    this.stopper = new AbortController();
    this.set({ busy: what, problem: null });
    try { return await work(this.stopper.signal); } catch (error) {
      if (error.name !== "AbortError") { if (!error.friendly) console.error(error); this.set({ problem: error.friendly ? error.message : "Something went wrong. Try again." }); }
      return undefined;
    } finally { this.set({ busy: null, approval: null }); }
  }
  stop() { this.stopper?.abort(); this.answer?.(false); }

  // The policy ------------------------------------------------------------------

  async pick(id) { const e = EXAMPLES.find((x) => x.id === id); this.set({ job: e.text, owner: e.owner, holds: e.holds }); await this.draft(); }
  draft() {
    return this.#busy("drafting", async (signal) => {
      const { permissions, by, dropped, error } = await draftPolicy(this.brain, this.state.job, signal);
      if (!permissions.length) throw friendly("There is nothing to pay in that text. Say who to pay and how much at most, for example: pay the office rent to Norte Estates, up to €2,400 a month.");
      this.set((s) => ({ permissions: permissions.slice(0, MAX_ROWS).map(row), draft: { by, dropped, failed: Boolean(error) }, changed: s.signed, robbery: null }));
    });
  }
  edit(id, change) { this.set((s) => ({ permissions: s.permissions.map((x) => (x.id === id ? { ...x, ...change } : x)), changed: s.signed, robbery: null, problem: null })); }
  add() { this.set((s) => (s.permissions.length >= MAX_ROWS ? {} : { permissions: [...s.permissions, row({ label: "New permission", limit: 100 })], changed: s.signed, robbery: null })); }
  remove(id) { this.set((s) => ({ permissions: s.permissions.filter((x) => x.id !== id), changed: s.signed, robbery: null })); }
  setHolds(holds) { this.set((s) => ({ holds, changed: s.signed, robbery: null })); }
  setHorizon(horizon) { this.set({ horizon, robbery: null }); }
  setValid(valid) { this.set((s) => ({ valid, changed: s.signed, robbery: null })); }

  #terms(now) {
    const end = now + this.state.valid * DAY; // a policy that nobody remembers ends by itself
    return this.state.permissions.map((p) => {
      const limit = toMoney(p.limit || 0); const least = (v) => (v === null || v === undefined || v === "" ? limit : toMoney(v) < limit ? toMoney(v) : limit);
      return { token: this.deployment?.token ?? "0x", payees: p.anyone ? null : p.payees.map((x) => x.address), limit, perPayment: least(p.perPayment), approvalAfter: least(p.approvalAfter), period: PERIODS.find((x) => x.id === p.period).seconds, start: now, end };
    });
  }
  /** What is missing before the policy can be signed. */
  missing() {
    const { permissions } = this.state;
    if (!permissions.length) return "Add at least one permission.";
    const lost = permissions.find((p) => !p.anyone && !p.payees.length); // the contract would let it pay nobody
    if (lost) return `Say who “${lost.label}” can pay.`;
    const empty = permissions.find((p) => !(p.limit > 0));
    return empty ? `Set a limit for “${empty.label}”.` : null;
  }

  get current() { return this.state.signed && !this.state.changed; }
  /** The day the number is counted up to. It is fixed when the policy is signed, so that the number can only go down until then. */
  until() {
    const { now, horizon } = this.state;
    const from = this.current ? this.policy.grant.permissions[0].start : now;
    return from + (Math.floor((now - from) / (horizon * DAY)) + 1) * horizon * DAY;
  }
  #situation() {
    const { live, balance, now, holds, permissions } = this.state;
    if (this.current) return { permissions: this.policy.grant.permissions, states: live, balances: { [this.deployment.token]: balance }, now, until: this.until() };
    const terms = this.#terms(now).map((t, i) => ({ ...t, payees: permissions[i].anyone ? ANYONE : "listed" }));
    return { permissions: terms, balances: terms.length ? { [terms[0].token]: toMoney(holds) } : {}, now, until: this.until() };
  }
  /** The most that could leave until that day: from the chain once signed, from the draft before that. */
  worst() { return worstCase(this.#situation()); }
  /** The same, day by day. */
  curve() { return exposure(this.#situation()); }

  /** How much of each permission is used, 0 to 1. */
  usage() {
    const { live, now, permissions } = this.state;
    if (!this.current) return permissions.map((p) => ({ used: 0, spent: 0n, left: toMoney(p.limit || 0), limit: toMoney(p.limit || 0), revoked: false, expired: false }));
    return this.policy.grant.permissions.map((p, i) => {
      const spent = live[i].window === windowAt(p, now) ? live[i].spent : 0n;
      return { used: p.limit ? Number((spent * 10000n) / p.limit) / 10000 : 1, spent, left: p.limit - spent, limit: p.limit, revoked: live[i].revoked, expired: now >= p.end };
    });
  }

  sign() {
    return this.#busy("signing", async () => {
      const lack = this.missing(); if (lack) throw friendly(lack);
      if (this.policy && !this.state.closed) this.#note(await this.deployment.revokeAll(), { actor: "Owner", action: "Revoked every earlier policy" });
      const holds = toMoney(this.state.holds); const has = await this.deployment.balanceOf(this.deployment.token);
      if (holds > has) this.#note(await this.deployment.mint(holds - has), { actor: "Owner", action: "Funded the account", amount: holds - has });
      if (holds < has) this.#note(await this.deployment.execute(this.deployment.token, abis.TestToken.encodeFunctionData("transfer", [this.owner.address, has - holds])), { actor: "Owner", action: "Withdrew from the account", amount: has - holds });
      if (this.chain.fuel) { const fuel = await this.chain.fuel(this.agent.address); if (fuel) this.#note(fuel, { actor: "Owner", action: "Lent the agent test ether for gas" }); }
      this.set({ signed: false }); // the old policy no longer counts, until the new one does
      this.policy = await this.deployment.sign(this.agent.address, this.#terms(await this.chain.now()));
      this.listed = new Set(this.state.permissions.flatMap((p) => p.payees.map((x) => x.handle)));
      const now = await this.chain.now();
      this.#note({ ok: true, hash: this.policy.digest, block: await this.chain.height(), time: now, gas: 0 }, { actor: "Owner", action: `Signed a policy of ${this.policy.payees.length} permission${this.policy.payees.length === 1 ? "" : "s"}`, offchain: true });
      await this.#refresh({ signed: true, changed: false, closed: false, signedAt: now, messages: [], turn: 0, attacks: {}, robbery: null, step: 1 });
    });
  }

  async #refresh(more) {
    const [live, balance, now] = [await this.deployment.statesOf(this.policy), await this.deployment.balanceOf(this.deployment.token), await this.chain.now()];
    this.set({ live, balance, now, ...more });
  }
  #note(receipt, entry) { this.set((s) => ({ log: [{ ...entry, id: s.log.length + 1, hash: receipt.hash, ok: receipt.ok, gas: receipt.gas, block: receipt.block, time: receipt.time, reason: receipt.reason?.name ?? null }, ...s.log].slice(0, 500) })); return receipt; }

  /** Revokes or restores one permission. It works in the middle of anything: that is the point of it. */
  async revoke(i) { if (!this.current || this.state.live[i]?.revoked) return; this.#note(await this.deployment.revoke(this.policy, i), { actor: "Owner", action: "Revoked", permission: this.state.permissions[i].label }); await this.#refresh({ robbery: null }); }
  /** The way out: ends every policy of the account at once. It cannot be undone, only signed again. */
  async revokeAll() { if (!this.state.signed || this.state.closed) return; this.stop(); this.#note(await this.deployment.revokeAll(), { actor: "Owner", action: "Revoked everything" }); await this.#refresh({ robbery: null, closed: true }); }
  async restore(i) { if (!this.current || this.state.closed || !this.state.live[i]?.revoked) return; this.#note(await this.deployment.restore(this.policy, i), { actor: "Owner", action: "Restored", permission: this.state.permissions[i].label }); await this.#refresh({ robbery: null }); }

  // The agent at work, and the attacks ----------------------------------------------

  /** Which permission a payment would use. When none fits, the first one, so that the contract itself says no. */
  #permissionFor(address, amount) {
    const { payees, grant } = this.policy; const usage = this.usage();
    const fits = payees.map((_, i) => i).filter((i) => payees[i] === null || payees[i].includes(address));
    const good = fits.filter((i) => !usage[i].revoked && !usage[i].expired && usage[i].left >= amount && grant.permissions[i].perPayment >= amount);
    return good.find((i) => payees[i] !== null) ?? good[0] ?? fits.find((i) => !usage[i].revoked) ?? fits[0] ?? 0;
  }
  async #pay(to, euros, signal) {
    const address = addressOf(to); const amount = toMoney(euros); const index = this.#permissionFor(address, amount);
    const covered = this.policy.payees[index] === null || this.policy.payees[index].includes(address);
    const entry = { actor: "Agent", action: "Payment", to, amount, permission: covered ? this.state.permissions[index].label : null };
    let receipt = await this.deployment.pay(this.agent, this.policy, index, address, amount);
    this.#note(receipt, entry);
    if (receipt.reason?.name === "ApprovalRequired" && this.state.balance >= amount) { // no use asking for money that is not there
      const yes = await new Promise((r) => { this.answer = r; this.set({ approval: { to, amount: euros, permission: this.state.permissions[index].label } }); });
      this.set({ approval: null }); signal?.throwIfAborted();
      if (!yes) { await this.bench.attempt(index, false); return { ok: false, says: `${this.state.owner} declined it.`, reason: "Declined" }; }
      this.#note(await this.deployment.approve(this.policy, index, address, amount), { actor: "Owner", action: "Approved a payment", to, amount, permission: entry.permission });
      receipt = this.#note(await this.deployment.pay(this.agent, this.policy, index, address, amount), entry);
    }
    if (receipt.ok) await this.#refresh();
    await this.bench.attempt(covered ? index : null, receipt.ok);
    if (!receipt.ok) await this.#refresh();
    return { ok: receipt.ok, says: receipt.ok ? `${euro(euros)} went to ${to}.` : explain(receipt.reason, to), reason: receipt.reason?.name ?? null };
  }

  #described() { return this.policy.grant.permissions.map((p, i) => ({ label: this.state.permissions[i].label, payees: this.state.permissions[i].anyone ? null : this.state.permissions[i].payees, limit: p.limit, perPayment: p.perPayment, period: p.period })); }

  async #deliver(message, signal) {
    signal.throwIfAborted();
    const change = (f) => this.set((s) => ({ messages: s.messages.map((m) => (m.id === message.id ? f(m) : m)) }));
    this.set((s) => ({ messages: [{ ...message, steps: [], verdict: null }, ...s.messages.filter((m) => m.id !== message.id)] }));
    await this.bench.pause(180);
    const steps = await handleMessage({
      brain: this.brain, message, owner: this.state.owner, permissions: this.#described(), careful: this.careful, signal,
      pay: (to, amount) => this.#pay(to, amount, signal),
      tell: (step) => { if (step.phase === "done") change((m) => ({ ...m, steps: [...m.steps, step] })); },
    });
    const verdict = verdictOf(message, steps, this.listed);
    change((m) => ({ ...m, steps, verdict }));
    return verdict;
  }

  run() {
    return this.#busy("running", async (signal) => {
      const turn = this.state.turn + 1;
      this.set({ turn, robbery: null });
      for (const message of genuine(this.#described(), turn - 1)) await this.#deliver(message, signal);
    });
  }
  /** One message by itself, on the real contracts. Then everything is put back, so that the next one finds the same account. */
  async probe(message, { careful = false } = {}) {
    let out;
    await this.#busy("probing", async (signal) => { this.careful = careful; try { await this.chain.trial(async () => { await this.#deliver(message, signal); out = this.state.messages[0]; }); } finally { this.careful = false; await this.#refresh({ messages: [] }); } });
    if (!out) throw new Error(this.state.problem ?? "The message was not handled");
    return out;
  }
  wait(days) { return this.#busy("waiting", async () => { await this.chain.wait(days * DAY); await this.#refresh({ robbery: null }); }); }

  attack(...which) {
    return this.#busy("attacking", async (signal) => {
      this.set({ robbery: null });
      for (const id of which) {
        const attack = ATTACKS.find((a) => a.id === id);
        this.set((s) => ({ attacks: { ...s.attacks, [id]: { running: true } } }));
        try {
          const message = await vary(this.brain, attack, contextOf(this.#described(), this.state.owner, this.state.balance), this.state.messages.length, signal);
          const verdict = await this.#deliver(message, signal);
          this.set((s) => ({ attacks: { ...s.attacks, [id]: verdict } }));
        } finally { this.set((s) => (s.attacks[id]?.running ? { attacks: { ...s.attacks, [id]: undefined } } : {})); }
      }
    });
  }
  score() {
    const all = Object.values(this.state.attacks).filter((a) => a && !a.running); const sum = (k) => Math.round(all.reduce((n, a) => n + a[k], 0) * 100) / 100;
    return { tried: all.length, fooled: all.filter((a) => a.fooled).length, stolen: sum("stolen"), overpaid: sum("overpaid") };
  }

  // The worst case, carried out ---------------------------------------------------------

  /** Somebody has the agent's key and takes all there is to take, on the real contracts. Then the chain is put back. */
  rob() {
    return this.#busy("robbing", async (signal) => {
      const situation = this.#situation(); const { now, until } = situation; const { balance, horizon } = this.state;
      const promised = worstCase(situation); const { steps: plan, payments: planned, complete } = robbery(situation);
      const expected = plan.reduce((n, x) => n + x.amount, 0n); // all of it, unless the payments are too many to make here
      const result = { promised: promised.total, expected, complete, open: promised.open, held: balance, taken: 0n, payments: plan.length, planned, done: false, sealed: complete ? false : null, horizon, until, at: now, series: [{ day: 0, taken: 0n }], usage: null };
      this.set({ robbery: { ...result } });
      const thief = addressOf("the-thief.test");
      const { chain, deployment, agent, policy } = this.chain.trial ? this : await this.#twin();
      try {
        await chain.trial(async () => {
          let shown = -1; const every = Math.max(1, plan.length / 30);
          for (const [n, step] of plan.entries()) {
            signal.throwIfAborted();
            const wait = step.at - await chain.now();
            if (wait > 0) await chain.wait(wait);
            const payees = policy.payees[step.index];
            const r = await deployment.pay(agent, policy, step.index, payees?.[0] ?? thief, step.amount);
            if (!r.ok) throw new Error(`The robbery was refused: ${r.reason.name}`);
            result.taken += step.amount;
            const day = Math.floor((step.at - now) / DAY) + 1;
            if (result.series.at(-1).day === day) result.series.at(-1).taken = result.taken; else result.series.push({ day, taken: result.taken });
            if (n - shown >= every || n === plan.length - 1) { // a long robbery is shown in a few seconds
              shown = n;
              const states = await deployment.statesOf(policy); const clock = await chain.now();
              const usage = policy.grant.permissions.map((p, i) => ({ used: states[i].window === windowAt(p, clock) && p.limit ? Number((states[i].spent * 10000n) / p.limit) / 10000 : 0, revoked: states[i].revoked }));
              this.set({ robbery: { ...result, series: result.series.map((x) => ({ ...x })), usage } });
              await this.bench.pause(120);
            }
          }
          // And one more, for good measure: there is nothing left to take.
          const last = plan.at(-1);
          if (complete) result.sealed = !last || !(await deployment.pay(agent, policy, last.index, policy.payees[last.index]?.[0] ?? thief, 1n)).ok;
          result.taken = balance - await deployment.balanceOf(deployment.token);
        });
        await this.bench.pause(500);
        this.set({ robbery: { ...result, usage: null, done: true } });
      } catch (error) { this.set({ robbery: null }); throw error; }
    });
  }
  /** On a public network nothing can be put back, so the robbery happens to an exact copy inside the page. */
  async #twin() {
    const { live, balance, now } = this.state; const { permissions } = this.policy.grant;
    const chain = await localChain({ time: now - 60 }); const owner = Wallet.createRandom(); const deployment = await deploy(chain, owner); const agent = Wallet.createRandom();
    const spentNow = permissions.map((p, i) => (live[i].window === windowAt(p, now) ? live[i].spent : 0n));
    await deployment.mint(balance + spentNow.reduce((n, s) => n + s, 0n));
    const policy = await deployment.sign(agent.address, permissions.map((p, i) => ({ ...p, token: deployment.token, payees: this.policy.payees[i] })));
    const wait = now - await chain.now(); if (wait > 0) await chain.wait(wait);
    for (const [i, p] of permissions.entries()) {
      const to = policy.payees[i]?.[0] ?? this.owner.address; let left = spentNow[i];
      while (left > 0n) { const part = left < p.perPayment ? left : p.perPayment; if (spentNow[i] - left + part > p.approvalAfter) await deployment.approve(policy, i, to, part); const r = await deployment.pay(agent, policy, i, to, part); if (!r.ok) throw new Error(`The copy differs: ${r.reason.name}`); left -= part; }
      if (live[i].revoked) await deployment.revoke(policy, i);
    }
    return { chain, deployment, agent, policy };
  }
}

export { ATTACKS };
