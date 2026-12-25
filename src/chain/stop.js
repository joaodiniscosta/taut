// A wallet that is only here to stop a policy: it signs the order, or brings it.
import { Deployment } from "./deployment";
import { signStop } from "./grant";
import { walletChain } from "./wallet";

export async function stopWith(chainId, injected, options) {
  const chain = await walletChain(injected, { ...options, expected: chainId }); const { owner } = chain;
  return {
    address: await owner.getAddress(),
    sign: (manager, digest) => signStop(owner, chainId, manager, digest),
    async bring(manager, grant, signature) {
      const r = await new Deployment(chain, owner, { manager }).stop(owner, { grant }, signature);
      if (!r.ok) throw Object.assign(new Error({ NotTheGuardian: "The order is not signed by the guardian of this policy." }[r.reason.name] ?? "The contract refused the order."), { friendly: true });
      return r;
    },
  };
}
