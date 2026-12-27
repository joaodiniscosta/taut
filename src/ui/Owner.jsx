import { useEffect, useState } from "react";
import { isAddress } from "ethers";
import { dayOf, euro, periodOf, toMoney } from "../lib/money";

const short = (a) => `${a.slice(0, 8)}…${a.slice(-4)}`;
/** The owner, back after the tab was closed: the same switches as in the page, with only the link and the wallet. */
export function Owner({ request, onOpen }) {
  const [w, setW] = useState(null);
  const [seen, setSeen] = useState(null);
  const [work, setWork] = useState(null);
  const [problem, setProblem] = useState(null);
  const [done, setDone] = useState(null);
  const run = async (what, act, says) => {
    setProblem(null);
    setDone(null);
    setWork(what);
    try {
      await act();
      if (says) setDone(says);
    } catch (error) {
      if (!error.friendly) console.error(error);
      setProblem(error.friendly ? error.message : "It did not work. Look again before you try once more.");
    } finally {
      setWork(null);
    }
  };
  const connect = () =>
    run("connect", async () => {
      const { ownerWith } = await import("../chain/stop");
      const o = await ownerWith(request);
      setSeen(await o.look());
      setW(o);
    });
  const over = seen?.over;
  useEffect(() => {
    if (seen) onOpen(Boolean(over));
  }, [seen, over, onOpen]);
  const change = (what, act, says) =>
    run(
      what,
      async () => {
        try {
          await act();
        } finally {
          setSeen(await w.look());
        }
      },
      says,
    );
  const busy = Boolean(work);
  const failed = problem && (
    <p className="problem" role="alert">
      {problem}
    </p>
  );
  if (!w)
    return (
      <section className="owner">
        <h3>Is it yours?</h3>
        <p>
          With the wallet that owns the account you can also revoke one permission, approve a payment, or take the money
          out.
        </p>
        <div className="actions">
          <button type="button" className="button second" disabled={busy} onClick={connect}>
            {busy ? "Look at your wallet…" : "Open it as the owner"}
          </button>
        </div>
        {failed}
      </section>
    );
  const { rows, balances } = seen;
  const money = balances.reduce((n, b) => n + b.amount, 0n);
  return (
    <section className="owner">
      <h3>Your policy</h3>
      {over && (
        <p className="note">
          {over === "stopped"
            ? "It was stopped for good. The agent cannot pay anything more with it."
            : "Every policy of this account was revoked. The agent cannot pay anything more with this one."}
        </p>
      )}
      <ul className="switches">
        {rows.map(({ p, spent, revoked, expired }, i) => (
          <li key={i}>
            <div>
              <b>
                {euro(p.limit)} {periodOf(p.period).each}
              </b>{" "}
              to {p.anyone ? "anyone" : p.payees.map(short).join(", ")}
              <span className="small">
                {expired
                  ? `Ended on ${dayOf(p.end)}`
                  : revoked
                    ? "Revoked"
                    : `${euro(spent)} used, until ${dayOf(p.end)}`}
              </span>
            </div>
            {!over && !expired && (
              <button
                type="button"
                className={revoked ? "link" : "link stop"}
                disabled={busy}
                aria-label={`${revoked ? "Restore" : "Revoke"} permission ${i + 1}`}
                onClick={() =>
                  change(
                    `row${i}`,
                    () => (revoked ? w.restore(i) : w.revoke(i)),
                    revoked ? "The permission is back." : "The permission is revoked.",
                  )
                }
              >
                {work === `row${i}` ? "Look at your wallet…" : revoked ? "Restore" : "Revoke"}
              </button>
            )}
          </li>
        ))}
      </ul>
      {!over && (
        <Approve
          rows={rows}
          busy={busy}
          working={work === "approve"}
          onApprove={(i, payee, n) =>
            change(
              "approve",
              () => w.approve(i, payee, toMoney(n)),
              `Approved: ${euro(n)} to ${short(payee)}. It is good once, for fifteen minutes.`,
            )
          }
        />
      )}
      <div className="actions">
        {!over && (
          <button
            type="button"
            className="button stop"
            disabled={busy}
            onClick={() => change("all", () => w.revokeAll(), "Every policy of this account is over.")}
          >
            {work === "all" ? "Look at your wallet…" : "Revoke every policy"}
          </button>
        )}
        {balances
          .filter((b) => b.amount > 0n)
          .map((b) => (
            <button
              type="button"
              key={b.token}
              className="button second"
              disabled={busy}
              onClick={() =>
                change(b.token, () => w.withdraw(b.token), `The money is in your wallet, ${short(w.address)}.`)
              }
            >
              {work === b.token ? "Look at your wallet…" : `Take out ${euro(b.amount)}`}
            </button>
          ))}
      </div>
      {!money && <p className="small">The account is empty.</p>}
      {done && (
        <p className="small" role="status">
          {done}
        </p>
      )}
      {failed}
    </section>
  );
}

function Approve({ rows, busy, working, onApprove }) {
  const asking = rows
    .map((r, i) => ({ ...r, i }))
    .filter((r) => r.p.approvalAfter < r.p.limit && !r.revoked && !r.expired);
  const [which, setWhich] = useState(null);
  const [to, setTo] = useState("");
  const [amount, setAmount] = useState("");
  if (!asking.length) return null;
  const r = asking.find((x) => x.i === which) ?? asking[0];
  const payee = r.p.anyone ? to.trim() : r.p.payees.includes(to) ? to : r.p.payees[0];
  const n = Number(amount.replace(",", "."));
  return (
    <form
      className="approve-one"
      onSubmit={(e) => {
        e.preventDefault();
        onApprove(r.i, payee, n);
      }}
    >
      <p className="small">Approve one payment above what the agent may pay by itself.</p>
      {asking.length > 1 && (
        <label>
          Permission
          <select
            value={r.i}
            onChange={(e) => {
              setWhich(Number(e.target.value));
              setTo("");
            }}
          >
            {asking.map((x) => (
              <option key={x.i} value={x.i}>
                {euro(x.p.limit)} {periodOf(x.p.period).each}
              </option>
            ))}
          </select>
        </label>
      )}
      <label>
        Payee
        {r.p.anyone ? (
          <input
            value={to}
            placeholder="0x…"
            maxLength="42"
            spellCheck="false"
            onChange={(e) => setTo(e.target.value)}
          />
        ) : (
          <select value={payee} onChange={(e) => setTo(e.target.value)}>
            {r.p.payees.map((a) => (
              <option key={a} value={a}>
                {a}
              </option>
            ))}
          </select>
        )}
      </label>
      <label>
        Amount in euros
        <input inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value)} />
      </label>
      <button className="button second" disabled={busy || !(n > 0) || !isAddress(payee)}>
        {working ? "Look at your wallet…" : "Approve once"}
      </button>
    </form>
  );
}
