import { useState } from "react";
import { isAddress } from "ethers";
import { euro, periodOf } from "../lib/money";
import { Amount } from "./Amount";

/** Whether the owner can be asked for something under this permission. */
export const asks = ({ p, revoked, expired }) => p.approvalAfter < p.limit && !revoked && !expired;

/** Lets one payment through that is above what the agent may pay by itself. Nothing at all when no permission asks. */
export function Approve({ rows, nameOf = (a) => a, busy, working, onApprove, children }) {
  const asking = rows.map((r, i) => ({ ...r, i })).filter(asks);
  const [which, setWhich] = useState(null);
  const [to, setTo] = useState("");
  const [amount, setAmount] = useState(null);
  if (!asking.length) return null;
  const { i, p } = asking.find((x) => x.i === which) ?? asking[0];
  const payee = p.anyone ? to.trim() : p.payees.includes(to) ? to : p.payees[0];
  return (
    <form
      className="approve-one"
      onSubmit={(e) => {
        e.preventDefault();
        onApprove(i, payee, amount);
      }}
    >
      {children}
      <label>
        Permission
        <select
          value={i}
          onChange={(e) => {
            setWhich(Number(e.target.value));
            setTo("");
          }}
        >
          {asking.map((x) => (
            <option key={x.i} value={x.i}>
              {x.label ?? `${euro(x.p.limit)} ${periodOf(x.p.period).each}`}
            </option>
          ))}
        </select>
      </label>
      <label>
        Payee
        {p.anyone ? (
          <input
            value={to}
            placeholder="0x…"
            maxLength="42"
            spellCheck="false"
            onChange={(e) => setTo(e.target.value)}
          />
        ) : (
          <select value={payee} onChange={(e) => setTo(e.target.value)}>
            {p.payees.map((a) => (
              <option key={a} value={a}>
                {nameOf(a)}
              </option>
            ))}
          </select>
        )}
      </label>
      <label>
        Amount in euros
        <Amount label="Amount in euros" value={amount} onChange={setAmount} empty="0" />
      </label>
      <button className="button second" disabled={busy || !(amount > 0) || !isAddress(payee)}>
        {working ? "Look at your wallet…" : "Approve once"}
      </button>
    </form>
  );
}
