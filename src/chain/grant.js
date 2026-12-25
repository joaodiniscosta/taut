// A grant: one account, one agent, and what the agent is allowed to pay.
import { AbiCoder, Interface, TypedDataEncoder, ZeroAddress, ZeroHash, concat, getAddress, hexlify, keccak256, randomBytes, solidityPacked } from "ethers";
import contracts from "./contracts.json";

export const abis = Object.fromEntries(Object.entries(contracts).map(([n, c]) => [n, new Interface(c.abi)]));
export const bytecode = Object.fromEntries(Object.entries(contracts).map(([n, c]) => [n, c.bytecode]));
const coder = AbiCoder.defaultAbiCoder();

export const TYPES = {
  Grant: [{ name: "account", type: "address" }, { name: "agent", type: "address" }, { name: "permissions", type: "Permission[]" }, { name: "epoch", type: "uint256" }, { name: "salt", type: "uint256" }],
  Permission: [
    { name: "token", type: "address" }, { name: "payees", type: "bytes32" }, { name: "limit", type: "uint128" }, { name: "perPayment", type: "uint128" },
    { name: "approvalAfter", type: "uint128" }, { name: "period", type: "uint40" }, { name: "start", type: "uint40" }, { name: "end", type: "uint40" },
  ],
};
const PERMISSION = `tuple(${TYPES.Permission.map((f) => `${f.type} ${f.name}`).join(",")})`;
const GRANT = `tuple(address account,address agent,${PERMISSION}[] permissions,uint256 epoch,uint256 salt)`;
export const FOREVER = 2 ** 40 - 1;
export const ANYONE = `0x${"f".repeat(64)}`; // a list of payees that is not a list

export const domain = (chainId, manager) => ({ name: "LimitManager", version: "1", chainId, verifyingContract: manager });
export const digestOf = (chainId, manager, grant) => TypedDataEncoder.hash(domain(chainId, manager), TYPES, grant);
export const signGrant = (signer, chainId, manager, grant) => signer.signTypedData(domain(chainId, manager), TYPES, grant);

// Who can be paid: a Merkle tree, so that a long list costs the same to sign as a short one.
const leaf = (a) => keccak256(keccak256(coder.encode(["address"], [a])));
const pair = (a, b) => keccak256(BigInt(a) < BigInt(b) ? concat([a, b]) : concat([b, a]));
const layers = (payees) => {
  const out = [[...new Set(payees.map(getAddress))].map(leaf).sort((a, b) => (BigInt(a) < BigInt(b) ? -1 : 1))];
  while (out.at(-1).length > 1) {
    const l = out.at(-1);
    out.push(Array.from({ length: Math.ceil(l.length / 2) }, (_, i) => (i * 2 + 1 < l.length ? pair(l[i * 2], l[i * 2 + 1]) : l[i * 2])));
  }
  return out;
};
/** `null` is anyone, and has to be said. An empty list is a mistake, never a way to say anyone. */
export const rootOf = (payees) => {
  if (payees === null) return ANYONE;
  if (!payees?.length) throw new Error("A permission needs at least one payee");
  return layers(payees).at(-1)[0];
};
export const proofOf = (payees, payee) => {
  if (!payees?.length) return [];
  const all = layers(payees);
  let i = all[0].indexOf(leaf(payee));
  if (i < 0) return [];
  const proof = [];
  for (const l of all.slice(0, -1)) { const j = i ^ 1; if (j < l.length) proof.push(l[j]); i >>= 1; }
  return proof;
};

/** What the agent sends to use one permission: a payment, with the proof that it may. */
export const redeemData = ({ grant, signature, index, payees, token, payee, amount }) => {
  const context = coder.encode([GRANT, "bytes", "uint256", "bytes32[]"], [grant, signature, index, proofOf(payees, payee)]);
  const execution = token === ZeroAddress
    ? solidityPacked(["address", "uint256"], [payee, amount])
    : solidityPacked(["address", "uint256", "bytes"], [token, 0, abis.TestToken.encodeFunctionData("transfer", [payee, amount])]);
  return abis.LimitManager.encodeFunctionData("redeemDelegations", [[context], [ZeroHash], [execution]]);
};

/** Reads the reason out of a payment that was refused. */
export const reasonOf = (data) => {
  if (!data || data === "0x") return { name: "Failed", args: [] };
  for (const i of Object.values(abis)) { try { const e = i.parseError(data); if (e) return { name: e.name, args: [...e.args] }; } catch { /* another contract's error */ } }
  return { name: "Failed", args: [] };
};

export const newSalt = () => BigInt(hexlify(randomBytes(32)));
