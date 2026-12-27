// A whole chain inside the page. It runs the real compiled contracts, checks
// real signatures and charges real gas units; only the money is not real.
// Its clock can be moved forward, which no public chain allows.
import { createEVM } from "@ethereumjs/evm";
import { Common, Hardfork, Mainnet } from "@ethereumjs/common";
import { Account, createAddressFromString } from "@ethereumjs/util";
import { Transaction, getAddress, getBytes, hexlify } from "ethers";

const CHAIN_ID = 7710;
const GAS_LIMIT = 10_000_000n;
const word = (b) => hexlify(b);
const NOBODY = createAddressFromString(`0x${"0".repeat(40)}`);

export async function localChain({ time = Math.floor(Date.now() / 1000) } = {}) {
  const common = new Common({ chain: { ...Mainnet, chainId: CHAIN_ID }, hardfork: Hardfork.Prague });
  const evm = await createEVM({ common });
  const state = evm.stateManager;
  let now = time;
  let height = 1;
  let queue = Promise.resolve();

  // One thing at a time: a chain has one order.
  const inTurn = (work) => {
    const run = queue.then(work);
    queue = run.catch(() => {});
    return run;
  };
  const block = () => ({
    header: {
      number: BigInt(height),
      timestamp: BigInt(now),
      coinbase: NOBODY,
      gasLimit: 30_000_000n,
      baseFeePerGas: 0n,
      difficulty: 0n,
      prevRandao: new Uint8Array(32),
      getBlobGasPrice: () => 1n,
    },
  });
  const nonceOf = async (address) => Number((await state.getAccount(createAddressFromString(address)))?.nonce ?? 0n);

  const run = async (raw) => {
    const tx = Transaction.from(raw);
    if (Number(tx.chainId) !== CHAIN_ID) throw new Error("Signed for another chain");
    const caller = createAddressFromString(tx.from);
    if ((await nonceOf(tx.from)) !== tx.nonce) throw new Error("Out of order");
    height += 1;
    now += 1;
    const data = getBytes(tx.data);
    const zeros = data.reduce((n, b) => n + (b === 0 ? 1 : 0), 0);
    const tokens = zeros + (data.length - zeros) * 4;
    const base = 21000 + (tx.to ? 0 : 32000 + 2 * Math.ceil(data.length / 32)) + tokens * 4;
    for (let i = 1; i <= 17; i++) evm.journal.addAlwaysWarmAddress(i.toString(16).padStart(40, "0"));
    evm.journal.addAlwaysWarmAddress(tx.from.slice(2).toLowerCase());
    evm.journal.addAlwaysWarmAddress("0".repeat(40));
    if (tx.to) evm.journal.addAlwaysWarmAddress(tx.to.slice(2).toLowerCase());
    if (tx.to) {
      const account = (await state.getAccount(caller)) ?? new Account();
      account.nonce += 1n;
      await state.putAccount(caller, account);
    }
    const out = await evm.runCall({
      caller,
      origin: caller,
      to: tx.to ? createAddressFromString(tx.to) : undefined,
      data,
      value: tx.value,
      gasLimit: tx.gasLimit - BigInt(base),
      block: block(),
    });
    await evm.journal.cleanup();
    state.originalStorageCache?.clear();
    const { execResult: r } = out;
    const failed = Boolean(r.exceptionError);
    let gas = BigInt(base) + r.executionGasUsed;
    const refund = failed ? 0n : (r.gasRefund ?? 0n);
    gas -= refund < gas / 5n ? refund : gas / 5n;
    const floor = BigInt(21000 + tokens * 10);
    return {
      hash: tx.hash,
      nonce: tx.nonce,
      from: tx.from,
      to: tx.to,
      block: height,
      time: now,
      ok: !failed,
      gas: Number(gas > floor ? gas : floor),
      created: out.createdAddress ? getAddress(out.createdAddress.toString()) : null,
      error: failed ? hexlify(r.returnValue) : null,
      logs: failed
        ? []
        : (r.logs ?? []).map(([address, topics, d]) => ({
            address: getAddress(word(address)),
            topics: topics.map(word),
            data: word(d),
          })),
    };
  };

  const sign = async (signer, { to, data = "0x", value = 0n, gas = GAS_LIMIT }) =>
    signer.signTransaction({
      type: 2,
      chainId: CHAIN_ID,
      nonce: await nonceOf(signer.address),
      gasLimit: gas,
      maxFeePerGas: 0,
      maxPriorityFeePerGas: 0,
      to,
      data,
      value,
    });

  const chain = {
    kind: "local",
    chainId: CHAIN_ID,
    now: async () => now,
    height: async () => height,
    /** Signs a transaction, runs it and returns its receipt. A refusal is a receipt too. */
    send: (signer, tx) => inTurn(async () => run(await sign(signer, tx))),
    call: ({ to, data, from = `0x${"0".repeat(40)}`, gas = 30_000_000n }) =>
      inTurn(async () => {
        await evm.journal.checkpoint();
        const { execResult: r } = await evm.runCall({
          caller: createAddressFromString(from),
          to: createAddressFromString(to),
          data: getBytes(data),
          gasLimit: gas,
          block: block(),
          skipBalance: true,
        });
        await evm.journal.revert();
        await evm.journal.cleanup();
        if (r.exceptionError) throw Object.assign(new Error("Call refused"), { data: hexlify(r.returnValue) });
        return hexlify(r.returnValue);
      }),
    balance: async (address) => (await state.getAccount(createAddressFromString(address)))?.balance ?? 0n,
    /** Ether from nowhere. */
    fund: (address, value) =>
      inTurn(async () => {
        const a = createAddressFromString(address);
        const account = (await state.getAccount(a)) ?? new Account();
        account.balance += value;
        await state.putAccount(a, account);
      }),
    /** Moves the clock forward. */
    wait: (seconds) =>
      inTurn(async () => {
        now += Math.max(0, Math.round(seconds));
        height += 1;
      }),
    /** Runs something for real, then puts the whole chain back as it was. */
    trial: async (work) => {
      const before = [now, height];
      await inTurn(() => state.checkpoint());
      try {
        return await work(chain);
      } finally {
        await inTurn(() => state.revert());
        [now, height] = before;
      }
    },
  };
  return chain;
}
