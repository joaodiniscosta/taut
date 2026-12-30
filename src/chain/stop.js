// What a wallet can do with the link of a policy after the tab is gone. A guardian
// can stop it. The owner can do that and everything else that the page could.
import { getAddress } from "ethers";
import { Deployment } from "./deployment";
import { signerOf } from "../lib/stop-link";
import { abis, digestOf, signStop } from "./grant";
import { windowAt } from "./loss";
import { walletChain } from "./wallet";

const friendly = (message) => Object.assign(new Error(message), { friendly: true });

/** Whether the account says that its owner signed this policy. It is asked as the manager would ask. */
async function isReal(chain, manager, grant, signed) {
  const i = abis.Account;
  if (!signed) return false;
  try {
    const [says] = i.decodeFunctionResult(
      "isValidSignature",
      await chain.call({
        from: manager,
        to: grant.account,
        data: i.encodeFunctionData("isValidSignature", [digestOf(chain.chainId, manager, grant), signed]),
      }),
    );
    return says === i.getFunction("isValidSignature").selector;
  } catch (error) {
    if (!["CALL_EXCEPTION", "BAD_DATA"].includes(error.code)) throw error;
    return false; /* there is no such account */
  }
}

export async function stopWith(chainId, injected, options) {
  const chain = await walletChain(injected, { ...options, expected: chainId });
  const { owner } = chain;
  return {
    address: await owner.getAddress(),
    /** Whether this wallet can stop the policy, as its guardian or as the owner of the account. `null` is that it cannot. */
    async role(manager, grant) {
      const me = await owner.getAddress();
      return me === grant.guardian
        ? "guardian"
        : (await new Deployment(chain, owner, { manager }).read("Account", grant.account, "owner")) === me
          ? "owner"
          : null;
    },
    sign: (manager, digest) => signStop(owner, chainId, manager, digest),
    /**
     * The contract takes a stop of any policy, even of one that somebody made up, so that alone says nothing.
     * `signed` is the owner's signature under the policy.
     */
    async bring(manager, grant, signature, signed) {
      if (!signed)
        throw friendly(
          "This link does not say who signed the policy, so nobody could know whether the right one is stopped. Ask the owner for a new link.",
        );
      if (!(await isReal(chain, manager, grant, signed)))
        throw friendly(
          "The owner never signed this policy, so stopping it would change nothing and the agent could go on paying. This link is false or broken. Ask the owner for it again.",
        );
      const r = await new Deployment(chain, owner, { manager }).stop(owner, { grant }, signature);
      if (!r.ok)
        throw friendly(
          { NotTheGuardian: "The order is not signed by the guardian of this policy." }[r.reason.name] ??
            "The contract refused the order.",
        );
      return r;
    },
  };
}

/** The owner, back with only the link and the wallet. Everything it does goes through the account, as in the page. */
export async function ownerWith({ chainId, manager, grant, signed }, injected, options) {
  const chain = await walletChain(injected, { ...options, expected: chainId });
  const me = await chain.owner.getAddress();
  const deployment = new Deployment(chain, chain.owner, { manager, account: grant.account });
  const ask = (method) =>
    deployment.read("Account", grant.account, method).catch((error) => {
      if (!["CALL_EXCEPTION", "BAD_DATA"].includes(error.code)) throw error;
      return null;
    });
  if ((await ask("owner")) !== me)
    throw friendly(
      `Your wallet is ${me.slice(0, 8)}…${me.slice(-4)}, and that is not the owner of this account. Change the account in your wallet.`,
    );
  // A link can come from anybody, and with it an account that says yes to everything. So the signature has to be of this
  // very wallet. The account has one manager for good, and only policies of that one count.
  if (
    signerOf({ chainId, manager, grant, signed }) !== me ||
    (await ask("MANAGER")) !== manager ||
    !(await isReal(chain, manager, grant, signed))
  )
    throw friendly("You never signed this policy for this account. The link is false or broken.");
  const policy = {
    grant,
    digest: digestOf(chainId, manager, grant),
    signature: signed,
    payees: grant.permissions.map((p) => (p.anyone ? null : p.payees)),
  };
  const tokens = [...new Set(grant.permissions.map((p) => p.token))];
  const done = (r, what) => {
    if (!r.ok) throw friendly(`${what} The network refused it${r.reason ? "" : ", and nothing changed"}.`);
    return r;
  };
  return {
    address: me,
    async look() {
      const [states, now, epoch, stopped, ...balances] = await Promise.all([
        deployment.statesOf(policy),
        chain.now(),
        deployment.read("LimitManager", manager, "epochs", [grant.account]),
        deployment.read("LimitManager", manager, "stopped", [grant.account, policy.digest]),
        ...tokens.map((t) => deployment.balanceOf(t)),
      ]);
      return {
        over: stopped ? "stopped" : epoch !== grant.epoch ? "revoked" : null,
        now,
        balances: tokens.map((token, i) => ({ token, amount: balances[i] })),
        rows: grant.permissions.map((p, i) => {
          const spent = states[i].window === windowAt(p, now) ? states[i].spent : 0n;
          return {
            p,
            spent,
            left: p.limit > spent ? p.limit - spent : 0n,
            revoked: states[i].revoked,
            expired: now >= p.end,
          };
        }),
      };
    },
    revoke: async (i) =>
      done(await deployment.revoke(policy, i), "The permission was not revoked, and the agent can still use it."),
    restore: async (i) => done(await deployment.restore(policy, i), "The permission was not restored."),
    revokeAll: async () => done(await deployment.revokeAll(), "Nothing was revoked, and the agent can still pay."),
    approve: async (i, payee, amount) => {
      const p = grant.permissions[i];
      if (!p.anyone && !p.payees.includes(getAddress(payee)))
        throw friendly("That payee is not on the list of this permission.");
      return done(await deployment.approve(policy, i, getAddress(payee), amount), "The payment was not approved.");
    },
    /** Everything of one token, and only ever to the wallet of the owner. */
    async withdraw(token) {
      const amount = await deployment.balanceOf(token);
      if (!amount) throw friendly("There is nothing to take out.");
      const ether = /^0x0{40}$/.test(token);
      return done(
        ether
          ? await deployment.execute(me, "0x", amount)
          : await deployment.execute(token, abis.TestToken.encodeFunctionData("transfer", [me, amount])),
        "The money was not taken out.",
      );
    },
  };
}
