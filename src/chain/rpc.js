// A test network through an ordinary RPC address, for an agent that runs by
// itself. It has the agent's key and nothing else: what it can do with it is
// what the policy says.
import { FetchRequest, JsonRpcProvider } from "ethers";
import { NETWORKS } from "./networks";

export async function rpcChain(url, expected, { timeout = 30_000 } = {}) {
  const request = new FetchRequest(url);
  request.timeout = timeout;
  // Asked first and only once: the library would go on asking a node that is not there, for ever.
  const asked = await fetch(url, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "eth_chainId", params: [] }),
    signal: AbortSignal.timeout(timeout),
  })
    .then((r) => r.json())
    .catch(() => null);
  if (!asked?.result) throw Object.assign(new Error(`${new URL(url).host} does not answer.`), { friendly: true });
  const chainId = Number(asked.result);
  const provider = new JsonRpcProvider(request, chainId, { cacheTimeout: -1, staticNetwork: true });
  if (!NETWORKS[chainId]) throw new Error("That is not a test network. Taut never runs where money is real.");
  if (expected && chainId !== expected)
    throw new Error(
      `The policy is for ${NETWORKS[expected]?.name ?? `network ${expected}`}, and that address is ${NETWORKS[chainId].name}.`,
    );
  const chain = {
    kind: "rpc",
    url,
    chainId,
    ...NETWORKS[chainId],
    now: async () => (await provider.getBlock("latest")).timestamp,
    height: () => provider.getBlockNumber(),
    timeOf: async (n) => (await provider.getBlock(n)).timestamp,
    logs: (filter) => provider.getLogs(filter),
    balance: (a) => provider.getBalance(a),
    call: ({ to, data, from, gas }) => provider.call({ to, data, from, ...(gas ? { gasLimit: gas } : {}) }),
    async send(who, { to, data = "0x", value = 0n, gas }) {
      try {
        await provider.call({ from: who.address, to, data, value });
      } catch (e) {
        if (e.code !== "CALL_EXCEPTION") throw e;
        return {
          hash: null,
          ok: false,
          gas: 0,
          error: e.data ?? "0x",
          block: await provider.getBlockNumber(),
          time: await chain.now(),
        };
      }
      const response = await who
        .connect(provider)
        .sendTransaction({ to, data, value, ...(gas ? { gasLimit: gas } : {}) });
      let r;
      try {
        r = await response.wait(1, 180_000);
      } catch (e) {
        if (!e.receipt) throw e;
        r = e.receipt;
      }
      return {
        hash: r.hash,
        nonce: response.nonce,
        block: r.blockNumber,
        created: r.contractAddress,
        time: await chain.now(),
        ok: r.status === 1,
        gas: Number(r.gasUsed),
        error: r.status === 1 ? null : "0x",
      };
    },
    close: () => provider.destroy(),
  };
  return chain;
}
