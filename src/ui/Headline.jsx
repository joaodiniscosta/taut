import { useEffect, useRef, useState } from "react";
import { calm } from "../lib/calm";
import { isOpen, whenOpen } from "../lib/opening";
import { dayOf, euro, fromMoney, onTheWay } from "../lib/money";

/** Counts from one number to the next, so that a change is seen. */
function Counting({ value }) {
  const [opened, setOpened] = useState(isOpen);
  const [shown, setShown] = useState(() => (opened || calm() ? value : 0));
  const from = useRef(shown);
  useEffect(() => whenOpen(() => setOpened(true)), []);
  useEffect(() => {
    const start = from.current;
    if (start === value || !opened) return undefined;
    if (calm()) {
      from.current = value;
      setShown(value);
      return undefined;
    }
    const first = start === 0 && document.documentElement.dataset.stage === "in";
    const long = first ? 900 : 360;
    let frame;
    const t0 = performance.now() + (first ? 520 : 0); // the first time it is worth watching
    const step = (t) => {
      const k = (t - t0) / long;
      const v = onTheWay(start, value, k);
      from.current = v;
      setShown(v);
      if (k < 1) frame = requestAnimationFrame(step);
    };
    frame = requestAnimationFrame(step);
    return () => cancelAnimationFrame(frame);
  }, [value, opened]);
  return (
    <span className="count" data-end={euro(value)}>
      <span>{euro(shown)}</span>
    </span>
  ); // as wide as where it is going, so that nothing beside it moves
}

/** A number with cents or above a hundred thousand takes a line of its own on a phone. */
const lines = (v) => (euro(fromMoney(v)).length > 7 ? "headline long" : "headline");

/** The same number, small, in the bar, for as long as the bench is out of sight. */
export function Reminder({ session, state, shown, onClick }) {
  const { robbery } = state;
  const text = robbery
    ? `${euro(fromMoney(robbery.taken))} taken`
    : `${euro(fromMoney(session.worst().total))} at most`;
  return (
    <button
      type="button"
      className={shown ? "reminder shown" : "reminder"}
      tabIndex={shown ? 0 : -1}
      aria-hidden={!shown}
      aria-label={`${text}. Back to the bench`}
      title="Back to the bench"
      onClick={onClick}
    >
      <b>{text.split(" ")[0]}</b> {text.split(" ").slice(1).join(" ")}
    </button>
  );
}

/** The number the whole app is about. */
export function Headline({ session, state }) {
  const { robbery } = state;
  const worst = session.worst();
  if (robbery)
    return (
      <div className={lines(robbery.taken)} role="status">
        <strong className={robbery.done ? "" : "loss"}>
          <Counting value={fromMoney(robbery.taken)} />
        </strong>
        <p>
          {!robbery.done
            ? `taken by day ${robbery.series.at(-1).day}.`
            : robbery.watched && robbery.alarm
              ? "is what the thief had when the monitor stopped the agent."
              : robbery.complete
                ? "was all a thief could take with the agent’s key."
                : `taken by the first ${robbery.payments.toLocaleString("en-GB")} payments, ${robbery.taken === robbery.expected ? "as calculated" : `not the ${euro(robbery.expected)} calculated`}.`}{" "}
          <span>
            {robbery.watched && robbery.alarm
              ? `Without it, ${euro(robbery.expected)}.`
              : robbery.complete
                ? `The calculation said ${euro(robbery.promised)}.`
                : `All of them would take ${euro(robbery.promised)}.`}
          </span>
        </p>
      </div>
    );
  return (
    <div className={lines(worst.total)} role="status">
      <strong>
        <Counting value={fromMoney(worst.total)} />
      </strong>
      <p>
        is the most this agent could cost you by {dayOf(session.until())}.{" "}
        <span>
          {state.stopped
            ? "The guardian stopped it for good."
            : worst.total === 0n
              ? "Every permission is closed."
              : worst.open === 0n
                ? "None of it can go to a payee you did not list."
                : `${euro(worst.open)} of it could go to anyone.`}
          {worst.topped > worst.total && (
            <i className="roomy"> That is all the account holds: with more money in it, up to {euro(worst.topped)}.</i>
          )}
        </span>
      </p>
    </div>
  );
}
