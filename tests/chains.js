// The same tests run on two chains: the one inside the page, and a full node.
import { spawn } from "node:child_process";
import { JsonRpcProvider, Wallet } from "ethers";
import { localChain } from "../src/chain/local";

export const START = 1_800_000_000;

export async function nodeChain() {
  const port = 8900 + (process.pid % 700);
  const anvil = spawn(
    process.execPath,
    [
      "node_modules/@foundry-rs/anvil/bin.mjs",
      "--port",
      String(port),
      "--silent",
      "--hardfork",
      "prague",
      "--chain-id",
      "7710",
      "--timestamp",
      String(START),
      "--gas-limit",
      "300000000",
      "--base-fee",
      "0",
      "--gas-price",
      "0",
    ],
    { stdio: "ignore", detached: true },
  );
  const provider = new JsonRpcProvider(`http://127.0.0.1:${port}`, 7710, {
    staticNetwork: true,
    batchMaxCount: 1,
    cacheTimeout: -1,
  });
  for (let i = 0; ; i++) {
    try {
      await provider.send("eth_chainId", []);
      break;
    } catch (e) {
      if (i > 80) throw e;
      await new Promise((r) => {
        setTimeout(r, 100);
      });
    }
  }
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
        if (!r)
          await new Promise((next) => {
            setTimeout(next, 15);
          });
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
    close: () => {
      provider.destroy();
      process.kill(-anvil.pid);
    },
  };
  return chain;
}

export const pageChain = () => localChain({ time: START });
export const wallet = (n) => new Wallet(`0x${(n + 1).toString(16).padStart(64, "0")}`);
