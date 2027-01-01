// A link that lets a guardian stop a policy, and one that carries the signed
// order. What they hold is public: it is after the #, so it does not even reach
// the server of the page.
import { getAddress, recoverAddress } from "ethers";
import { digestOf, readGrant } from "../chain/grant";
import { NETWORKS } from "../chain/networks";

const pack = (o) =>
  btoa(
    String.fromCharCode(
      ...new TextEncoder().encode(JSON.stringify(o, (_, v) => (typeof v === "bigint" ? String(v) : v))),
    ),
  )
    .replace(/\+/g, "-")
    .replace(/\//g, "_")
    .replace(/=+$/, "");
const unpack = (s) =>
  JSON.parse(
    new TextDecoder().decode(Uint8Array.from(atob(s.replace(/-/g, "+").replace(/_/g, "/")), (c) => c.charCodeAt(0))),
  );
export const linkOf = (request, page = `${location.origin}${location.pathname}`) => `${page}#stop=${pack(request)}`;

/** Reads a link and checks everything in it: it may come from anybody. */
export function readLink(hash) {
  const m = /^#stop=([\w-]{1,60000})$/.exec(hash ?? "");
  if (!m) return null;
  try {
    const r = unpack(m[1]);
    if (!NETWORKS[r.chainId]) throw new Error();
    const grant = readGrant(r.grant);
    const manager = getAddress(r.manager);
    // `signature` is of whoever stops the policy, and `signed` is the owner's under the policy itself: it shows that the policy is real.
    for (const s of [r.signature, r.signed]) if (s !== undefined && !/^0x[0-9a-f]{130}$/i.test(s)) throw new Error();
    return {
      chainId: r.chainId,
      manager,
      grant,
      digest: digestOf(r.chainId, manager, grant),
      signature: r.signature,
      signed: r.signed,
    };
  } catch {
    return { broken: true };
  }
}

/** Who signed the policy, worked out here and not asked to anybody: an account can be made to say that every signature is good. */
export function signerOf({ chainId, manager, grant, signed }) {
  try {
    return recoverAddress(digestOf(chainId, manager, grant), signed);
  } catch {
    return null;
  }
}
