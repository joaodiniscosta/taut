// The same test on a public test network, through the owner's own wallet.
// The page talks to the network only through that wallet, and refuses every
// network where money is real.
import { BrowserProvider, formatEther, parseEther } from "ethers";
import { NETWORKS } from "./networks";

export const AGENT_GAS = parseEther("0.003"); // for the agent to send its payments

const friendly = (message) => Object.assign(new Error(message), { friendly: true });
const refusedByOwner = (e) =>
  e?.code === "ACTION_REJECTED" || e?.code === 4001 || e?.info?.error?.code === 4001 || e?.error?.code === 4001;
/** Wallets wrap the reason of a refusal in different ways. */
const revertData = (e) =>
  [
    e?.data,
    e?.info?.error?.data,
    e?.info?.error?.data?.data,
    e?.info?.error?.data?.originalError?.data,
    e?.error?.data,
  ].find((d) => typeof d === "string" && /^0x[0-9a-f]{8}/i.test(d)) ?? null;

export async function walletChain(injected = globalThis.ethereum, { poll = 1500, expected } = {}) {
  if (!injected) throw friendly("There is no wallet in this browser. Install one, or keep the test in this page.");
  const provider = new BrowserProvider(injected, "any", { cacheTimeout: -1 });
  provider.pollingInterval = poll;
  const asked = async (work) => {
    try {
      return await work();
    } catch (e) {
      if (refusedByOwner(e)) throw friendly("You did not confirm it in your wallet.");
      throw e;
    }
  };
  await asked(() => provider.send("eth_requestAccounts", []));
  const idNow = async () => Number(await provider.send("eth_chainId", []));
  const fits = (id) => (expected ? id === expected : Boolean(NETWORKS[id]));
  if (!fits(await idNow())) {
    try {
      await provider.send("wallet_switchEthereumChain", [{ chainId: `0x${(expected ?? 11155111).toString(16)}` }]);
    } catch {
      /* said below */
    }
  }
  const chainId = await idNow();
  if (NETWORKS[expected] && chainId !== expected) throw friendly(`Switch your wallet to ${NETWORKS[expected].name}.`);
  if (!NETWORKS[chainId])
    throw friendly("Switch your wallet to a test network such as Sepolia. Taut never runs where money is real.");
  const signer = await provider.getSigner();
  const sign = signer.signTypedData.bind(signer);
  signer.signTypedData = (...args) => asked(() => sign(...args));
  const same = async () => {
    if ((await idNow()) !== chainId)
      throw friendly(`Your wallet moved to another network. Bring it back to ${NETWORKS[chainId].name}.`);
  };

  const chain = {
    kind: "wallet",
    chainId,
    ...NETWORKS[chainId],
    owner: signer,
    now: async () => (await provider.getBlock("latest")).timestamp,
    height: () => provider.getBlockNumber(),
    balance: (a) => provider.getBalance(a),
    call: ({ to, data, from }) => provider.call({ to, data, from }),
    /** Tries it first: a payment that the permissions refuse is never sent, so it costs nothing. */
    async send(who, { to, data = "0x", value = 0n }) {
      await same();
      if (to) {
        try {
          await provider.call({ from: who.address, to, data, value });
        } catch (e) {
          const error = revertData(e);
          if (error === null && e.code !== "CALL_EXCEPTION") throw e;
          return {
            hash: null,
            from: who.address,
            to,
            block: await provider.getBlockNumber(),
            time: await chain.now(),
            ok: false,
            gas: 0,
            created: null,
            error,
            logs: [],
          };
        }
      }
      const response = await asked(() =>
        (who === signer ? signer : who.connect(provider)).sendTransaction({ to, data, value }),
      );
      let r;
      try {
        r = await response.wait();
      } catch (e) {
        if (!e.receipt) throw e;
        r = e.receipt;
      }
      return {
        hash: r.hash,
        nonce: response.nonce,
        from: r.from,
        to: r.to,
        block: r.blockNumber,
        time: await chain.now(),
        ok: r.status === 1,
        gas: Number(r.gasUsed),
        created: r.contractAddress,
        error: r.status === 1 ? null : "0x",
        logs: r.logs,
      };
    },
    /** The agent pays its own way: the owner lends it a little test ether. */
    async fuel(address) {
      if ((await provider.getBalance(address)) >= AGENT_GAS / 2n) return null;
      if ((await provider.getBalance(signer.address)) < AGENT_GAS * 2n)
        throw friendly(
          `This needs about ${formatEther(AGENT_GAS * 2n)} test ether in your wallet. A faucet for ${NETWORKS[chainId].name} gives it away for free.`,
        );
      return chain.send(signer, { to: address, value: AGENT_GAS });
    },
  };
  return chain;
}
