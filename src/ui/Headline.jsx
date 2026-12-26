import { useEffect, useRef, useState } from "react";
import { dayOf, euro, fromMoney, onTheWay } from "../lib/money";

/** Counts from one number to the next, so that a change is seen. */
function Counting({ value }) {
  const [shown, setShown] = useState(value); const from = useRef(value);
  useEffect(() => {
    const start = from.current; if (start === value) return undefined;
    if (matchMedia("(prefers-reduced-motion: reduce)").matches) { from.current = value; setShown(value); return undefined; }
    let frame; const t0 = performance.now();
    const step = (t) => { const k = (t - t0) / 360; const v = onTheWay(start, value, k); from.current = v; setShown(v); if (k < 1) frame = requestAnimationFrame(step); };
    frame = requestAnimationFrame(step); return () => cancelAnimationFrame(frame);
  }, [value]);
  return euro(shown);
}

/** A number with cents or above a hundred thousand takes a line of its own on a phone. */
const lines = (v) => (euro(fromMoney(v)).length > 7 ? "headline long" : "headline");

/** The number the whole app is about. */
export function Headline({ session, state }) {
  const { robbery } = state; const worst = session.worst();
  if (robbery) return (
    <div className={lines(robbery.taken)} role="status">
      <strong className={robbery.done ? "" : "loss"}><Counting value={fromMoney(robbery.taken)} /></strong>
      <p>{!robbery.done ? `taken by day ${robbery.series.at(-1).day}.` : robbery.watched && robbery.alarm ? "is what the thief had when the monitor stopped the agent." : robbery.complete ? "was all a thief could take with the agent’s key." : `taken by the first ${robbery.payments.toLocaleString("en-GB")} payments, ${robbery.taken === robbery.expected ? "as calculated" : `not the ${euro(robbery.expected)} calculated`}.`} <span>{robbery.watched && robbery.alarm ? `Without it, ${euro(robbery.expected)}.` : robbery.complete ? `The calculation said ${euro(robbery.promised)}.` : `All of them would take ${euro(robbery.promised)}.`}</span></p>
    </div>
  );
  return (
    <div className={lines(worst.total)} role="status">
      <strong><Counting value={fromMoney(worst.total)} /></strong>
      <p>is the most this agent could cost you by {dayOf(session.until())}. <span>{state.stopped ? "The guardian stopped it for good." : worst.total === 0n ? "Every permission is closed." : worst.open === 0n ? "None of it can go to a payee you did not list." : `${euro(worst.open)} of it could go to anyone.`}{worst.topped > worst.total && <i className="roomy"> That is all the account holds: with more money in it, up to {euro(worst.topped)}.</i>}</span></p>
    </div>
  );
}
