import { useCallback, useState } from "react";
import { NETWORKS } from "../chain/networks";
import { dayOf, euro, periodOf } from "../lib/money";
import { linkOf, readLink, signerOf } from "../lib/stop-link";
import { NAME } from "../name";
import { Owner } from "./Owner";
import { Dialog } from "./Setup";

const short = (a) => `${a.slice(0, 8)}…${a.slice(-4)}`;
/** What a guardian, or the owner, sees after opening the link: what the policy is, and one button. */
export function Stop({ request, onClose }) {
  const [work, setWork] = useState(null);
  const [problem, setProblem] = useState(null);
  const [order, setOrder] = useState(request.signature ? linkOf(request) : null);
  const [done, setDone] = useState(null);
  const [mine, setMine] = useState(null);
  const opened = useCallback((over) => setMine({ over }), []);
  if (request.broken)
    return (
      <Dialog title="This link is broken" onClose={onClose}>
        <p>It may have been cut on its way. Ask for it again.</p>
      </Dialog>
    );
  const { grant, chainId, manager, digest } = request;
  const place = NETWORKS[chainId];
  const signer = signerOf(request);
  const nobody = /^0x0{40}$/.test(grant.guardian);
  const wallet = async (what, act) => {
    setProblem(null);
    setWork(what);
    try {
      const { stopWith } = await import("../chain/stop");
      await act(await stopWith(chainId));
    } catch (error) {
      if (!error.friendly) console.error(error);
      setProblem(error.friendly ? error.message : "It did not work. Try again.");
    } finally {
      setWork(null);
    }
  };
  const sign = () =>
    wallet("sign", async (w) => {
      if (!(await w.role(manager, grant)))
        throw Object.assign(
          new Error(
            `Your wallet is ${short(w.address)}. Only the owner of the account${nobody ? "" : `, or the guardian ${short(grant.guardian)},`} can stop this policy. Change the account in your wallet.`,
          ),
          { friendly: true },
        );
      const s = await w.sign(manager, digest);
      setOrder(linkOf({ ...request, digest: undefined, signature: s }));
    });
  const bring = () =>
    wallet("bring", async (w) => {
      const { signature: s } = readLink(new URL(order).hash);
      const r = await w.bring(manager, grant, s, request.signed);
      setDone(r.hash);
    });
  return (
    <Dialog title={done ? "The agent is stopped" : "Stop an agent"} onClose={onClose}>
      <div className="prose">
        <p>
          {done ? (
            <>
              The policy is over for good, and nobody can bring it back.{" "}
              <a href={`${place.explorer ?? "#"}${done}`} target="_blank" rel="noreferrer">
                See it on the network
              </a>
              .
            </>
          ) : (
            <>
              This {NAME} policy lets agent {short(grant.agent)} pay from account {short(grant.account)} on {place.name}
              . {nobody ? "The owner" : "The owner or the guardian"} can stop it for good.
            </>
          )}
        </p>
        {!done && !mine && (
          <ul className="terms-list">
            {grant.permissions.map((p, i) => (
              <li key={i}>
                {euro(p.limit)} {periodOf(p.period).each} to {p.anyone ? "anyone" : p.payees.map(short).join(", ")},
                until {dayOf(p.end)}
              </li>
            ))}
          </ul>
        )}
        {!done && (
          <p className="small">
            {signer ? (
              <>
                It was signed by <code className="whole">{signer}</code>. If that is not the owner you know, the link is
                false.
              </>
            ) : (
              "Nobody signed this policy, so the link is false or broken."
            )}{" "}
            The account is <code className="whole">{grant.account}</code>, and the policy{" "}
            <code className="whole">{digest}</code>. Anybody can make a link.
          </p>
        )}
        {!done && !order && !mine?.over && (
          <>
            <div className="actions">
              <button type="button" className="button stop" disabled={Boolean(work)} onClick={sign}>
                {work ? "Look at your wallet…" : "Sign the stop order"}
              </button>
            </div>
            <p className="small">It is only a signature. It costs nothing and moves nothing.</p>
          </>
        )}
        {!done && order && (
          <>
            <p>
              <b>The order is signed.</b> Now somebody has to bring it to the contract, which costs a little test ether.
              It can be you, or anybody you send this link to.
            </p>
            <div className="copy short">
              <pre tabIndex="0" aria-label="Link with the signed order">
                {order}
              </pre>
              <button
                type="button"
                className="link"
                onClick={() => navigator.clipboard.writeText(order).catch(() => {})}
              >
                Copy
              </button>
            </div>
            <div className="actions">
              <button type="button" className="button stop" disabled={Boolean(work)} onClick={bring}>
                {work ? "Look at your wallet…" : "Bring it now"}
              </button>
            </div>
          </>
        )}
        {problem && (
          <p className="problem" role="alert">
            {problem}
          </p>
        )}
        {!done && <Owner request={request} onOpen={opened} />}
      </div>
    </Dialog>
  );
}
