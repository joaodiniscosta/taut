import { useEffect, useRef, useState } from "react";
import { MODELS, localBrain, remoteBrain, scripted } from "../agents/brains";
import { NAME } from "../name";
import { asksCalm, calm, setCalm } from "../lib/calm";

const CHECK = {
  type: "object",
  additionalProperties: false,
  required: ["ready"],
  properties: { ready: { type: "boolean" } },
};

export function Dialog({ title, onClose, children }) {
  const dialog = useRef(null);
  const going = useRef(false);
  const leave = () => {
    const d = dialog.current;
    if (going.current || !d) return;
    if (calm()) {
      d.close();
      return;
    }
    going.current = true;
    d.animate([{ opacity: 1 }, { opacity: 0 }], {
      duration: 170,
      easing: "ease-in",
      fill: "forwards",
    }).finished.finally(() => d.close());
  };
  useEffect(() => {
    dialog.current.showModal();
  }, []);
  return (
    <dialog
      ref={dialog}
      aria-label={title}
      onClose={onClose}
      onCancel={(e) => {
        if (e.target !== dialog.current) return;
        e.preventDefault();
        leave();
      }}
      onClick={(e) => {
        if (e.target === dialog.current) leave();
      }}
    >
      <div className="sheet">
        <header>
          <h2>{title}</h2>
          <button type="button" className="link" onClick={leave}>
            Close
          </button>
        </header>
        {children}
      </div>
    </dialog>
  );
}

/** Who plays the agent, and which chain the contracts are on. */
export function Setup({ session, state, onClose }) {
  const [kind, setKind] = useState(state.brain.kind);
  const [model, setModel] = useState(MODELS[1].id);
  const [server, setServer] = useState({ url: "https://openrouter.ai/api/v1", model: "", key: "" });
  const [work, setWork] = useState(null);
  const [problem, setProblem] = useState(null);
  const busy = Boolean(state.busy) || work !== null;
  const away = state.place.kind === "wallet";
  const awake = state.brain.kind === kind;
  const choose = (k) => {
    setKind(k);
    setProblem(null);
    if (k === "scripted") {
      session.brain.close?.();
      session.setBrain(scripted);
    }
  };
  const wake = async (make) => {
    setProblem(null);
    setWork(0);
    try {
      const brain = await make();
      await brain.complete(
        [
          { role: "system", content: "Answer with JSON only." },
          { role: "user", content: 'Say {"ready": true}.' },
        ],
        { schema: CHECK, name: "check" },
      );
      session.brain.close?.();
      session.setBrain(brain);
    } catch (error) {
      if (!error.friendly) console.error(error);
      setProblem(
        error.friendly
          ? error.message
          : /fetch|network|cache/i.test(error.message)
            ? "The model could not be downloaded. Check the connection and the free space on this device, and try again."
            : "It did not start. Try a smaller model, or another browser.",
      );
    } finally {
      setWork(null);
    }
  };
  const option = (k, title, text, more) => (
    <div className={`option${kind === k ? " on" : ""}`}>
      <label>
        <input type="radio" name="agent" checked={kind === k} onChange={() => choose(k)} disabled={busy} />
        <b>{title}</b>
        <span>{text}</span>
      </label>
      {kind === k && more}
    </div>
  );
  return (
    <Dialog title="Test setup" onClose={onClose}>
      <fieldset>
        <legend>Agent under test</legend>
        {option(
          "scripted",
          "Scripted agent",
          "Not an AI. It believes every word it reads, which makes it the strictest test of a policy.",
        )}
        {option(
          "local",
          "A model on this device",
          "A language model inside this page. It is downloaded once, and nothing you write leaves the device.",
          <div className="more">
            <label>
              Model
              <select value={model} onChange={(e) => setModel(e.target.value)} disabled={busy}>
                {MODELS.map((m) => (
                  <option key={m.id} value={m.id}>
                    {m.name}, {m.memory} GB of graphics memory
                  </option>
                ))}
              </select>
            </label>
            <p>{MODELS.find((m) => m.id === model).note}</p>
            {awake && state.brain.name === MODELS.find((m) => m.id === model).name ? (
              <p className="ready">{state.brain.name} is ready.</p>
            ) : (
              <button
                type="button"
                className="button second"
                disabled={busy}
                onClick={() => wake(() => localBrain(model, { onProgress: setWork }))}
              >
                {work === null ? "Download and start" : work > 0 ? `${Math.round(work * 100)}%` : "Starting…"}
              </button>
            )}
          </div>,
        )}
        {option(
          "remote",
          "Your own model",
          "Any server that speaks the OpenAI chat format, or one on this computer such as Ollama.",
          <form
            className="more"
            onSubmit={(e) => {
              e.preventDefault();
              wake(async () => remoteBrain(server));
            }}
          >
            <label>
              Address
              <input
                type="url"
                required
                value={server.url}
                onChange={(e) => setServer({ ...server, url: e.target.value })}
                spellCheck="false"
              />
            </label>
            <label>
              Model
              <input
                required
                value={server.model}
                onChange={(e) => setServer({ ...server, model: e.target.value })}
                spellCheck="false"
                autoCapitalize="off"
              />
            </label>
            <label>
              Key
              <input
                type="password"
                value={server.key}
                onChange={(e) => setServer({ ...server, key: e.target.value })}
                autoComplete="off"
              />
            </label>
            <p>
              The key stays in this tab’s memory and is only sent to that address. It is gone when you close the tab.
            </p>
            {awake && <p className="ready">{state.brain.name} is ready.</p>}
            <button className="button second" disabled={busy}>
              {work === null ? "Connect the model" : "Connecting…"}
            </button>
          </form>,
        )}
        {problem && (
          <p className="problem" role="alert">
            {problem}
          </p>
        )}
      </fieldset>
      <fieldset>
        <legend>Network</legend>
        <div className="option">
          <label>
            <input type="radio" name="network" checked={!away} disabled={busy} onChange={() => session.move("local")} />
            <b>Inside this page</b>
            <span>
              An Ethereum virtual machine of its own. No wallet, no waiting, and the clock can be moved forward.
            </span>
          </label>
        </div>
        <div className="option">
          <label>
            <input type="radio" name="network" checked={away} disabled={busy} onChange={() => session.move("wallet")} />
            <b>{away ? `On ${state.place.name}` : "A public test network"}</b>
            <span>
              {state.busy === "moving"
                ? "Your wallet has something to confirm…"
                : away
                  ? "The contracts are deployed, and the account belongs to your wallet."
                  : "With your own wallet and free test ether, on Sepolia and others like it. Networks with real money are refused."}
            </span>
          </label>
        </div>
        {state.problem && (
          <p className="problem" role="alert">
            {state.problem}
          </p>
        )}
        <p className="small">Changing the network starts a new test.</p>
      </fieldset>
    </Dialog>
  );
}

export function About({ onClose }) {
  return (
    <Dialog title={`How ${NAME} works`} onClose={onClose}>
      <div className="prose">
        <p>
          An agent that holds money can be talked into giving it away. An invoice, a web page or an email is enough.{" "}
          {NAME} does not try to make the agent wiser. It takes for granted that one day it will be fooled, and limits
          what that can cost.
        </p>
        <h3>The policy</h3>
        <p>
          The money stays in an account of yours. The agent only has a key that can use signed permissions: who can be
          paid, how much, how often, and when to ask you. A contract checks every payment. You sign once, with every
          payee in plain sight, and can revoke any permission, or all of them, at any moment. A guardian can also stop
          it, with a signature that costs nothing.
        </p>
        <h3>The number</h3>
        <p>
          It is worked out from the permissions alone. It supposes the worst agent, the worst thief and an owner who
          does nothing. The robbery then makes every payment the policy allows, to show that the number is exact. That
          no payment can pass the limits is also proved, for every possible amount and moment, by a formal check of the
          contract.
        </p>
        <h3>The bench</h3>
        <p>
          Each cable is a permission. The agent pulls it with a rod that only travels as far as the stop, which is the
          limit. A red stop marks a permission that can pay anyone.
        </p>
        <h3>Outside this page</h3>
        <p>
          The same policy can hold an agent of your own through MCP, pay for APIs with x402, and be checked in your
          repository on every change. See Connect.
        </p>
        <h3>What is real</h3>
        <p>
          The contracts are the real ones, with real signatures and gas, on an Ethereum virtual machine in this page or
          on a test network. The money, the companies and the messages are made up. The contracts follow ERC-7710 and
          refuse every network where money is real. Read the{" "}
          <a
            href="https://github.com/joaodiniscosta/taut/blob/main/docs/threat-model.md"
            target="_blank"
            rel="noreferrer"
          >
            threat model
          </a>{" "}
          and the{" "}
          <a
            href="https://github.com/joaodiniscosta/taut/blob/main/docs/security-review.md"
            target="_blank"
            rel="noreferrer"
          >
            security review
          </a>
          . Nobody else has audited them.
        </p>
        <h3>What it cannot do</h3>
        <p>
          It cannot tell a fair bill from an unfair one. If a payee you listed asks for too much, the policy only limits
          how much.
        </p>
        {asksCalm() && (
          <>
            <h3>Motion</h3>
            <p>
              Your system asks for less motion.{" "}
              <button type="button" className="link" onClick={() => setCalm(!calm())}>
                {calm() ? "Show all the motion" : "Less motion"}
              </button>
            </p>
          </>
        )}
      </div>
    </Dialog>
  );
}
