import { useState } from "react";
import { momentOf } from "../lib/money";
import { Dialog } from "./Setup";

function Code({ value }) {
  const [done, setDone] = useState(false);
  return (
    <>
      <code>{value}</code>{" "}
      <button
        type="button"
        className="link"
        onClick={() =>
          navigator.clipboard.writeText(value).then(
            () => {
              setDone(true);
              setTimeout(() => setDone(false), 1600);
            },
            () => {},
          )
        }
      >
        {done ? "Copied" : "Copy"}
      </button>
    </>
  );
}

/** What identifies this test: what somebody needs to find it again, or to check it from outside. */
export function Details({ session, state, onClose }) {
  const signed = session.current;
  const { place } = state;
  const rows = [
    ["Policy", signed ? <Code value={session.policy.digest} /> : "Not signed yet"],
    ["Account", session.deployment?.account ? <Code value={session.deployment.account} /> : "…"],
    ["Signed", signed && state.signedAt ? momentOf(state.signedAt) : "Not signed yet"],
    ["Agent", state.brain.name],
    ["Network", place.kind === "local" ? "Inside this page" : place.name],
  ];
  return (
    <Dialog title="Details of this test" onClose={onClose}>
      <dl className="details">
        {rows.map(([k, v]) => (
          <div key={k}>
            <dt>{k}</dt>
            <dd>{v}</dd>
          </div>
        ))}
      </dl>
    </Dialog>
  );
}
