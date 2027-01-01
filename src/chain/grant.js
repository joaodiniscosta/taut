// A policy: one account, one agent, and what the agent is allowed to pay.
import {
  AbiCoder,
  Interface,
  TypedDataEncoder,
  ZeroAddress,
  ZeroHash,
  concat,
  getAddress,
  hexlify,
  keccak256,
  randomBytes,
  solidityPacked,
  zeroPadValue,
} from "ethers";
import contracts from "./contracts.json";

export const abis = Object.fromEntries(Object.entries(contracts).map(([n, c]) => [n, new Interface(c.abi)]));
export const bytecode = Object.fromEntries(Object.entries(contracts).map(([n, c]) => [n, c.bytecode]));
const coder = AbiCoder.defaultAbiCoder();

// What the owner's wallet shows. Every payee is in it, by address: nothing has to be taken on trust.
export const TYPES = {
  Policy: [
    { name: "account", type: "address" },
    { name: "agent", type: "address" },
    { name: "guardian", type: "address" },
    { name: "permissions", type: "Permission[]" },
    { name: "epoch", type: "uint256" },
    { name: "salt", type: "uint256" },
  ],
  Permission: [
    { name: "token", type: "address" },
    { name: "payees", type: "address[]" },
    { name: "anyone", type: "bool" },
    { name: "limit", type: "uint128" },
    { name: "perPayment", type: "uint128" },
    { name: "approvalAfter", type: "uint128" },
    { name: "period", type: "uint40" },
    { name: "start", type: "uint40" },
    { name: "end", type: "uint40" },
  ],
};
/** One payment, signed by the agent, that somebody else can bring to the chain. */
export const ORDER = {
  Order: [
    { name: "policy", type: "bytes32" },
    { name: "permission", type: "uint256" },
    { name: "payee", type: "address" },
    { name: "amount", type: "uint256" },
    { name: "redeemer", type: "address" },
    { name: "until", type: "uint256" },
    { name: "nonce", type: "uint256" },
  ],
};
/** The end of a policy, signed by its guardian or its owner. */
export const STOP = { Stop: [{ name: "policy", type: "bytes32" }] };

// The contract gets the hash of each list, and the whole list only of the permission in use.
const PERMISSION = `tuple(${TYPES.Permission.map((f) => `${f.type === "address[]" ? "bytes32" : f.type} ${f.name}`).join(",")})`;
const POLICY = `tuple(address account,address agent,address guardian,${PERMISSION}[] permissions,uint256 epoch,uint256 salt)`;
export const FOREVER = 2 ** 40 - 1;

export const domain = (chainId, manager) => ({ name: "Taut", version: "1", chainId, verifyingContract: manager });
export const digestOf = (chainId, manager, grant) => TypedDataEncoder.hash(domain(chainId, manager), TYPES, grant);
export const signGrant = (signer, chainId, manager, grant) =>
  signer.signTypedData(domain(chainId, manager), TYPES, grant);
export const signStop = (signer, chainId, manager, digest) =>
  signer.signTypedData(domain(chainId, manager), STOP, { policy: digest });

const numberIn = (v, bits) => {
  const n = BigInt(v);
  if (n < 0n || n >= 1n << BigInt(bits)) throw new Error("That number does not fit");
  return n;
};
/** Reads a policy that was signed somewhere else, out of a file or a link. Everything in it is checked: it may come from anybody. */
export function readGrant(g) {
  if (!Array.isArray(g.permissions) || !g.permissions.length || g.permissions.length > 8)
    throw new Error("A policy has from 1 to 8 permissions");
  return {
    account: getAddress(g.account),
    agent: getAddress(g.agent),
    guardian: getAddress(g.guardian),
    permissions: g.permissions.map((p) => {
      if (typeof p.anyone !== "boolean" || !Array.isArray(p.payees) || p.payees.length > 64)
        throw new Error("That is not a permission");
      return {
        token: getAddress(p.token),
        payees: p.payees.map(getAddress),
        anyone: p.anyone,
        limit: numberIn(p.limit, 128),
        perPayment: numberIn(p.perPayment, 128),
        approvalAfter: numberIn(p.approvalAfter, 128),
        period: Number(numberIn(p.period, 40)),
        start: Number(numberIn(p.start, 40)),
        end: Number(numberIn(p.end, 40)),
      };
    }),
    epoch: numberIn(g.epoch, 256),
    salt: numberIn(g.salt, 256),
  };
}

/** The list as it is signed. `null` is anyone, and has to be said. An empty list is a mistake, never a way to say anyone. */
export const listOf = (payees) => {
  if (payees === null) return { payees: [], anyone: true };
  if (!payees?.length) throw new Error("A permission needs at least one payee");
  return { payees: [...new Set(payees.map(getAddress))], anyone: false };
};
export const hashOf = (payees) => keccak256(concat(payees.map((a) => zeroPadValue(a, 32))));
/** The policy in the shape that the contract reads. */
export const onChain = (grant) => ({
  ...grant,
  permissions: grant.permissions.map((p) => ({ ...p, payees: hashOf(p.payees) })),
});

/** The agent signs one payment for somebody else to bring. It is good once, until `until`, and only for `redeemer` if there is one. */
export async function signOrder(
  agent,
  chainId,
  manager,
  digest,
  { index, payee, amount, redeemer = ZeroAddress, until, nonce = newSalt() },
) {
  const signature = await agent.signTypedData(domain(chainId, manager), ORDER, {
    policy: digest,
    permission: index,
    payee,
    amount,
    redeemer,
    until,
    nonce,
  });
  return coder.encode(["address", "uint256", "uint256", "bytes"], [redeemer, until, nonce, signature]);
}

/** What the contract writes down when it pays an order. */
export const orderId = (chainId, manager, digest, { index, payee, amount, order }) => {
  const [redeemer, until, nonce] = coder.decode(["address", "uint256", "uint256", "bytes"], order);
  return TypedDataEncoder.hash(domain(chainId, manager), ORDER, {
    policy: digest,
    permission: index,
    payee,
    amount,
    redeemer,
    until,
    nonce,
  });
};

/** ERC-7710: what allows one payment. Without an order, only the agent itself can use it. */
export const contextOf = ({ grant, signature, index, order = "0x" }) =>
  coder.encode(
    [POLICY, "bytes", "uint256", "address[]", "bytes"],
    [onChain(grant), signature, index, grant.permissions[index]?.payees ?? [], order],
  );
/** Who may bring the order inside a context. `null` is anybody, or a context without an order. */
export const carrierOf = (context) => {
  try {
    const order = coder.decode([POLICY, "bytes", "uint256", "address[]", "bytes"], context)[4];
    const [redeemer] = coder.decode(["address", "uint256", "uint256", "bytes"], order);
    return redeemer === ZeroAddress ? null : getAddress(redeemer);
  } catch {
    return null;
  }
};
export const executionOf = (token, payee, amount) =>
  token === ZeroAddress
    ? solidityPacked(["address", "uint256"], [payee, amount])
    : solidityPacked(
        ["address", "uint256", "bytes"],
        [token, 0, abis.TestToken.encodeFunctionData("transfer", [payee, amount])],
      );
/** What is sent to use one permission. */
export const redeemData = ({ grant, signature, index, token, payee, amount, order }) =>
  abis.LimitManager.encodeFunctionData("redeemDelegations", [
    [contextOf({ grant, signature, index, order })],
    [ZeroHash],
    [executionOf(token, payee, amount)],
  ]);

/** Reads the reason out of a payment that was refused. */
export const reasonOf = (data) => {
  if (!data || data === "0x") return { name: "Failed", args: [] };
  for (const i of Object.values(abis)) {
    try {
      const e = i.parseError(data);
      if (e) return { name: e.name, args: [...e.args] };
    } catch {
      /* another contract's error */
    }
  }
  return { name: "Failed", args: [] };
};

export const newSalt = () => BigInt(hexlify(randomBytes(32)));
