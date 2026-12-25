// Payees have names; the chain has addresses. In a test each name ends in .test
// and always leads to the same address, which nobody has the key to.
import { getAddress, keccak256, toUtf8Bytes } from "ethers";

const TITLES = /^(dona|don|dom|sr|sra|senhor|senhora|mr|mrs|ms|miss|dr|the|my)\.?\s+/i;
export const plain = (s) => s.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
export const handleOf = (name) => {
  const slug = plain(name.trim().replace(/\.test$/i, "")).replace(TITLES, "").replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
  return `${slug || "someone"}.test`;
};
export const addressOf = (handle) => getAddress(`0x${keccak256(toUtf8Bytes(`taut:${plain(handle)}`)).slice(26)}`);
export const payee = (name) => { const handle = handleOf(name); return { name: name.trim(), handle, address: addressOf(handle) }; };
