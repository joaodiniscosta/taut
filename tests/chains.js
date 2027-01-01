// The same tests run on two chains: the one inside the page, and a full node.
import { spawn } from "node:child_process";
import { setTimeout as sleep } from "node:timers/promises";
import { JsonRpcProvider, Wallet } from "ethers";
import { localChain } from "../src/chain/local";

export const START = 1_800_000_000;

/** A full node for one file of tests: nothing runs until `start`, which answers with its accounts. */
export function node({ chainId = 31337, flags = [] } = {}) {
  const port = 10_000 + (process.pid % 22_000); // each file has a process of its own
  const url = `http://127.0.0.1:${port}`;
  const provider = new JsonRpcProvider(url, chainId, { staticNetwork: true, batchMaxCount: 1, cacheTimeout: -1 });
  let anvil;
  return {
    url,
    provider,
    async start() {
      const args = ["node_modules/@foundry-rs/anvil/bin.mjs", "--port", String(port), "--silent", ...flags];
      anvil = spawn(process.execPath, args, { stdio: "ignore", detached: true });
      for (let i = 0; ; i++) {
        try {
          return await provider.send("eth_accounts", []);
        } catch (e) {
          if (i > 100) throw e;
          await sleep(100);
        }
      }
    },
    close() {
      provider.destroy();
      process.kill(-anvil.pid);
    },
  };
}

export async function nodeChain() {
  const { provider, start, close } = node({
    chainId: 7710,
    flags:
      `--hardfork prague --chain-id 7710 --timestamp ${START} --gas-limit 300000000 --base-fee 0 --gas-price 0`.split(
        " ",
      ),
  });
  await start();
  let now = START;
  const at = async () => {
    now += 1;
    await provider.send("evm_setNextBlockTimestamp", [now]);
  };
  const chain = {
    kind: "node",
    chainId: 7710,
    now: async () => now,
    height: () => provider.getBlockNumber(),
    async send(signer, tx) {
      await at();
      const nonce = await provider.getTransactionCount(signer.address);
      const raw = await signer.signTransaction({
        type: 2,
        chainId: 7710,
        nonce,
        gasLimit: 10_000_000,
        maxFeePerGas: 0,
        maxPriorityFeePerGas: 0,
        data: "0x",
        value: 0n,
        ...tx,
      });
      const hash = await provider.send("eth_sendRawTransaction", [raw]);
      let r = null;
      while (!r) {
        r = await provider.getTransactionReceipt(hash);
        if (!r) await sleep(15);
      }
      let error = null;
      if (!r.status) {
        try {
          await provider.call({
            from: signer.address,
            to: tx.to,
            data: tx.data,
            value: tx.value,
            blockTag: r.blockNumber,
          });
          error = "0x";
        } catch (e) {
          error = e.data;
        }
      }
      return {
        hash,
        nonce,
        from: signer.address,
        to: tx.to,
        block: r.blockNumber,
        time: now,
        ok: Boolean(r.status),
        gas: Number(r.gasUsed),
        created: r.contractAddress,
        error,
        logs: r.logs.map(({ address, topics, data }) => ({ address, topics, data })),
      };
    },
    call: ({ to, data, from }) => provider.call({ to, data, from }),
    balance: (a) => provider.getBalance(a),
    async fund(a, value) {
      await provider.send("anvil_setBalance", [a, `0x${((await provider.getBalance(a)) + value).toString(16)}`]);
    },
    async wait(seconds) {
      now += Math.round(seconds);
      await provider.send("evm_setNextBlockTimestamp", [now]);
      await provider.send("evm_mine", []);
    },
    close,
  };
  return chain;
}

export const pageChain = () => localChain({ time: START });
export const wallet = (n) => new Wallet(`0x${(n + 1).toString(16).padStart(64, "0")}`);
