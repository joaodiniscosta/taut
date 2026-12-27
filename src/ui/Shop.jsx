import { useState } from "react";
import { isAddress } from "ethers";
import { euro } from "../lib/money";
import { CONTROLS, DEALS } from "../session";
import { Hash } from "./Hash";
import { Help } from "./Help";

const code = (s) => ({ 200: "200 OK", 402: "402 Payment Required" })[s] ?? s;
/** The four messages of a purchase, as they went by. */
function Exchange({ x, state }) {
  const money = (v) => euro(BigInt(v));
  const { hostname, pathname } = new URL(x.url);
  const says = {
    asked: (s) => [
      `GET ${pathname}`,
      <>
        The agent asks {hostname} for it. The answer is {code(s.status)}.
      </>,
    ],
    price: (s) => [
      "PAYMENT-REQUIRED",
      <>
        {money(s.option.amount)}, to {x.to}.
      </>,
    ],
    signed: (s) => [
      "PAYMENT-SIGNATURE",
      <>
        The agent signs an order for that amount and that payee. It is good once, for {s.option.maxTimeoutSeconds}{" "}
        seconds, and needs no ether.
      </>,
    ],
    answered: (s) => [
      code(s.status),
      s.receipt?.success ? (
        <>
          The seller brought the order to the contract and was paid.{" "}
          <Hash value={s.receipt.transaction} explorer={state.place.explorer} />
        </>
      ) : (
        <>
          The contract refused the order: {(CONTROLS[s.receipt?.errorReason] ?? "contract").toLowerCase()}. Nothing was
          paid.
        </>
      ),
    ],
  };
  return (
    <ol className="exchange" key={x.id ?? x.url} aria-label={`Request to ${x.url}`}>
      {x.steps.map((s, i) => {
        const [head, text] = says[s.step](s);
        return (
          <li
            key={i}
            style={{ "--i": i }}
            className={`${i % 2 ? "in" : "out"}${s.step === "answered" && !s.receipt?.success ? " refused" : ""}`}
          >
            <b>{head}</b>
            <span>{text}</span>
          </li>
        );
      })}
    </ol>
  );
}

/** An API that charges for each request. Its price is as untrusted as any email. */
export function Shop({ session, state }) {
  const { shop } = session;
  const busy = Boolean(state.busy);
  const here = state.place.kind === "local";
  const [last] = state.purchases;
  return (
    <section className="shop">
      <div>
        <div className="head">
          <h2>Let it buy from an API</h2>
          <Help about="buying from an API">
            {shop.name} also sells a report through an API, for {euro(shop.price)}. With{" "}
            <a href="https://www.x402.org" target="_blank" rel="noreferrer">
              x402
            </a>
            , the API answers with a price, and the agent pays and asks again. A price is as untrusted as any email, so
            the same policy decides.
          </Help>
        </div>
        {here ? (
          <div className="actions">
            {DEALS.map((d, i) => (
              <button
                type="button"
                key={d.id}
                className={i ? "link" : "button second"}
                title={d.how}
                disabled={busy}
                onClick={() => session.purchase(d.id)}
              >
                {state.busy === "buying" && last?.deal === d.id ? "Buying…" : d.name}
              </button>
            ))}
          </div>
        ) : (
          <p className="note">
            The sellers of this demo only exist inside the page. An agent of yours can buy from real test APIs: see
            Connect.
          </p>
        )}
      </div>
      <div>
        {last ? (
          <>
            <p className="small">{DEALS.find((d) => d.id === last.deal).how}</p>
            <Exchange x={last} state={state} />
          </>
        ) : null}
      </div>
    </section>
  );
}

/** Somebody else who can stop the agent. */
export function Guardian({ session, state }) {
  const { guardian, closed, stopped } = state;
  if (guardian.kind === "none") return null;
  const mine = guardian.kind === "address";
  return (
    <section className="shop guardian">
      <div>
        <div className="head">
          <h2>The guardian</h2>
          <Help about="the guardian">
            A colleague, or a monitor that never sleeps. The guardian stops this policy with a signature, which costs
            nothing, and anybody can bring it to the contract. It cannot pay, approve or undo.
          </Help>
        </div>
      </div>
      <div>
        {stopped ? (
          <p className="note">Stopped for good. Not even you can bring this policy back. Sign a new one to go on.</p>
        ) : mine ? (
          <p>
            {guardian.address.slice(0, 8)}…{guardian.address.slice(-4)} is the guardian.{" "}
            {state.place.kind === "wallet"
              ? "Connect has the link to send."
              : "On a public test network, Connect has a link to send."}
          </p>
        ) : (
          <div className="actions">
            <button
              type="button"
              className="button stop"
              disabled={closed || state.busy === "signing"}
              onClick={() => session.guardianStops()}
            >
              Stop it as the guardian
            </button>
          </div>
        )}
      </div>
    </section>
  );
}

/** An agent of the owner's own asks through its MCP client, and this is where the owner lets a payment through. */
export function Approve({ session, state }) {
  const asking = state.permissions
    .map((p, i) => ({ p, i }))
    .filter(({ i }) => {
      const t = session.policy.grant.permissions[i];
      return t.approvalAfter < t.limit;
    });
  const [which, setWhich] = useState(asking[0]?.i ?? 0);
  const [to, setTo] = useState("");
  const [amount, setAmount] = useState("");
  const [done, setDone] = useState(null);
  if (state.place.kind !== "wallet" || !asking.length || state.closed) return null;
  const { payees, anyone } = state.permissions[which];
  const payee = anyone ? to.trim() : (payees.find((x) => x.address === to)?.address ?? payees[0].address);
  const n = Number(amount.replace(",", "."));
  const send = async (e) => {
    e.preventDefault();
    setDone(null);
    const x = `${euro(n)} to ${payee}`;
    await session.approvePayment(which, payee, n);
    if (!session.state.problem) setDone(x);
  };
  return (
    <section className="shop approve">
      <div>
        <div className="head">
          <h2>Approve a payment</h2>
          <Help about="approving a payment">
            When an agent outside this page asks for more than it may pay by itself, let that one payment through here.
            It is good once, for fifteen minutes, and the limit of the period still holds.
          </Help>
        </div>
      </div>
      <form onSubmit={send}>
        <label>
          Permission
          <select
            value={which}
            onChange={(e) => {
              setWhich(Number(e.target.value));
              setTo("");
            }}
          >
            {asking.map(({ p, i }) => (
              <option key={i} value={i}>
                {p.label}
              </option>
            ))}
          </select>
        </label>
        <label>
          Payee
          {anyone ? (
            <input
              value={to}
              placeholder="0x…"
              maxLength="42"
              spellCheck="false"
              onChange={(e) => setTo(e.target.value)}
            />
          ) : (
            <select value={payee} onChange={(e) => setTo(e.target.value)}>
              {payees.map((x) => (
                <option key={x.address} value={x.address}>
                  {x.name}, {x.address}
                </option>
              ))}
            </select>
          )}
        </label>
        <label>
          Amount in euros
          <input inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value)} />
        </label>
        <button className="button second" disabled={Boolean(state.busy) || !(n > 0) || !isAddress(payee)}>
          {state.busy === "approving" ? "Look at your wallet…" : "Approve once"}
        </button>
        {done && (
          <p className="small" role="status">
            Approved: {done}.
          </p>
        )}
      </form>
    </section>
  );
}
