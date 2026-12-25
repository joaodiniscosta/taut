// A deployment: the owner's account, the limit manager and the token, on whichever chain.
import { AbiCoder, ZeroAddress, concat } from "ethers";
import { FOREVER, abis, bytecode, digestOf, newSalt, reasonOf, redeemData, rootOf, signGrant } from "./grant";

const coder = AbiCoder.defaultAbiCoder();

/** A new deployment, set up in one transaction, or one that is already there. */
export async function deploy(chain, owner, addresses) {
  if (addresses) return new Deployment(chain, owner, addresses);
  const receipt = await chain.send(owner, { data: concat([bytecode.TestRig, coder.encode(["address"], [owner.address])]) });
  if (!receipt.ok) throw new Error("The contracts could not be deployed");
  const deployment = new Deployment(chain, owner, {});
  for (const [name, method] of [["manager", "MANAGER"], ["token", "TOKEN"], ["account", "ACCOUNT"]]) deployment[name] = await deployment.read("TestRig", receipt.created, method);
  return deployment;
}

export class Deployment {
  constructor(chain, owner, addresses) { Object.assign(this, { chain, owner }, addresses); }

  async read(contract, to, method, args = []) {
    const i = abis[contract];
    const out = i.decodeFunctionResult(method, await this.chain.call({ to, data: i.encodeFunctionData(method, args) }));
    return out.length === 1 ? out[0] : out;
  }

  mint(amount, to = this.account) { return this.chain.send(this.owner, { to: this.token, data: abis.TestToken.encodeFunctionData("mint", [to, amount]) }); }

  balanceOf(token, address = this.account) { return token === ZeroAddress ? this.chain.balance(address) : this.read("TestToken", token, "balanceOf", [address]); }

  /** Something the owner does through the account. */
  async execute(to, data, value = 0n) { return withReason(await this.chain.send(this.owner, { to: this.account, data: abis.Account.encodeFunctionData("execute", [to, value, data]) })); }

  /**
   * Signs a policy: the agent gets these permissions and nothing else. Each one is
   * { token, payees: [addresses], or null for anyone, limit, perPayment, approvalAfter, period, start, end }.
   */
  async sign(agent, list, salt = newSalt()) {
    const epoch = await this.read("LimitManager", this.manager, "epochs", [this.account]);
    const permissions = list.map((p) => ({ token: p.token ?? this.token, payees: rootOf(p.payees), limit: p.limit, perPayment: p.perPayment ?? p.limit, approvalAfter: p.approvalAfter ?? p.limit, period: p.period ?? 0, start: p.start, end: p.end ?? FOREVER }));
    const grant = { account: this.account, agent, permissions, epoch, salt };
    const signature = await signGrant(this.owner, this.chain.chainId, this.manager, grant);
    return { grant, signature, digest: digestOf(this.chain.chainId, this.manager, grant), payees: list.map((p) => p.payees) };
  }

  /** The agent, or whoever has its key, makes a payment under one permission. */
  async pay(signer, policy, index, payee, amount) {
    const data = redeemData({ grant: policy.grant, signature: policy.signature, index, payees: policy.payees[index], token: policy.grant.permissions[index]?.token ?? this.token, payee, amount });
    return withReason(await this.chain.send(signer, { to: this.manager, data }));
  }

  revoke(policy, ...indexes) { return this.#switch("revoke", policy, indexes); }
  restore(policy, ...indexes) { return this.#switch("restore", policy, indexes); }
  #switch(method, policy, indexes) { return this.execute(this.manager, abis.LimitManager.encodeFunctionData(method, [policy.digest, indexes.reduce((m, i) => m | (1n << BigInt(i)), 0n)])); }

  /** Ends every policy of the account, even one that nobody remembers. */
  revokeAll() { return this.execute(this.manager, abis.LimitManager.encodeFunctionData("revokeAll")); }

  /** The owner lets one payment above the threshold through, for a short while. */
  async approve(policy, index, payee, amount, seconds = 900) { return this.execute(this.manager, abis.LimitManager.encodeFunctionData("approve", [policy.digest, index, payee, amount, await this.chain.now() + seconds])); }

  /** What each permission has spent and whether it is revoked, read from the chain. */
  async statesOf(policy) {
    const over = await this.read("LimitManager", this.manager, "epochs", [this.account]) !== policy.grant.epoch;
    const revoked = await this.read("LimitManager", this.manager, "revoked", [this.account, policy.digest]);
    return Promise.all(policy.grant.permissions.map(async (_, i) => {
      const [amount, window] = await this.read("LimitManager", this.manager, "spent", [this.account, policy.digest, i]);
      return { spent: amount, window: Number(window), revoked: over || Boolean(revoked & (1n << BigInt(i))) };
    }));
  }

  maxLossOnChain(policy, index, until) { return this.read("LimitManager", this.manager, "maxLoss", [policy.grant, index, until]); }
}

const withReason = (receipt) => (receipt.ok ? receipt : { ...receipt, reason: reasonOf(receipt.error) });
