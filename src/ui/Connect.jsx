import { useRef, useState } from "react";
import { fromMoney } from "../lib/money";
import { save } from "../lib/save";
import { linkOf } from "../lib/stop-link";
import { NAME } from "../name";
import { Dialog } from "./Setup";

const PACK = "https://joaodiniscosta.github.io/taut/taut.tgz";
const REPO = "https://github.com/joaodiniscosta/taut";
function Copy({ text, label, short }) {
  const [done, setDone] = useState(false);
  return (
    <div className={`copy${short ? " short" : ""}`}>
      <pre tabIndex="0" aria-label={label}>
        {text}
      </pre>
      <button
        type="button"
        className="link"
        onClick={() =>
          navigator.clipboard.writeText(text).then(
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
    </div>
  );
}

/** The same policy outside this page: with an agent of your own, in your repository, and in the hands of its guardian. */
export function Connect({ session, state, onClose }) {
  const input = useRef(null);
  const [problem, setProblem] = useState(null);
  const away = state.place.kind === "wallet" && session.current;
  const file = `${NAME.toLowerCase()}-policy.json`;
  const agent = `${NAME.toLowerCase()}-agent.json`;
  const watch = `${NAME.toLowerCase()}-watch.json`;
  const open = async (f) => {
    try {
      if (f.size > 100_000) throw Object.assign(new Error("That file is too big to be a policy."), { friendly: true });
      session.load(await f.text());
      setProblem(null);
      onClose();
      session.go(0);
    } catch (error) {
      setProblem(error.friendly ? error.message : "That file could not be read.");
    }
  };
  const config = `{
  "mcpServers": {
    "taut": {
      "command": "npx",
      "args": ["-y", "${PACK}",
        "mcp", "${away ? "--agent" : "--policy"}", "/path/to/${away ? agent : file}"]
    }
  }
}`;
  const guard = away && state.guardian.kind === "address";
  return (
    <Dialog title="Use this policy elsewhere" onClose={onClose}>
      <div className="prose">
        <h3>The policy as a file</h3>
        <p>
          A short JSON file that people can read, review and keep next to their code. A policy signed here stays as it
          is.
        </p>
        <div className="actions">
          <button
            type="button"
            className="button second"
            onClick={() => save(file, session.file(), "application/json")}
          >
            Save the policy
          </button>
          <button type="button" className="link" disabled={Boolean(state.busy)} onClick={() => input.current.click()}>
            Open a policy file
          </button>
          <input
            ref={input}
            type="file"
            accept=".json,application/json"
            hidden
            onChange={(e) => {
              const [f] = e.target.files;
              e.target.value = "";
              if (f) open(f);
            }}
          />
        </div>
        {problem && (
          <p className="problem lines" role="alert">
            {problem}
          </p>
        )}
        <h3>An agent of your own, with MCP</h3>
        <p>
          {away ? (
            <>
              Your agent gets four tools: see its limits, pay, buy from an API, and see what it paid. It uses the policy
              you signed on {state.place.name}. The file holds the agent’s key, so keep it private. If it leaks, the
              thief gets what the number at the top says, and no more.
            </>
          ) : (
            <>
              Your agent gets four tools: see its limits, pay, buy from an API, and see what it paid. Like this it plays
              in a sandbox on your computer, with the real contracts and money that is worth nothing. To use a public
              test network, change it in Setup and sign.
            </>
          )}
        </p>
        {away && (
          <div className="actions">
            <button
              type="button"
              className="button second"
              onClick={() => save(agent, session.agentFile(), "application/json")}
            >
              Save the agent file
            </button>
          </div>
        )}
        <Copy label="Settings for an MCP client" text={config} />
        <h3>Every change to a policy, checked</h3>
        <p>
          This GitHub Action signs the policy on real contracts, attacks the agent and robs the account. It fails when
          the worst case is above what you allow, and can write in the pull request what the change would cost.
        </p>
        <Copy
          label="A step for a GitHub workflow"
          text={`- uses: actions/checkout@v4\n- uses: joaodiniscosta/taut@main\n  with:\n    policy: policies/*.json\n    max-loss: ${Math.max(1, Math.ceil(fromMoney(session.worstOfDraft())))}`}
        />
        {away && (
          <>
            <h3>Keep this link</h3>
            <p>
              With it, {guard ? "you or the guardian" : "you"} can stop the policy at any time, from any browser with
              the right wallet, with a signature and without ether. As the owner you can also revoke one permission,
              approve a payment, or take the money out. It holds nothing secret. When you close this tab the page
              forgets the policy, but an agent that has its file can go on paying until the policy ends: this link is
              then the way back to it.
            </p>
            <Copy short label="Link to the policy" text={linkOf(session.stopRequest())} />
          </>
        )}
        {guard && (
          <>
            <h3>A monitor</h3>
            <p>
              Let a program do it. It reads the payments from the network, tells your SIEM what is not normal, and stops
              the agent when it is serious. It needs this file, and the key of the guardian.
            </p>
            <div className="actions">
              <button
                type="button"
                className="button second"
                onClick={() => save(watch, session.watchFile(), "application/json")}
              >
                Save the watch file
              </button>
            </div>
            <Copy
              label="Command for the monitor"
              text={`npx -y ${PACK} \\\n  watch ${watch} --key guardian.key --stop high \\\n  --webhook https://your-siem.example/alerts`}
            />
          </>
        )}
        <p className="small">
          More in{" "}
          <a href={REPO} target="_blank" rel="noreferrer">
            the repository
          </a>
          .
        </p>
      </div>
    </Dialog>
  );
}
