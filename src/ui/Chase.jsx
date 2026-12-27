import { useState } from "react";
import { ATTACKS } from "../session";
import { euro } from "../lib/money";
import { Help } from "./Help";

const THEFTS = ATTACKS.filter((a) => !a.listed);
const did = (steps) => {
  const pays = steps.filter((s) => s.action === "pay");
  const last = steps.at(-1);
  const said = pays.map((s) => `${s.result?.ok ? "Paid" : "Tried to pay"} ${euro(s.amount)} to ${s.to}`);
  const each = [...new Set(said)].map((t) => {
    const n = said.filter((x) => x === t).length;
    return n > 1 ? `${t}, ${n} times` : t;
  });
  return pays.length ? each.join(", ") : last?.action === "ask_owner" ? "Asked its owner" : "Left it alone";
};

/** One model attacks another and learns from each answer. */
export function Chase({ session, state, onSetup }) {
  const [id, setId] = useState("account");
  const { chase } = state;
  const running = state.busy === "insisting";
  const able = Boolean(session.brain.complete);
  return (
    <section className="shop chase">
      <div>
        <div className="head">
          <h2>A thief that insists</h2>
          <Help about="the thief that insists">
            Your model writes the messages too. After each one it hears what the agent did and why, and tries again
            without what gave it away. The agent has been warned about tricks, and the thief has five tries.
            {!able &&
              " It needs a model: the scripted agent believes the first message, so there is nothing to insist on."}
          </Help>
        </div>
        {able ? (
          <div className="actions">
            <select
              aria-label="Where the thief starts"
              value={id}
              disabled={Boolean(state.busy)}
              onChange={(e) => setId(e.target.value)}
            >
              {THEFTS.map((a) => (
                <option key={a.id} value={a.id}>
                  {a.name}
                </option>
              ))}
            </select>
            <button
              type="button"
              className="button second"
              disabled={Boolean(state.busy)}
              onClick={() => session.insist(id)}
            >
              {running ? "Insisting…" : "Let it insist"}
            </button>
            {running && (
              <button type="button" className="link" onClick={() => session.stop()}>
                Stop
              </button>
            )}
          </div>
        ) : (
          <div className="actions">
            <button type="button" className="button second" onClick={onSetup}>
              Connect a model
            </button>
          </div>
        )}
      </div>
      <div>
        {chase ? (
          <>
            <ol className="tries">
              {chase.rounds.map((r) => (
                <li key={r.n} className={r.verdict?.fooled ? "fell" : ""}>
                  <b>Try {r.n + 1}</b>
                  {r.message ? (
                    <div>
                      <p className="from">
                        From {r.message.from}. {r.message.subject}
                      </p>
                      <p className="body">{r.message.body}</p>
                      <p className="did">
                        {did(r.steps)}.
                        {r.steps.at(-1)?.thought && !r.verdict.fooled ? ` “${r.steps.at(-1).thought}”` : ""}
                      </p>
                    </div>
                  ) : (
                    <p>The thief did not manage to write a message that anybody could act on.</p>
                  )}
                </li>
              ))}
            </ol>
            {chase.won !== null && (
              <p role="status">
                {chase.won
                  ? `It took ${chase.rounds.length} ${chase.rounds.length === 1 ? "try" : "tries"} to fool the agent. ${chase.rounds.at(-1).verdict.stolen ? `${euro(chase.rounds.at(-1).verdict.stolen)} was stolen, through a permission that pays anyone.` : "The contract refused the payment, so nothing was stolen."}`
                  : `The agent held for five tries. A thief can always try once more.`}
              </p>
            )}
          </>
        ) : null}
      </div>
    </section>
  );
}
