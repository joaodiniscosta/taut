import { momentOf } from "../lib/money";
import { Copy } from "./Copy";
import { Dialog } from "./Setup";

const Code = ({ value }) => (
  <>
    <code>{value}</code> <Copy text={value} />
  </>
);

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
