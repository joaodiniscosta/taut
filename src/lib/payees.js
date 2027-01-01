// Payees have names; the chain has addresses. In a test each name ends in .test
// and always leads to the same address, which nobody has the key to. A real
// address can be used as it is.
import { getAddress, isAddress, keccak256, toUtf8Bytes } from "ethers";

const TITLES = /^(dona|don|dom|sr|sra|senhor|senhora|mr|mrs|ms|miss|dr|the|my)\.?\s+/i;
export const plain = (s) =>
  s
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase();
export const handleOf = (name) => {
  if (isAddress(name.trim())) return getAddress(name.trim());
  const slug = plain(name.trim().replace(/\.test$/i, ""))
    .replace(TITLES, "")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "");
  return `${slug || "someone"}.test`;
};
/** Something that starts like an address and is not one: cut short, or with a letter wrong. It must never become a name. */
export const badAddress = (name) => /^\s*0x/i.test(name) && !isAddress(name.trim());
export const addressOf = (handle) =>
  isAddress(handle) ? getAddress(handle) : getAddress(`0x${keccak256(toUtf8Bytes(`taut:${plain(handle)}`)).slice(26)}`);
/** An address, short enough to read. */
export const short = (a) => `${a.slice(0, 8)}…${a.slice(-4)}`;
export const payee = (name) => {
  const handle = handleOf(name);
  const real = isAddress(handle);
  return { name: real ? `${handle.slice(0, 6)}…${handle.slice(-4)}` : name.trim(), handle, address: addressOf(handle) };
};
