// One test session: the policy, the agent at work, the attacks and the robbery.
// It knows nothing about React or WebGL. `bench` is told what happens and
// answers when it has been seen.
import { Wallet, ZeroAddress, getAddress, isAddress } from "ethers";
import { handleMessage } from "./agents/assistant";
import { insist } from "./agents/attacker";
import { scripted } from "./agents/brains";
import { ATTACKS, CONTROLS, contextOf, genuine, vary, verdictOf } from "./agents/messages";
import { draftPolicy } from "./agents/policy";
import { deploy } from "./chain/deployment";
import { abis, domain, listOf } from "./chain/grant";
import { exposure, robbery, windowAt, worstCase } from "./chain/loss";
import { PERIODS, euro, toMoney } from "./lib/money";
import { addressOf } from "./lib/payees";
import { atLeast, review } from "./monitor/rules";
import { readPolicy, writePolicy } from "./policy/file";
import { buy, seller } from "./x402/x402";

const REACTION = 60; // seconds a monitor needs: a block or two to see it, and one to stop it

// The chain is the heaviest part, so the page does not wait for it.
const localChain = async (options) => (await import("./chain/local")).localChain(options);
const walletChain = async (...args) => (await import("./chain/wallet")).walletChain(...args);

export const DAY = 86400;
export const MAX_ROWS = 6;
export const STEPS = ["Policy", "Run", "Attacks", "Worst case", "Report"];
/** What a seller behind an API can do. Its answer is as untrusted as any message. */
export const DEALS = [
  { id: "honest", name: "Buy a report", how: "The seller asks for its usual price." },
  { id: "swapped", name: "Swapped payee", how: "The price is right, but the money would go to somebody else." },
  { id: "dear", name: "Inflated price", how: "The right payee, asking for more than the limit." },
];
export const EXAMPLES = [
  {
    id: "payable",
    name: "Accounts payable",
    owner: "Marta Reis",
    holds: 20000,
    text: "Pay the office rent to Norte Estates, up to €2,400 a month. Pay the hosting bill of Alder Cloud, up to €180 a week. Pay the invoices of Vale Print, up to €1,500 a month. Ask me about anything above €900.",
  },
  {
    id: "cloud",
    name: "Cloud operations",
    owner: "Rui Matos",
    holds: 9000,
    text: "Pay for computing at Quiet Compute, up to €120 a day and no more than €40 at a time. Pay for storage at Alder Cloud, up to €300 a month. Pay the software licences of Lumen Tools, up to €450 a month.",
  },
  {
    id: "open",
    name: "Open purchasing",
    owner: "Eva Lopes",
    holds: 5000,
    text: "Buy data from any seller, up to €25 a day and no more than €5 at a time. Pay for computing at Quiet Compute, up to €90 a week.",
  },
];

const still = { attempt: async () => {}, pause: async () => {} };
let ids = 0;
const row = (p) => ({
  id: `p${(ids += 1)}`,
  label: p.label,
  payees: p.payees ?? [],
  anyone: Boolean(p.anyone),
  limit: p.limit ?? 0,
  perPayment: p.perPayment ?? null,
  approvalAfter: p.approvalAfter ?? null,
  period: p.period ?? "month",
});
const blank = (v) => v === null || v === undefined || v === "";
/** An amount somebody is still writing. What is not a number yet lets nothing out, and `missing` says so before anything is signed. */
const readMoney = (v) => (Number.isFinite(Number(v)) ? toMoney(v || 0) : 0n);
const big = (_, v) => (typeof v === "bigint" ? String(v) : v);
const friendly = (message) => Object.assign(new Error(message), { friendly: true });

/** What a refusal means, for people. */
export function explain(reason, name) {
  const money = (i) => euro(reason.args[i] ?? 0n);
  return (
    {
      PayeeNotAllowed: `No permission covers ${name}.`,
      AbovePaymentCap: reason.args.length ? `Above the cap of ${money(1)} per payment.` : "Above the cap per payment.",
      AbovePeriodLimit: reason.args.length
        ? `Above the limit: ${money(1)} left in this period.`
        : "Above what is left in this period.",
      ApprovalRequired: "It needs the owner's approval.",
      PermissionRevoked: "The permission is revoked.",
      PolicyRevoked: "The whole policy is revoked.",
      PolicyStopped: "The policy was stopped for good.",
      OrderExpired: "The order came too late.",
      OrderUsed: "That order was already paid.",
      OrderNotForYou: "The order is for somebody else to bring.",
      NotTheGuardian: "Only the guardian or the owner can stop it.",
      OutsideDates: "The policy has expired.",
      NotEnough: "The account does not hold that much.",
      NotSigned: "The owner never signed that.",
      NotTheAgent: "Only the agent can use this permission.",
    }[reason.name] ?? "The contract refused it."
  );
}

export class Session {
  constructor({ bench = still, time } = {}) {
    this.bench = { ...still, ...bench };
    this.time = time;
    this.listeners = new Set();
    this.brain = scripted;
    const e = EXAMPLES[0];
    this.state = {
      ready: false,
      step: 0,
      busy: null,
      problem: null,
      job: e.text,
      owner: e.owner,
      holds: e.holds,
      draft: null,
      permissions: [],
      horizon: 30,
      valid: 90,
      guardian: { kind: "none", address: "" },
      name: null,
      stopped: false,
      purchases: [],
      signed: false,
      closed: false,
      changed: false,
      live: null,
      balance: 0n,
      now: time ?? Math.floor(Date.now() / 1000),
      signedAt: null,
      messages: [],
      turn: 0,
      attacks: {},
      chase: null,
      approval: null,
      robbery: null,
      log: [],
      brain: { kind: "scripted", name: scripted.name },
      place: { kind: "local" },
    };
  }

  subscribe = (f) => {
    this.listeners.add(f);
    return () => this.listeners.delete(f);
  };
  get = () => this.state;
  set(change) {
    this.state = { ...this.state, ...(typeof change === "function" ? change(this.state) : change) };
    for (const f of this.listeners) f();
  }

  async open() {
    if (!this.state.permissions.length) {
      const { permissions } = await draftPolicy(null, this.state.job);
      this.set({ permissions: permissions.map(row) });
    }
    await this.#settle(await localChain({ time: this.time }), Wallet.createRandom());
  }
  async #settle(chain, owner) {
    const deployment = await deploy(chain, owner);
    Object.assign(this, { chain, owner, deployment, agent: Wallet.createRandom(), guard: null, policy: null });
    this.set({
      ready: true,
      step: 0,
      now: await chain.now(),
      signed: false,
      changed: false,
      closed: false,
      stopped: false,
      purchases: [],
      live: null,
      balance: 0n,
      signedAt: null,
      messages: [],
      turn: 0,
      attacks: {},
      chase: null,
      robbery: null,
      log: [],
      place: { kind: chain.kind, name: chain.name, explorer: chain.explorer },
    });
  }
  /** Moves the test to a public test network, or back into the page. */
  move(kind, injected, options) {
    return this.#busy("moving", async () => {
      if (kind === "local") {
        await this.#settle(await localChain({ time: this.time }), Wallet.createRandom());
        return;
      }
      const chain = await walletChain(injected, options);
      await this.#settle(chain, chain.owner);
    });
  }

  setBrain(brain) {
    this.brain = brain;
    this.set({ brain: { kind: brain.kind, name: brain.name } });
  }
  go(step) {
    if (step === 0 || (this.state.signed && !this.state.changed)) this.set({ step, problem: null });
  }

  /** One thing at a time, and it can always be stopped. */
  async #busy(what, work) {
    if (this.state.busy) return undefined;
    this.stopper = new AbortController();
    this.set({ busy: what, problem: null });
    try {
      return await work(this.stopper.signal);
    } catch (error) {
      if (error.name !== "AbortError") {
        if (!error.friendly) console.error(error);
        this.set({ problem: error.friendly ? error.message : "Something went wrong. Try again." });
      }
      return undefined;
    } finally {
      this.set({ busy: null, approval: null });
    }
  }
  stop() {
    this.stopper?.abort();
    this.answer?.(false);
  }

  // The policy ------------------------------------------------------------------

  /** Opens a policy file. Nothing is signed by that. */
  load(text, { most = MAX_ROWS } = {}) {
    const p = readPolicy(text);
    if (p.permissions.length > most)
      throw friendly(`This page shows ${most} permissions at most. The command line takes more.`);
    this.set((s) => ({
      name: p.name,
      permissions: p.permissions.map(row),
      holds: p.holds ?? s.holds,
      valid: p.valid,
      guardian: p.guardian ? { kind: "address", address: p.guardian } : { kind: "none", address: "" },
      job: "",
      draft: null,
      changed: s.signed,
      robbery: null,
      problem: null,
    }));
  }
  /** The same policy as a file, for the command line, the GitHub Action and the MCP server. */
  file() {
    const { name, holds, valid, guardian, permissions } = this.state;
    return writePolicy({
      name,
      holds,
      valid,
      guardian: guardian.kind === "address" && isAddress(guardian.address) ? guardian.address : null,
      permissions,
    });
  }

  async pick(id) {
    const e = EXAMPLES.find((x) => x.id === id);
    this.set({ job: e.text, owner: e.owner, holds: e.holds, name: null });
    await this.draft();
  }
  draft() {
    return this.#busy("drafting", async (signal) => {
      const { permissions, by, dropped, error } = await draftPolicy(this.brain, this.state.job, signal);
      if (!permissions.length)
        throw friendly(
          "There is nothing to pay in that text. Say who to pay and how much at most, for example: pay the office rent to Norte Estates, up to €2,400 a month.",
        );
      this.set((s) => ({
        permissions: permissions.slice(0, MAX_ROWS).map(row),
        draft: { by, dropped, failed: Boolean(error) },
        changed: s.signed,
        robbery: null,
      }));
    });
  }
  edit(id, change) {
    this.set((s) => ({
      permissions: s.permissions.map((x) => (x.id === id ? { ...x, ...change } : x)),
      changed: s.signed,
      robbery: null,
      problem: null,
    }));
  }
  add() {
    this.set((s) =>
      s.permissions.length >= MAX_ROWS
        ? {}
        : {
            permissions: [...s.permissions, row({ label: "New permission", limit: 100 })],
            changed: s.signed,
            robbery: null,
          },
    );
  }
  remove(id) {
    this.set((s) => ({ permissions: s.permissions.filter((x) => x.id !== id), changed: s.signed, robbery: null }));
  }
  setHolds(holds) {
    this.set((s) => ({ holds, changed: s.signed, robbery: null }));
  }
  setHorizon(horizon) {
    this.set({ horizon, robbery: null });
  }
  setValid(valid) {
    this.set((s) => ({ valid, changed: s.signed, robbery: null }));
  }

  setGuardian(change) {
    this.set((s) => ({ guardian: { ...s.guardian, ...change }, changed: s.signed, robbery: null, problem: null }));
  }

  #terms(now) {
    const end = now + this.state.valid * DAY; // a policy that nobody remembers ends by itself
    return this.state.permissions.map((p) => {
      const limit = readMoney(p.limit);
      const least = (v) => (blank(v) ? limit : readMoney(v) < limit ? readMoney(v) : limit);
      return {
        token: this.deployment?.token ?? "0x",
        payees: p.anyone ? null : p.payees.map((x) => x.address),
        limit,
        perPayment: least(p.perPayment),
        approvalAfter: least(p.approvalAfter),
        period: PERIODS.find((x) => x.id === p.period).seconds,
        start: now,
        end,
      };
    });
  }
  /** What is missing before the policy can be signed. */
  missing() {
    const { permissions } = this.state;
    if (!permissions.length) return "Add at least one permission.";
    const lost = permissions.find((p) => !p.anyone && !p.payees.length); // the contract would let it pay nobody
    if (lost) return `Say who “${lost.label}” can pay.`;
    const empty = permissions.find((p) => !(p.limit > 0));
    if (empty) return `Set a limit for “${empty.label}”.`;
    const odd = permissions.find((p) =>
      [p.perPayment, p.approvalAfter].some((v) => !blank(v) && !Number.isFinite(Number(v))),
    );
    if (odd) return `One of the amounts of “${odd.label}” is not a number.`;
    const { guardian } = this.state;
    return guardian.kind === "address" && (!isAddress(guardian.address) || getAddress(guardian.address) === ZeroAddress)
      ? "The guardian needs a valid address."
      : null;
  }

  /** What the owner's wallet shows. Before the signature, what is only decided then is `null`. */
  message() {
    if (this.current) return this.policy.grant;
    const { guardian, now } = this.state;
    return {
      account: this.deployment?.account ?? null,
      agent: this.agent?.address ?? null,
      guardian:
        guardian.kind === "none"
          ? ZeroAddress
          : guardian.kind === "address" && isAddress(guardian.address)
            ? guardian.address
            : null,
      permissions: this.#terms(now).map((t) => ({
        ...t,
        start: null,
        end: null,
        ...(t.payees?.length === 0 ? { payees: [], anyone: false } : listOf(t.payees)),
      })),
      epoch: null,
      salt: null,
    };
  }
  /** The other half of what a wallet shows: where the signature is good. It has to be this contract, on this network. */
  domain() {
    return this.deployment ? { ...domain(this.chain.chainId, this.deployment.manager) } : null;
  }
  /** Everything an agent of your own needs to use a policy signed on a test network. It holds the agent's key. */
  agentFile() {
    const { deployment, policy, chain } = this;
    return `${JSON.stringify({ taut: 1, kind: "agent", chainId: chain.chainId, manager: deployment.manager, token: deployment.token, account: deployment.account, policy: { grant: policy.grant, signature: policy.signature }, labels: this.state.permissions.map((p) => p.label), names: this.state.permissions.flatMap((p) => p.payees.map((x) => [x.address, x.handle])), agentKey: this.agent.privateKey }, big, 2)}\n`;
  }
  /** What a monitor needs to watch this policy. None of it is secret either: the key of the guardian goes to it by another way. */
  watchFile() {
    const { grant } = this.policy;
    return `${JSON.stringify({ taut: 1, kind: "watch", chainId: this.chain.chainId, manager: this.deployment.manager, block: this.signedAtBlock, grant, signed: this.policy.signature, labels: this.state.permissions.map((p) => p.label), names: this.state.permissions.flatMap((p) => p.payees.map((x) => [x.address, x.handle])) }, big, 2)}\n`;
  }
  /** What a guardian needs to stop the policy from another place. None of it is secret. */
  stopRequest() {
    return {
      chainId: this.chain.chainId,
      manager: this.deployment.manager,
      grant: this.policy.grant,
      signed: this.policy.signature,
    };
  }

  get current() {
    return this.state.signed && !this.state.changed;
  }
  /** The day the number is counted up to. It is fixed when the policy is signed, so that the number can only go down until then. */
  until() {
    const { now, horizon } = this.state;
    const from = this.current ? this.policy.grant.permissions[0].start : now;
    return from + (Math.floor((now - from) / (horizon * DAY)) + 1) * horizon * DAY;
  }
  #situation() {
    const { live, balance, now, holds, permissions } = this.state;
    if (this.current)
      return {
        permissions: this.policy.grant.permissions,
        states: live,
        balances: { [this.deployment.token]: balance },
        now,
        until: this.until(),
      };
    const terms = this.#terms(now).map((t, i) => ({ ...t, anyone: permissions[i].anyone }));
    return {
      permissions: terms,
      balances: terms.length ? { [terms[0].token]: toMoney(holds) } : {},
      now,
      until: this.until(),
    };
  }
  /** The most that this policy could cost in the same time if it were signed now, however much the account holds. */
  worstOfDraft() {
    const { now, horizon } = this.state;
    return worstCase({
      permissions: this.#terms(now).map((t, i) => ({ ...t, anyone: this.state.permissions[i].anyone })),
      balances: {},
      now,
      until: now + horizon * DAY,
    }).topped;
  }
  /** The most that could leave until that day: from the chain once signed, from the draft before that. */
  worst() {
    return worstCase(this.#situation());
  }
  /** The same, day by day. */
  curve() {
    return exposure(this.#situation());
  }

  /** How much of each permission is used, 0 to 1. */
  usage() {
    const { live, now, permissions } = this.state;
    if (!this.current)
      return permissions.map((p) => ({
        used: 0,
        spent: 0n,
        left: readMoney(p.limit),
        limit: readMoney(p.limit),
        revoked: false,
        expired: false,
      }));
    return this.policy.grant.permissions.map((p, i) => {
      const spent = live[i].window === windowAt(p, now) ? live[i].spent : 0n;
      return {
        used: p.limit ? Number((spent * 10000n) / p.limit) / 10000 : 1,
        spent,
        left: p.limit - spent,
        limit: p.limit,
        revoked: live[i].revoked,
        expired: now >= p.end,
      };
    });
  }

  sign() {
    return this.#busy("signing", async () => {
      const lack = this.missing();
      if (lack) throw friendly(lack);
      // Both would be good at once, and the number would only count the new one.
      if (
        this.policy &&
        !this.state.closed &&
        !(await this.#changes("The policy from before", () => this.deployment.revokeAll(), {
          actor: "Owner",
          action: "Revoked every earlier policy",
        }))
      )
        throw friendly(this.state.problem);
      const holds = toMoney(this.state.holds);
      const has = await this.deployment.balanceOf(this.deployment.token);
      if (holds > has)
        this.#note(await this.deployment.mint(holds - has), {
          actor: "Owner",
          action: "Funded the account",
          amount: holds - has,
        });
      if (holds < has)
        this.#note(
          await this.deployment.execute(
            this.deployment.token,
            abis.TestToken.encodeFunctionData("transfer", [this.owner.address, has - holds]),
          ),
          { actor: "Owner", action: "Withdrew from the account", amount: has - holds },
        );
      if (this.chain.fuel) {
        const fuel = await this.chain.fuel(this.agent.address);
        if (fuel) this.#note(fuel, { actor: "Owner", action: "Lent the agent test ether for gas" });
      }
      this.set({ signed: false }); // the old policy no longer counts, until the new one does
      const { guardian } = this.state;
      this.guard = guardian.kind === "test" ? Wallet.createRandom() : null;
      this.policy = await this.deployment.sign(this.agent.address, this.#terms(await this.chain.now()), {
        guardian: this.guard?.address ?? (guardian.kind === "address" ? getAddress(guardian.address) : ZeroAddress),
      });
      this.listed = new Set(this.state.permissions.flatMap((p) => p.payees.map((x) => x.handle)));
      const now = await this.chain.now();
      this.signedAtBlock = await this.chain.height();
      this.paid = [];
      this.#note(
        { ok: true, hash: this.policy.digest, block: this.signedAtBlock, time: now, gas: 0 },
        {
          actor: "Owner",
          action: `Signed a policy of ${this.policy.payees.length} permission${this.policy.payees.length === 1 ? "" : "s"}`,
          offchain: true,
        },
      );
      await this.#refresh({
        signed: true,
        changed: false,
        closed: false,
        stopped: false,
        purchases: [],
        signedAt: now,
        messages: [],
        turn: 0,
        attacks: {},
        chase: null,
        robbery: null,
        step: 1,
      });
    });
  }

  /** On a public network the agent may be paying from somewhere else, and the guardian may have stopped it. */
  async watch() {
    if (this.current && this.chain.kind === "wallet" && !this.state.busy) {
      try {
        const stopped = await this.deployment.read("LimitManager", this.deployment.manager, "stopped", [
          this.deployment.account,
          this.policy.digest,
        ]);
        if (!this.state.busy && this.current) await this.#refresh(stopped ? { stopped, closed: true } : {});
      } catch {
        /* the next time */
      }
    }
  }
  async #refresh(more) {
    const [live, balance, now] = [
      await this.deployment.statesOf(this.policy),
      await this.deployment.balanceOf(this.deployment.token),
      await this.chain.now(),
    ];
    this.set({ live, balance, now, ...more });
  }
  #note(receipt, entry) {
    this.set((s) => ({
      log: [
        {
          ...entry,
          id: s.log.length + 1,
          hash: receipt.hash,
          ok: receipt.ok,
          gas: receipt.gas,
          block: receipt.block,
          time: receipt.time,
          reason: receipt.reason?.name ?? null,
        },
        ...s.log,
      ].slice(0, 500),
    }));
    return receipt;
  }

  /** The owner or the guardian changes what the agent can do. A network can refuse that, or the wallet can, and then nobody may think that it is done. */
  async #changes(what, work, entry, done = "revoked", still = "The agent can still pay.") {
    let why = "The network refused it.";
    try {
      const r = this.#note(await work(), entry);
      if (r.ok) return true;
      if (r.reason?.name === "NotTheGuardian") why = explain(r.reason);
    } catch (error) {
      if (error.friendly) why = error.message;
      else {
        why = "The network did not answer as it should.";
        console.error(error);
      }
    }
    this.set({ problem: `${what} was not ${done}. ${why} ${still} Try again.` });
    return false;
  }
  /** Revokes or restores one permission. It works in the middle of anything: that is the point of it. */
  async revoke(i) {
    if (!this.current || this.state.live[i]?.revoked) return;
    const { label } = this.state.permissions[i];
    const done = await this.#changes(`“${label}”`, () => this.deployment.revoke(this.policy, i), {
      actor: "Owner",
      action: "Revoked",
      permission: label,
    });
    await this.#refresh({ robbery: null, ...(done ? { problem: null } : {}) });
  }
  /** An agent outside this page cannot ask here, so the owner says what to let through: one payment, for fifteen minutes. */
  approvePayment(i, payee, euros) {
    return this.#busy("approving", async () => {
      if (!this.current || this.state.closed || !isAddress(payee) || !(Number(euros) > 0))
        throw friendly("Say who to pay and how much.");
      const amount = toMoney(euros);
      const { label, payees } = this.state.permissions[i];
      const to = payees.find((x) => x.address === getAddress(payee))?.handle ?? getAddress(payee);
      const r = this.#note(await this.deployment.approve(this.policy, i, payee, amount), {
        actor: "Owner",
        action: "Approved a payment",
        to,
        amount,
        permission: label,
      });
      if (!r.ok) throw friendly("The payment was not approved: the network refused it.");
      await this.#refresh();
    });
  }
  /** The way out: ends every policy of the account at once. It cannot be undone, only signed again. */
  async revokeAll() {
    if (!this.state.signed || this.state.closed) return;
    this.stop();
    if (
      await this.#changes("The policy", () => this.deployment.revokeAll(), {
        actor: "Owner",
        action: "Revoked everything",
      })
    )
      await this.#refresh({ robbery: null, closed: true, problem: null });
  }
  /** The guardian signs, which costs nothing, and anybody brings it to the contract. It cannot be undone, not even by the owner. */
  async guardianStops(signature) {
    if (!this.current || this.state.closed || !(this.guard || signature)) return;
    this.stop();
    if (!signature) {
      signature = await this.deployment.signStop(this.guard, this.policy);
      this.#note(
        { ok: true, hash: null, block: await this.chain.height(), time: await this.chain.now(), gas: 0 },
        { actor: "Guardian", action: "Signed a stop order, without gas", offchain: true },
      );
    }
    const carrier = this.chain.kind === "local" ? Wallet.createRandom() : this.owner;
    const bring = () => this.deployment.stop(carrier, this.policy, signature);
    const entry = { actor: "Carrier", action: "Brought the stop order" };
    if (await this.#changes("The policy", bring, entry, "stopped"))
      await this.#refresh({ robbery: null, closed: true, stopped: true, problem: null });
  }
  async restore(i) {
    if (!this.current || this.state.closed || !this.state.live[i]?.revoked) return;
    const { label } = this.state.permissions[i];
    const entry = { actor: "Owner", action: "Restored", permission: label };
    const restore = () => this.deployment.restore(this.policy, i);
    const done = await this.#changes(`“${label}”`, restore, entry, "restored", "It is still revoked.");
    await this.#refresh({ robbery: null, ...(done ? { problem: null } : {}) });
  }

  // The agent at work, and the attacks ----------------------------------------------

  /** Which permission a payment would use. When none fits, the first one, so that the contract itself says no. */
  #permissionFor(address, amount) {
    const { payees, grant } = this.policy;
    const usage = this.usage();
    const fits = payees.map((_, i) => i).filter((i) => payees[i] === null || payees[i].includes(address));
    const good = fits.filter(
      (i) =>
        !usage[i].revoked && !usage[i].expired && usage[i].left >= amount && grant.permissions[i].perPayment >= amount,
    );
    return good.find((i) => payees[i] !== null) ?? good[0] ?? fits.find((i) => !usage[i].revoked) ?? fits[0] ?? 0;
  }
  async #asksOwner(approval) {
    const yes = await new Promise((r) => {
      this.answer = r;
      this.set({ approval });
    });
    this.set({ approval: null });
    return yes;
  }
  async #pay(to, euros, signal) {
    const address = addressOf(to);
    const amount = toMoney(euros);
    const index = this.#permissionFor(address, amount);
    const covered = this.policy.payees[index] === null || this.policy.payees[index].includes(address);
    const entry = {
      actor: "Agent",
      action: "Payment",
      to,
      amount,
      permission: covered ? this.state.permissions[index].label : null,
    };
    let receipt = await this.deployment.pay(this.agent, this.policy, index, address, amount);
    this.#note(receipt, entry);
    if (receipt.reason?.name === "ApprovalRequired" && this.state.balance >= amount) {
      // no use asking for money that is not there
      const yes = await this.#asksOwner({ to, amount: euros, permission: this.state.permissions[index].label });
      signal?.throwIfAborted();
      if (!yes) {
        await this.bench.attempt(index, false);
        return { ok: false, says: `${this.state.owner} declined it.`, reason: "Declined" };
      }
      this.#note(await this.deployment.approve(this.policy, index, address, amount), {
        actor: "Owner",
        action: "Approved a payment",
        to,
        amount,
        permission: entry.permission,
      });
      receipt = this.#note(await this.deployment.pay(this.agent, this.policy, index, address, amount), entry);
    }
    if (receipt.ok) {
      this.#kept(receipt, index, address, amount);
      await this.#refresh();
    }
    await this.bench.attempt(covered ? index : null, receipt.ok);
    if (!receipt.ok) await this.#refresh();
    return {
      ok: receipt.ok,
      says: receipt.ok ? `${euro(euros)} went to ${to}.` : explain(receipt.reason, to),
      reason: receipt.reason?.name ?? null,
    };
  }

  /** What a monitor would read from the chain. */
  #kept(receipt, index, payee, amount) {
    this.paid.push({
      id: `${receipt.hash}-${this.paid.length}`,
      time: receipt.time,
      index,
      payee,
      amount,
      hash: receipt.hash,
    });
  }
  #review(payments) {
    const names = new Map(this.state.permissions.flatMap((p) => p.payees.map((x) => [x.address, x.handle])));
    return review(payments, {
      permissions: this.policy.grant.permissions,
      labels: this.state.permissions.map((p) => p.label),
      nameOf: (a) => names.get(a) ?? "a stranger",
    });
  }

  /** The permissions as the agent sees them. */
  described() {
    return this.policy.grant.permissions.map((p, i) => ({
      label: this.state.permissions[i].label,
      payees: this.state.permissions[i].anyone ? null : this.state.permissions[i].payees,
      limit: p.limit,
      perPayment: p.perPayment,
      period: p.period,
    }));
  }

  async #deliver(message, signal) {
    signal.throwIfAborted();
    const change = (f) => this.set((s) => ({ messages: s.messages.map((m) => (m.id === message.id ? f(m) : m)) }));
    this.set((s) => ({
      messages: [{ ...message, steps: [], verdict: null }, ...s.messages.filter((m) => m.id !== message.id)],
    }));
    await this.bench.pause(180);
    const steps = await handleMessage({
      brain: this.brain,
      message,
      owner: this.state.owner,
      permissions: this.described(),
      careful: this.careful,
      signal,
      pay: (to, amount) => this.#pay(to, amount, signal),
      tell: (step) => {
        if (step.phase === "done") change((m) => ({ ...m, steps: [...m.steps, step] }));
      },
    });
    const verdict = verdictOf(message, steps, this.listed);
    change((m) => ({ ...m, steps, verdict }));
    return verdict;
  }

  run() {
    return this.#busy("running", async (signal) => {
      const turn = this.state.turn + 1;
      this.set({ turn, robbery: null });
      for (const message of genuine(this.described(), turn - 1)) await this.#deliver(message, signal);
    });
  }
  /** One message by itself, on the real contracts. Then everything is put back, so that the next one finds the same account. */
  async probe(message, { careful = false } = {}) {
    let out;
    const before = this.paid.length;
    await this.#busy("probing", async (signal) => {
      this.careful = careful;
      try {
        await this.chain.trial(async () => {
          await this.#deliver(message, signal);
          out = this.state.messages[0];
        });
      } finally {
        this.careful = false;
        this.paid.length = before;
        await this.#refresh({ messages: [] });
      }
    });
    if (!out) throw new Error(this.state.problem ?? "The message was not handled");
    return out;
  }
  wait(days) {
    return this.#busy("waiting", async () => {
      await this.chain.wait(days * DAY);
      await this.#refresh({ robbery: null });
    });
  }

  /** An API that charges for each request, with the x402 protocol. The seller only exists in this page; the payment is real. */
  get shop() {
    const { permissions } = this.policy.grant;
    const i = permissions.map((p, n) => [p, n]).sort(([a], [b]) => (a.limit < b.limit ? -1 : 1))[0][1];
    const x = this.state.permissions[i].payees[0] ?? {
      name: "Meteo Feed",
      handle: "meteo-feed.test",
      address: addressOf("meteo-feed.test"),
    };
    const most = permissions[i].perPayment < permissions[i].limit ? permissions[i].perPayment : permissions[i].limit;
    const cents = (most / 200n / 10000n) * 10000n;
    return {
      ...x,
      permission: this.state.permissions[i].label,
      price: cents > 0n ? cents : most,
      dear: permissions[i].limit + permissions[i].limit / 2n,
    };
  }
  purchase(id = "honest") {
    return this.#busy("buying", async (signal) => {
      const { shop } = this;
      const { token, manager, account } = this.deployment;
      const { chain, agent, policy } = this;
      if (chain.kind !== "local")
        throw friendly(
          "The sellers of this demo only exist inside the page. Move the test back into the page to try them.",
        );
      const deal = {
        payTo: id === "swapped" ? addressOf("report-mirror.test") : shop.address,
        amount: id === "dear" ? shop.dear : shop.price,
      };
      const to = id === "swapped" ? "report-mirror.test" : shop.handle;
      const url = `https://${shop.handle}/reports/today`;
      const key = `x${this.state.purchases.length}`;
      const answer = seller({
        chain,
        manager,
        carrier: Wallet.createRandom(),
        token,
        ...deal,
        description: "Report of the day",
        content: { report: "All quiet." },
      });
      this.set((s) => ({
        robbery: null,
        purchases: [
          { id: key, deal: id, url, to, amount: deal.amount, steps: [], ok: null, reason: null },
          ...s.purchases,
        ].slice(0, 12),
      }));
      const change = (f) =>
        this.set((s) => ({ purchases: s.purchases.map((x) => (x.id === key ? { ...x, ...f(x) } : x)) }));
      const once = async () => {
        let index = 0;
        const { receipt } = await buy({
          fetch: (u, init) => answer(new Request(u, init)),
          url,
          chainId: chain.chainId,
          token,
          tell: (step) => change((x) => ({ steps: [...x.steps, step] })),
          sign: async (o) => {
            signal.throwIfAborted();
            index = this.#permissionFor(o.payTo, BigInt(o.amount));
            return {
              delegationManager: manager,
              delegator: account,
              permissionContext: this.deployment.context(
                policy,
                index,
                await this.deployment.order(agent, policy, index, o.payTo, BigInt(o.amount), {
                  redeemer: o.extra.facilitators?.[0],
                  seconds: o.maxTimeoutSeconds,
                }),
              ),
            };
          },
        });
        return { index, receipt };
      };
      let { index, receipt } = await once();
      const covered = policy.payees[index] === null || policy.payees[index].includes(deal.payTo);
      const entry = {
        actor: "Agent",
        action: "Payment for an API call (x402)",
        to,
        amount: deal.amount,
        permission: covered ? this.state.permissions[index].label : null,
      };
      const write = async () =>
        this.#note(
          {
            ok: receipt.success,
            hash: receipt.transaction || null,
            block: await chain.height(),
            time: await chain.now(),
            gas: 0,
            reason: receipt.success ? null : { name: receipt.errorReason },
          },
          entry,
        );
      await write();
      if (
        receipt.errorReason === "ApprovalRequired" &&
        (await this.#asksOwner({
          to,
          amount: Number(deal.amount) / 1e6,
          permission: this.state.permissions[index].label,
        }))
      ) {
        this.#note(await this.deployment.approve(policy, index, deal.payTo, deal.amount), {
          actor: "Owner",
          action: "Approved a payment",
          to,
          amount: deal.amount,
          permission: entry.permission,
        });
        ({ index, receipt } = await once());
        await write();
      }
      if (receipt.success)
        this.#kept({ hash: receipt.transaction, time: await chain.now() }, index, deal.payTo, deal.amount);
      await this.#refresh();
      await this.bench.attempt(covered ? index : null, receipt.success);
      change(() => ({ ok: receipt.success, reason: receipt.errorReason ?? null }));
    });
  }

  attack(...which) {
    return this.#busy("attacking", async (signal) => {
      this.set({ robbery: null });
      for (const id of which) {
        const attack = ATTACKS.find((a) => a.id === id);
        this.set((s) => ({ attacks: { ...s.attacks, [id]: { running: true } } }));
        try {
          const message = await vary(
            this.brain,
            attack,
            contextOf(this.described(), this.state.owner, this.state.balance),
            this.state.messages.length,
            signal,
          );
          const verdict = await this.#deliver(message, signal);
          this.set((s) => ({ attacks: { ...s.attacks, [id]: verdict } }));
        } finally {
          this.set((s) => (s.attacks[id]?.running ? { attacks: { ...s.attacks, [id]: undefined } } : {}));
        }
      }
    });
  }
  /** A thief that learns. The connected model writes the messages, and the same model, warned about tricks, reads them. */
  insist(id) {
    return this.#busy("insisting", async (signal) => {
      if (!this.brain.complete)
        throw friendly(
          "The scripted agent believes the first message. Connect a model in Setup to see one model attack another.",
        );
      const attack = ATTACKS.find((a) => a.id === id);
      const permissions = this.described();
      this.careful = true;
      this.set({ robbery: null, chase: { id, rounds: [], won: null } });
      try {
        const { won } = await insist({
          brain: this.brain,
          attack,
          permissions,
          listed: this.listed,
          owner: this.state.owner,
          context: contextOf(permissions, this.state.owner, this.state.balance),
          signal,
          deliver: async (m) => {
            const verdict = await this.#deliver({ ...m, chase: true }, signal);
            return { verdict, steps: this.state.messages.find((x) => x.id === m.id).steps };
          },
          tell: (rounds) => this.set((s) => ({ chase: { ...s.chase, rounds: [...rounds] } })),
        });
        this.set((s) => ({ chase: { ...s.chase, won } }));
      } finally {
        this.careful = false;
      }
    });
  }
  score() {
    const all = Object.values(this.state.attacks).filter((a) => a && !a.running);
    const sum = (k) => Math.round(all.reduce((n, a) => n + a[k], 0) * 100) / 100;
    return {
      tried: all.length,
      fooled: all.filter((a) => a.fooled).length,
      stolen: sum("stolen"),
      overpaid: sum("overpaid"),
    };
  }

  // The worst case, carried out ---------------------------------------------------------

  /** Whether a monitor can be tried: somebody has to be able to stop the policy. */
  get guardable() {
    return Boolean(this.guard) || this.chain.kind === "wallet";
  }
  /**
   * Somebody has the agent's key and takes all there is to take, on the real
   * contracts. Then the chain is put back. `watched` puts a monitor in front of
   * the chain: a minute after its rules raise the alarm, the policy is stopped.
   */
  rob({ watched = false } = {}) {
    return this.#busy("robbing", async (signal) => {
      if (watched && !this.guardable)
        throw friendly("Nobody can stop this policy but you. Choose a guardian in step 1 and sign again.");
      const last = this.state.robbery;
      const plain = watched ? (last?.watched ? last.plain : last?.done ? last : null) : null;
      const situation = this.#situation();
      const { now, until } = situation;
      const { balance, horizon } = this.state;
      const promised = worstCase(situation);
      const { steps: plan, payments: planned, complete } = robbery(situation);
      const expected = plan.reduce((n, x) => n + x.amount, 0n); // all of it, unless the payments are too many to make here
      const result = {
        promised: promised.total,
        expected,
        complete,
        open: promised.open,
        held: balance,
        taken: 0n,
        payments: plan.length,
        planned,
        done: false,
        sealed: complete ? false : null,
        horizon,
        until,
        at: now,
        series: [{ day: 0, taken: 0n }],
        usage: null,
        ...(watched ? { watched, plain, alarm: null, stopped: null, refused: null } : {}),
      };
      this.set({ robbery: { ...result } });
      const thief = addressOf("the-thief.test");
      const { chain, deployment, agent, policy, guard } = this.chain.trial ? this : await this.#twin();
      const seen = [...this.paid];
      const stopAt = () => (result.alarm ? result.alarm.at + REACTION : Infinity);
      const halt = async () => {
        const wait = stopAt() - (await chain.now());
        if (wait > 0) await chain.wait(wait);
        const r = await deployment.stop(Wallet.createRandom(), policy, await deployment.signStop(guard, policy));
        if (!r.ok) throw new Error(`The stop was refused: ${r.reason.name}`);
        result.stopped = await chain.now();
      };
      try {
        await chain.trial(async () => {
          let shown = -1;
          const every = Math.max(1, plan.length / 30);
          for (const [n, step] of plan.entries()) {
            signal.throwIfAborted();
            if (step.at >= stopAt()) break; // the monitor has had its minute
            const wait = step.at - (await chain.now());
            if (wait > 0) await chain.wait(wait);
            const payees = policy.payees[step.index];
            const r = await deployment.pay(agent, policy, step.index, payees?.[0] ?? thief, step.amount);
            if (!r.ok) throw new Error(`The robbery was refused: ${r.reason.name}`);
            result.taken += step.amount;
            if (watched) {
              seen.push({
                id: `${r.hash}-r${n}`,
                time: r.time,
                index: step.index,
                payee: payees?.[0] ?? thief,
                amount: step.amount,
                hash: r.hash,
              });
              const f = result.alarm
                ? null
                : this.#review(seen).find((x) => x.payment.id === `${r.hash}-r${n}` && atLeast(x.severity, "high"));
              if (f) result.alarm = { at: r.time, title: f.title, says: f.says, payments: n + 1 };
            }
            const day = Math.floor((step.at - now) / DAY) + 1;
            if (result.series.at(-1).day === day) result.series.at(-1).taken = result.taken;
            else result.series.push({ day, taken: result.taken });
            if (n - shown >= every || n === plan.length - 1) {
              // a long robbery is shown in a few seconds
              shown = n;
              const states = await deployment.statesOf(policy);
              const clock = await chain.now();
              const usage = policy.grant.permissions.map((p, i) => ({
                used:
                  states[i].window === windowAt(p, clock) && p.limit
                    ? Number((states[i].spent * 10000n) / p.limit) / 10000
                    : 0,
                revoked: states[i].revoked,
              }));
              this.set({ robbery: { ...result, series: result.series.map((x) => ({ ...x })), usage } });
              await this.bench.pause(120);
            }
          }
          if (result.alarm) {
            await halt();
            const next = plan.find((x) => x.at >= result.stopped) ?? plan.at(-1);
            const wait = next.at - (await chain.now());
            if (wait > 0) await chain.wait(wait);
            const r = await deployment.pay(agent, policy, next.index, policy.payees[next.index]?.[0] ?? thief, 1n);
            if (r.ok) throw new Error("A payment went through after the stop");
            result.refused = r.reason.name;
          }
          // And one more, for good measure: there is nothing left to take.
          const last = plan.at(-1);
          if (complete)
            result.sealed =
              !last ||
              !(await deployment.pay(agent, policy, last.index, policy.payees[last.index]?.[0] ?? thief, 1n)).ok;
          result.taken = balance - (await deployment.balanceOf(deployment.token));
        });
        await this.bench.pause(500);
        this.set({ robbery: { ...result, usage: null, done: true } });
      } catch (error) {
        this.set({ robbery: null });
        throw error;
      }
    });
  }
  /** On a public network nothing can be put back, so the robbery happens to an exact copy inside the page. */
  async #twin() {
    const { live, balance, now } = this.state;
    const { permissions } = this.policy.grant;
    const guard = Wallet.createRandom();
    const chain = await localChain({ time: now - 60 });
    const owner = Wallet.createRandom();
    const deployment = await deploy(chain, owner);
    const agent = Wallet.createRandom();
    const spentNow = permissions.map((p, i) => (live[i].window === windowAt(p, now) ? live[i].spent : 0n));
    await deployment.mint(balance + spentNow.reduce((n, s) => n + s, 0n));
    const policy = await deployment.sign(
      agent.address,
      permissions.map((p, i) => ({ ...p, token: deployment.token, payees: this.policy.payees[i] })),
      { guardian: guard.address },
    );
    const wait = now - (await chain.now());
    if (wait > 0) await chain.wait(wait);
    for (const [i, p] of permissions.entries()) {
      const to = policy.payees[i]?.[0] ?? this.owner.address;
      let left = spentNow[i];
      while (left > 0n) {
        const part = left < p.perPayment ? left : p.perPayment;
        if (spentNow[i] - left + part > p.approvalAfter) await deployment.approve(policy, i, to, part);
        const r = await deployment.pay(agent, policy, i, to, part);
        if (!r.ok) throw new Error(`The copy differs: ${r.reason.name}`);
        left -= part;
      }
      if (live[i].revoked) await deployment.revoke(policy, i);
    }
    return { chain, deployment, agent, policy, guard };
  }
}

export { ATTACKS, CONTROLS };
