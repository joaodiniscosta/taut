// x402, version 2: an API answers "402 Payment Required" with its price, the
// client asks again with a payment, and somebody (the facilitator) settles it.
// Here the payment is an ERC-7710 permission context, which the standard calls
// assetTransferMethod "erc7710". The agent signs an order for exactly that
// price to exactly that payee, and the limit manager checks it like any other.
// https://github.com/x402-foundation/x402/blob/main/specs/schemes/exact/scheme_exact_evm.md
import { ZeroHash, getAddress, isAddress } from "ethers";
import { abis, carrierOf, executionOf, reasonOf } from "../chain/grant";
import { friendly } from "../lib/friendly";

export const HEADERS = { required: "PAYMENT-REQUIRED", payment: "PAYMENT-SIGNATURE", settled: "PAYMENT-RESPONSE" };
export const encode = (o) => btoa(String.fromCharCode(...new TextEncoder().encode(JSON.stringify(o))));
export const decode = (s) => JSON.parse(new TextDecoder().decode(Uint8Array.from(atob(s), (c) => c.charCodeAt(0))));
export const networkOf = (chainId) => `eip155:${chainId}`;
const refuse = (code, message) => Object.assign(friendly(message), { code });

/** Picks the option that this account can pay, and checks it before anything is signed. */
export function chooseOption(required, { chainId, token, most }) {
  if (required?.x402Version !== 2 || !Array.isArray(required.accepts))
    throw refuse("unreadable", "The price came in a form that is not x402 version 2.");
  const fits = required.accepts.filter(
    (o) =>
      o?.scheme === "exact" &&
      o.network === networkOf(chainId) &&
      isAddress(o.asset ?? "") &&
      getAddress(o.asset) === getAddress(token) &&
      isAddress(o.payTo ?? "") &&
      o.extra?.assetTransferMethod === "erc7710" &&
      /^[1-9]\d{0,38}$/.test(String(o.amount)),
  );
  if (!fits.length) throw refuse("no-option", "The seller takes no payment that this account can make.");
  const named = (o) => (isAddress(o.extra.facilitators?.[0] ?? "") ? 0 : 1); // an order for one carrier cannot be brought by somebody else first
  const option = fits.sort((a, b) => named(a) - named(b) || (BigInt(a.amount) < BigInt(b.amount) ? -1 : 1))[0];
  if (most !== undefined && BigInt(option.amount) > most)
    throw refuse("too-dear", "The seller asks for more than you said it may cost.");
  return option;
}

/**
 * Asks for something and pays for it if it has a price. `sign(option)` answers
 * with { delegationManager, permissionContext, delegator }. `tell` hears every step.
 */
export async function buy({ fetch, url, init = {}, chainId, token, most, sign, tell = () => {} }) {
  const first = await fetch(url, init);
  tell({ step: "asked", url, status: first.status });
  if (first.status !== 402) return { response: first, option: null, receipt: null };
  const header = first.headers.get(HEADERS.required);
  if (!header) throw refuse("unreadable", "The seller wants to be paid but does not say how much.");
  let required;
  try {
    required = decode(header);
  } catch {
    throw refuse("unreadable", "The price could not be read.");
  }
  const option = chooseOption(required, { chainId, token, most });
  tell({ step: "price", option });
  const payload = await sign(option);
  tell({ step: "signed", option });
  const second = await fetch(url, {
    ...init,
    headers: {
      ...init.headers,
      [HEADERS.payment]: encode({ x402Version: 2, resource: required.resource, accepted: option, payload }),
    },
  });
  const settled = second.headers.get(HEADERS.settled);
  let receipt = null;
  try {
    receipt = settled ? decode(settled) : null;
  } catch {
    /* it did not say */
  }
  tell({ step: "answered", status: second.status, receipt });
  return { response: second, option, receipt };
}

const GAS = 700_000n; // more than any policy needs to pay. The account belongs to the buyer, and could burn all it is given

/**
 * A seller with its own facilitator, as a function from Request to Response.
 * It settles against its own price, never against what the client says it accepted,
 * only with the limit manager it knows, and only with an order that nobody else can bring first.
 */
export function seller({
  chain,
  chainId = chain.chainId,
  manager,
  carrier,
  token,
  payTo,
  amount,
  description = "",
  seconds = 60,
  content,
}) {
  const option = {
    scheme: "exact",
    network: networkOf(chainId),
    amount: String(amount),
    asset: token,
    payTo,
    maxTimeoutSeconds: seconds,
    extra: { assetTransferMethod: "erc7710", facilitators: [carrier.address] },
  };
  const say = (status, body, headers = {}) =>
    new Response(typeof body === "string" ? body : JSON.stringify(body), {
      status,
      headers: { "content-type": "application/json", ...headers },
    });
  return async (request) => {
    const required = (error) => {
      const r = {
        x402Version: 2,
        error,
        resource: { url: request.url, description, mimeType: "application/json" },
        accepts: [option],
      };
      return say(402, r, { [HEADERS.required]: encode(r) });
    };
    const header = request.headers.get(HEADERS.payment);
    if (!header) return required(`${HEADERS.payment} header is required`);
    let p;
    try {
      p = decode(header).payload;
      if (
        !isAddress(p.delegationManager) ||
        !/^0x([0-9a-f]{2})+$/i.test(p.permissionContext) ||
        !isAddress(p.delegator)
      )
        throw new Error();
    } catch {
      return say(400, { error: "The payment could not be read" });
    }
    const failed = (reason) =>
      say(
        402,
        { error: reason },
        {
          [HEADERS.settled]: encode({
            success: false,
            errorReason: reason,
            transaction: "",
            network: option.network,
            payer: p.delegator,
          }),
          [HEADERS.required]: encode({
            x402Version: 2,
            error: reason,
            resource: { url: request.url, description, mimeType: "application/json" },
            accepts: [option],
          }),
        },
      );
    const data = abis.LimitManager.encodeFunctionData("redeemDelegations", [
      [p.permissionContext],
      [ZeroHash],
      [executionOf(token, payTo, amount)],
    ]);
    if (getAddress(p.delegationManager) !== getAddress(manager)) return failed("UnknownManager"); // any other contract could do anything with the fee that this seller pays
    if (carrierOf(p.permissionContext) !== getAddress(carrier.address)) return failed("OrderNotForYou");
    // Try it first, for free. That the call works is not enough: the money has to arrive.
    try {
      await chain.call({ from: carrier.address, to: manager, data, gas: GAS });
    } catch (error) {
      return failed(reasonOf(error.data ?? error.info?.error?.data).name);
    }
    const receipt = await chain.send(carrier, { to: manager, data, gas: GAS });
    if (!receipt.ok) return failed(reasonOf(receipt.error).name);
    // Only what this very transaction moved counts, not a payment of somebody else at the same time.
    const moved = receipt.logs
      .filter((l) => getAddress(l.address) === getAddress(token))
      .map((l) => abis.TestToken.parseLog(l))
      .filter((e) => e?.name === "Transfer" && e.args[1] === getAddress(payTo));
    if (moved.reduce((n, e) => n + e.args[2], 0n) < BigInt(amount)) return failed("NothingArrived");
    return say(200, content, {
      [HEADERS.settled]: encode({
        success: true,
        transaction: receipt.hash,
        network: option.network,
        payer: p.delegator,
      }),
    });
  };
}
