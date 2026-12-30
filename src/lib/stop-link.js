// A link that lets a guardian stop a policy, and one that carries the signed
// order. What they hold is public: it is after the #, so it does not even reach
// the server of the page.
import { getAddress, isAddress, recoverAddress } from "ethers";
import { digestOf } from "../chain/grant";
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
    const g = r.grant;
    const number = (v, bits) => {
      const n = BigInt(v);
      if (n < 0n || n >= 1n << BigInt(bits)) throw new Error();
      return n;
    };
    const address = (a) => {
      if (!isAddress(a)) throw new Error();
      return getAddress(a);
    };
    if (!NETWORKS[r.chainId] || !Array.isArray(g.permissions) || !g.permissions.length || g.permissions.length > 8)
      throw new Error();
    const permissions = g.permissions.map((p) => {
      if (typeof p.anyone !== "boolean" || !Array.isArray(p.payees) || p.payees.length > 64) throw new Error();
      return {
        token: address(p.token),
        payees: p.payees.map(address),
        anyone: p.anyone,
        limit: number(p.limit, 128),
        perPayment: number(p.perPayment, 128),
        approvalAfter: number(p.approvalAfter, 128),
        period: Number(number(p.period, 40)),
        start: Number(number(p.start, 40)),
        end: Number(number(p.end, 40)),
      };
    });
    const grant = {
      account: address(g.account),
      agent: address(g.agent),
      guardian: address(g.guardian),
      permissions,
      epoch: number(g.epoch, 256),
      salt: number(g.salt, 256),
    };
    const manager = address(r.manager);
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
