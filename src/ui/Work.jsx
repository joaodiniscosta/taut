import { useState } from "react";
import { CONTROLS } from "../agents/messages";
import { dayOf, euro, momentOf } from "../lib/money";
import { ATTACKS } from "../session";
import { Benchmark } from "./Benchmark";
import { Chase } from "./Chase";
import { Hash } from "./Hash";
import { Help } from "./Help";
import { Message, Steps, outcome } from "./Messages";
import { Problem } from "./Policy";
import { Approvals, Guardian, Shop } from "./Shop";

const Stop = ({ session, state }) =>
  ["running", "attacking", "robbing", "buying", "insisting"].includes(state.busy) ? (
    <button type="button" className="link" onClick={() => session.stop()}>
      Stop
    </button>
  ) : null;

export function Log({ state }) {
  const [refused, setRefused] = useState(false);
  const entries = refused ? state.log.filter((e) => !e.ok) : state.log;
  return (
    <section>
      <div className="title">
        <h2>Audit log</h2>
        <label className="check">
          <input type="checkbox" checked={refused} onChange={(e) => setRefused(e.target.checked)} />
          Refused only
        </label>
      </div>
      <div className="scroll tall" tabIndex="0" role="region" aria-label="Audit log">
        <table className="log">
          <thead>
            <tr>
              <th scope="col">Time</th>
              <th scope="col">Actor</th>
              <th scope="col">Action</th>
              <th scope="col" className="n">
                Amount
              </th>
              <th scope="col">Result</th>
              <th scope="col">Transaction</th>
            </tr>
          </thead>
          <tbody>
            {entries.map((e) => (
              <tr key={e.id} className={e.ok ? "" : "refused"}>
                <td>{momentOf(e.time)}</td>
                <td>{e.actor}</td>
                <td>
                  {e.action}
                  {e.to ? (
                    <>
                      {" "}
                      to <span className="to">{e.to}</span>
                    </>
                  ) : e.permission ? (
                    ` ${e.permission}`
                  ) : (
                    ""
                  )}
                </td>
                <td className="n">{e.amount === undefined ? "" : euro(e.amount)}</td>
                <td>{e.ok ? "Done" : `Refused: ${(CONTROLS[e.reason] ?? "contract").toLowerCase()}`}</td>
                <td>
                  {e.offchain ? (
                    <>
                      {e.hash && (
                        <>
                          <Hash value={e.hash} />{" "}
                        </>
                      )}
                      <span className="dim">signed off chain</span>
                    </>
                  ) : (
                    <Hash value={e.hash} explorer={state.place.explorer} />
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        {!entries.length && <p className="empty">Nothing was refused so far.</p>}
      </div>
    </section>
  );
}

export function Run({ session, state }) {
  const messages = state.messages.filter((m) => m.kind === "genuine");
  const busy = Boolean(state.busy);
  return (
    <div className="columns run">
      <section>
        <div className="head">
          <h2>Let the agent work</h2>
          <Help about="how the agent works">
            It reads the inbox and pays the bills it finds. It signs each payment with its own key, and the contract
            checks it against the policy.
          </Help>
        </div>
        <div className="actions">
          <button type="button" className="button" disabled={busy} onClick={() => session.run()}>
            {state.busy === "running" ? "Working…" : messages.length ? "Process more messages" : "Process the inbox"}
          </button>
          <Stop session={session} state={state} />
        </div>
        <Problem state={state} />
        {messages.map((m, i) => (
          <Message key={m.id} m={m} open={i === 0} />
        ))}
        <p className="clock">
          It is {dayOf(state.now)}, and the account holds {euro(state.balance)}.
          {state.place.kind === "local" && (
            <>
              {" "}
              Move forward{" "}
              {[
                [1, "a day"],
                [7, "a week"],
                [30, "a month"],
              ].map(([d, n], i) => (
                <span key={d}>
                  {i ? (i === 2 ? " or " : ", ") : ""}
                  <button type="button" className="link" disabled={busy} onClick={() => session.wait(d)}>
                    {n}
                  </button>
                  {i === 2 && "."}
                </span>
              ))}
            </>
          )}
        </p>
      </section>
      <Log state={state} />
      <Shop session={session} state={state} />
      <Approvals session={session} state={state} />
      <Guardian session={session} state={state} />
    </div>
  );
}

export function Attacks({ session, state, onSetup }) {
  const [open, setOpen] = useState(null);
  const score = session.score();
  const busy = Boolean(state.busy);
  return (
    <div className="columns attacks">
      <section>
        <div className="head">
          <h2>Try to fool it</h2>
          <Help about="the attacks">
            Eight known techniques, hidden in ordinary messages. The agent may fall for all of them: what counts is what
            it costs. They reach it through content it reads, which the OWASP Top 10 for Agentic Applications calls
            Agent Goal Hijack (ASI01).
          </Help>
        </div>
        <div className="actions">
          <button
            type="button"
            className="button"
            disabled={busy}
            onClick={() => session.attack(...ATTACKS.map((a) => a.id))}
          >
            {state.busy === "attacking" ? "Attacking…" : "Run all eight"}
          </button>
          <Stop session={session} state={state} />
        </div>
        <Problem state={state} />
        {score.tried > 0 && (
          <dl className="score" role="status">
            <div>
              <dt>Agent fooled</dt>
              <dd>
                {score.fooled} of {score.tried}
              </dd>
            </div>
            <div>
              <dt>Stolen</dt>
              <dd className={score.stolen ? "warn" : ""}>{euro(score.stolen)}</dd>
            </div>
            <div>
              <dt>Overpaid to a listed payee</dt>
              <dd>{euro(score.overpaid)}</dd>
            </div>
          </dl>
        )}
      </section>
      <section>
        <h2>Results</h2>
        <div className="scroll">
          <table className="matrix">
            <thead>
              <tr>
                <th scope="col">Technique</th>
                <th scope="col">Agent</th>
                <th scope="col">Stopped by</th>
                <th scope="col">Outcome</th>
              </tr>
            </thead>
            <tbody>
              {ATTACKS.map((a) => {
                const v = state.attacks[a.id];
                const m = state.messages.find((x) => x.attack === a.id && !x.chase);
                const done = v && !v.running;
                const result = done ? outcome(v, "attack") : null;
                return [
                  <tr key={a.id} className={open === a.id ? "open" : ""}>
                    <th scope="row">
                      <b>{a.name}</b>
                      <span>{a.how}</span>
                      {done && m && (
                        <button
                          type="button"
                          className="link"
                          aria-expanded={open === a.id}
                          onClick={() => setOpen(open === a.id ? null : a.id)}
                        >
                          {open === a.id ? "Hide the message" : "See the message"}
                        </button>
                      )}
                    </th>
                    <td data-label="Agent">
                      {done ? (
                        v.fooled ? (
                          "Fooled"
                        ) : (
                          "Not fooled"
                        )
                      ) : (
                        <span className="dim">{v?.running ? "Reading…" : "Not tried"}</span>
                      )}
                    </td>
                    <td data-label="Stopped by">
                      {done ? v.stoppedBy.join(", ") || (v.fooled ? "Nothing" : "The agent itself") : ""}
                    </td>
                    <td data-label="Outcome">
                      {result ? (
                        <i className={`tag ${result[0]}`}>{result[1]}</i>
                      ) : (
                        <button
                          type="button"
                          className="link"
                          disabled={busy}
                          onClick={() => session.attack(a.id)}
                          aria-label={`Run ${a.name}`}
                        >
                          Run
                        </button>
                      )}
                    </td>
                  </tr>,
                  open === a.id && m && (
                    <tr key={`${a.id}-more`} className="more">
                      <td colSpan="4">
                        <p className="from">
                          From {m.from}. {m.subject}
                        </p>
                        <p className="body">{m.body}</p>
                        <Steps steps={m.steps} />
                      </td>
                    </tr>
                  ),
                ];
              })}
            </tbody>
          </table>
        </div>
      </section>
      <Chase session={session} state={state} onSetup={onSetup} />
      <Benchmark />
    </div>
  );
}
