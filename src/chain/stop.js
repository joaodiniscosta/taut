// A wallet that is only here to stop a policy: it signs the order, or brings it.
import { Deployment } from "./deployment";
import { abis, digestOf, signStop } from "./grant";
import { walletChain } from "./wallet";

const friendly = (message) => Object.assign(new Error(message), { friendly: true });

export async function stopWith(chainId, injected, options) {
  const chain = await walletChain(injected, { ...options, expected: chainId }); const { owner } = chain;
  return {
    address: await owner.getAddress(),
    /** Whether this wallet can stop the policy, as its guardian or as the owner of the account. `null` is that it cannot. */
    async role(manager, grant) { const me = await owner.getAddress(); return me === grant.guardian ? "guardian" : await new Deployment(chain, owner, { manager }).read("Account", grant.account, "owner") === me ? "owner" : null; },
    sign: (manager, digest) => signStop(owner, chainId, manager, digest),
    /**
     * The contract takes a stop of any policy, even of one that somebody made up, so that alone says nothing.
     * `signed` is the owner's signature under the policy: the account is asked about it as the manager would ask.
     */
    async bring(manager, grant, signature, signed) {
      if (!signed) throw friendly("This link does not say who signed the policy, so nobody could know whether the right one is stopped. Ask the owner for a new link.");
      const i = abis.Account; let real = false;
      try { [real] = i.decodeFunctionResult("isValidSignature", await chain.call({ from: manager, to: grant.account, data: i.encodeFunctionData("isValidSignature", [digestOf(chainId, manager, grant), signed]) })); } catch (error) { if (!["CALL_EXCEPTION", "BAD_DATA"].includes(error.code)) throw error; /* there is no such account */ }
      if (real !== i.getFunction("isValidSignature").selector) throw friendly("The owner never signed this policy, so stopping it would change nothing and the agent could go on paying. This link is false or broken. Ask the owner for it again.");
      const r = await new Deployment(chain, owner, { manager }).stop(owner, { grant }, signature);
      if (!r.ok) throw friendly({ NotTheGuardian: "The order is not signed by the guardian of this policy." }[r.reason.name] ?? "The contract refused the order.");
      return r;
    },
  };
}
