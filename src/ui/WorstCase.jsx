import { useEffect, useMemo, useRef, useState } from "react";
import { dayOf, euro, periodOf } from "../lib/money";
import { plot } from "../lib/plot";
import { windowAt } from "../chain/loss";
import { Help } from "./Help";
import { Problem } from "./Policy";

export function Exposure({ session, state }) {
  const box = useRef(null);
  const [width, setWidth] = useState(640);
  const [day, setDay] = useState(null);
  const [table, setTable] = useState(false);
  useEffect(() => {
    const o = new ResizeObserver(([e]) => setWidth(Math.max(260, Math.round(e.contentRect.width))));
    o.observe(box.current);
    return () => o.disconnect();
  }, []);
  const { robbery } = state;
  const height = width < 480 ? 230 : 280;
  const curve = useMemo(() => session.curve(), [session, state.live, state.balance, state.now, state.horizon]); // eslint-disable-line react-hooks/exhaustive-deps
  const p = plot({ curve, series: robbery?.series, width, height });
  const anyone = curve.at(-1).open > 0n;
  const taken = (d) => (robbery ? robbery.series.filter((s) => s.day <= d).at(-1)?.taken : undefined);
  const reached = robbery ? robbery.series.at(-1).day : 0;
  const pick = (e) => {
    const r = e.currentTarget.getBoundingClientRect();
    const d = Math.ceil(((e.clientX - r.left - p.left) / (p.width - p.left - p.right)) * p.days);
    setDay(d >= 1 && d <= p.days ? d : null);
  };
  const key = (e) => {
    if (e.key === "ArrowRight") setDay((d) => Math.min(p.days, (d ?? 0) + 1));
    else if (e.key === "ArrowLeft") setDay((d) => Math.max(1, (d ?? 2) - 1));
    else if (e.key === "Escape") setDay(null);
    else return;
    e.preventDefault();
  };
  const d = day ? curve[day - 1] : null;
  return (
    <figure className="exposure" ref={box}>
      <figcaption>
        <b>Loss that could build up, day by day</b>
        <span className="key">
          <span>
            <i className="k1" />
            Calculated
          </span>
          {anyone && (
            <span>
              <i className="k2" />
              Of which to anyone
            </span>
          )}
          {robbery && (
            <span>
              <i className="k3" />
              Taken on the contracts
            </span>
          )}
        </span>
        <button type="button" className="link" aria-pressed={table} onClick={() => setTable(!table)}>
          {table ? "Show the chart" : "Show the table"}
        </button>
      </figcaption>
      {table ? (
        <div className="scroll tall" tabIndex="0" role="region" aria-label="Loss by day">
          <table>
            <thead>
              <tr>
                <th scope="col">Day</th>
                <th scope="col" className="n">
                  Calculated
                </th>
                {anyone && (
                  <th scope="col" className="n">
                    To anyone
                  </th>
                )}
                {robbery && (
                  <th scope="col" className="n">
                    Taken
                  </th>
                )}
              </tr>
            </thead>
            <tbody>
              {curve.map((c) => (
                <tr key={c.day}>
                  <td>{c.day}</td>
                  <td className="n">{euro(c.total)}</td>
                  {anyone && <td className="n">{euro(c.open)}</td>}
                  {robbery && <td className="n">{c.day <= reached || robbery.done ? euro(taken(c.day) ?? 0n) : ""}</td>}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <div className="plot">
          <svg
            width={width}
            height={height}
            tabIndex="0"
            role="img"
            aria-label={`The loss that could build up reaches ${euro(curve.at(-1).total)} after ${p.days} days. Use the arrow keys to read each day.`}
            onPointerMove={pick}
            onPointerLeave={() => setDay(null)}
            onKeyDown={key}
            onBlur={() => setDay(null)}
          >
            {p.ticks.map((t) => (
              <g key={t.v}>
                <path className="grid" d={`M${p.left} ${t.y}H${width - p.right}`} />
                <text x={p.left - 9} y={t.y + 4} textAnchor="end">
                  {euro(t.v)}
                </text>
              </g>
            ))}
            {p.marks.map((m) => (
              <text key={m.d} x={m.x} y={height - 8} textAnchor={!m.d ? "start" : m.d === p.days ? "end" : "middle"}>
                {m.d ? `Day ${m.d}` : "Now"}
              </text>
            ))}
            {day && <path className="cross" d={`M${p.x(day - 0.5)} ${p.top}V${height - p.bottom}`} />}
            <path className="l1" pathLength="1" d={p.total} />
            {anyone && <path className="l2" pathLength="1" d={p.open} />}
            {p.dots.map((s) => (
              <circle key={s.day} cx={s.cx} cy={s.cy} r="4" className="dot" />
            ))}
          </svg>
          {d && (
            <div className="tip" style={{ left: Math.min(width - 176, Math.max(0, p.x(day - 0.5) + 12)), top: 8 }}>
              <b>
                Day {day}, {dayOf(state.now + (day - 1) * 86400)}
              </b>
              <span>
                Calculated <em>{euro(d.total)}</em>
              </span>
              {anyone && (
                <span>
                  To anyone <em>{euro(d.open)}</em>
                </span>
              )}
              {robbery && (day <= reached || robbery.done) && (
                <span>
                  Taken <em>{euro(taken(day) ?? 0n)}</em>
                </span>
              )}
            </div>
          )}
        </div>
      )}
    </figure>
  );
}

/** The same robbery with a monitor in front of the chain. */
function Watched({ robbery }) {
  const { alarm, taken, expected, refused } = robbery;
  const minutes = Math.max(1, Math.round((robbery.stopped - alarm?.at) / 60));
  if (!alarm)
    return (
      <p className="note">
        The monitor noticed nothing that it stops for, and the thief took {euro(taken)}. Its rules look for what is not
        normal, and this could have been a normal day. That is why the limit does not depend on it.
      </p>
    );
  return (
    <>
      <dl className="score" role="status">
        <div>
          <dt>Without a monitor</dt>
          <dd>{euro(expected)}</dd>
        </div>
        <div>
          <dt>Taken before the stop</dt>
          <dd className="warn">{euro(taken)}</dd>
        </div>
        <div>
          <dt>Saved</dt>
          <dd>{euro(expected - taken)}</dd>
        </div>
      </dl>
      <p>
        The alarm went off at payment {alarm.payments}. {alarm.says} {minutes === 1 ? "A minute" : `${minutes} minutes`}{" "}
        later the guardian had stopped the policy, and the next payment was{" "}
        {refused === "PolicyStopped" ? "refused" : "refused by another control"}.
      </p>
      <p className="note">
        A monitor saves what opens later. What was open when the thief came was gone before anybody could react, and a
        patient thief stays below its rules. The number at the top is what holds without it.
      </p>
    </>
  );
}

export function WorstCase({ session, state }) {
  const { robbery, permissions, balance } = state;
  const worst = session.worst();
  const until = session.until();
  const days = Math.round((until - state.now) / 86400);
  const { permissions: terms } = session.policy.grant;
  const usage = session.usage();
  const sum = worst.parts.reduce((n, x) => n + x, 0n);
  return (
    <div className="columns worst">
      <section>
        <div className="head">
          <h2>The agent’s key is stolen</h2>
          <Help about="the robbery">
            A thief has it, knows the policy, and has {days === 1 ? "a day" : `${days} days`} while nobody does
            anything. This makes every payment the policy allows, on the real contracts
            {state.place.kind === "wallet" ? ", in an exact copy inside this page" : ""}. The OWASP Top 10 for Agentic
            Applications calls it Identity and Privilege Abuse (ASI03).
            {!session.guardable && " With a guardian, chosen in step 1, you can also see what a monitor saves."}
          </Help>
        </div>
        <div className="actions">
          <button type="button" className="button" disabled={Boolean(state.busy)} onClick={() => session.rob()}>
            {state.busy === "robbing" ? "Robbing…" : robbery?.done ? "Rob it again" : "Rob the account"}
          </button>
          {state.busy !== "robbing" && session.guardable && (
            <button
              type="button"
              className="link"
              disabled={Boolean(state.busy)}
              onClick={() => session.rob({ watched: true })}
            >
              With a monitor watching
            </button>
          )}
          {state.busy === "robbing" && (
            <button type="button" className="link" onClick={() => session.stop()}>
              Stop
            </button>
          )}
        </div>
        <Problem state={state} />
        {robbery?.done && robbery.watched && <Watched robbery={robbery} />}
        {robbery?.done && !robbery.watched && (
          <dl className="score" role="status">
            <div>
              <dt>{robbery.complete ? "Calculated before" : "Calculated so far"}</dt>
              <dd>{euro(robbery.expected)}</dd>
            </div>
            <div>
              <dt>Really taken</dt>
              <dd>{euro(robbery.taken)}</dd>
            </div>
            <div>
              <dt>With an ordinary key</dt>
              <dd className="warn">{euro(robbery.held)}</dd>
            </div>
          </dl>
        )}
        {robbery?.done && !robbery.watched && (
          <p>
            {robbery.payments === 0
              ? "There was nothing to take."
              : !robbery.complete
                ? `The policy allows ${robbery.planned.toLocaleString("en-GB")} payments, too many to make here. The first ${robbery.payments.toLocaleString("en-GB")} took exactly what was calculated for them. It was a trial, so the money is back.`
                : `${robbery.payments} payment${robbery.payments === 1 ? "" : "s"} went through, and one cent more was refused. It was a trial, so the money is back.`}
          </p>
        )}
      </section>
      <section>
        <Exposure session={session} state={state} />
        <div className="head">
          <h3>Where the number comes from</h3>
          <Help about="where the number comes from">
            <span className="term">What is open now, and what opens again each time a period starts.</span>
            {worst.topped > worst.total && (
              <span className="term">
                The account holds less than the policy allows. If more money comes in before that day, the limits allow
                up to {euro(worst.topped)}.
              </span>
            )}
            {terms.some((t) => t.approvalAfter < t.limit) && (
              <span className="term">
                What needs your approval does not count, because in the worst case you approve nothing.{" "}
                {terms
                  .map((t, i) => [t, i])
                  .filter(([t]) => t.approvalAfter < t.limit)
                  .map(
                    ([t, i]) =>
                      `${permissions[i].label}: ${euro(t.approvalAfter)} of ${euro(t.limit)} ${periodOf(t.period).each} goes without it.`,
                  )
                  .join(" ")}
              </span>
            )}
          </Help>
        </div>
        <div className="scroll">
          <table>
            <thead>
              <tr>
                <th scope="col">Permission</th>
                <th scope="col" className="n">
                  Left now
                </th>
                <th scope="col" className="n">
                  Later periods
                </th>
                <th scope="col" className="n">
                  Most it can lose
                </th>
              </tr>
            </thead>
            <tbody>
              {terms.map((t, i) => {
                const free = t.approvalAfter < t.limit ? t.approvalAfter : t.limit;
                const later = usage[i].revoked || !t.period ? 0 : windowAt(t, until - 1) - windowAt(t, state.now);
                const gone = usage[i].spent;
                const now = usage[i].revoked ? 0n : free > gone ? free - gone : 0n;
                return (
                  <tr key={permissions[i].id}>
                    <th scope="row">{permissions[i].label}</th>
                    <td className="n">{euro(now)}</td>
                    <td className="n">{later ? `${later} × ${euro(free)}` : "None"}</td>
                    <td className="n">{euro(worst.parts[i])}</td>
                  </tr>
                );
              })}
            </tbody>
            <tfoot>
              <tr>
                <th scope="row" colSpan={3}>
                  {sum > worst.total ? `All the ${euro(balance)} in the account` : "In total"}
                </th>
                <td className="n">
                  <mark>{euro(worst.total)}</mark>
                </td>
              </tr>
            </tfoot>
          </table>
        </div>
      </section>
    </div>
  );
}
