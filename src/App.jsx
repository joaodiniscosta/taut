import { useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import { euro, momentOf } from "./lib/money";
import { readLink } from "./lib/stop-link";
import { NAME } from "./name";
import { STEPS, Session } from "./session";
import { Bench, inspect, makeStage } from "./ui/Bench";
import { Connect } from "./ui/Connect";
import { Headline } from "./ui/Headline";
import { Policy } from "./ui/Policy";
import { Report } from "./ui/Report";
import { About, Setup } from "./ui/Setup";
import { Stop } from "./ui/Stop";
import { Attacks, Run } from "./ui/Work";
import { WorstCase } from "./ui/WorstCase";

const PAGES = [Policy, Run, Attacks, WorstCase, Report];

function Approval({ session, state }) {
  const a = state.approval; if (!a) return null;
  return (
    <div className="approval" role="alertdialog" aria-label="The agent needs your approval">
      <p><b>The agent needs your approval.</b> {euro(a.amount)} to {a.to}, under {a.permission}.</p>
      <div><button type="button" className="button" autoFocus onClick={() => session.answer(true)}>Approve once</button><button type="button" className="button second" onClick={() => session.answer(false)}>Decline</button></div>
    </div>
  );
}

/** What a drawing carries in its corner: what it is, and which version. */
function TitleBlock({ session, state }) {
  const cells = [["Policy", session.current ? session.policy.digest : "Not signed yet"], ["Account", session.deployment?.account ?? "…"], ["Signed", state.signedAt && session.current ? momentOf(state.signedAt) : "Not signed yet"], ["Agent", state.brain.name], ["Network", state.place.kind === "local" ? "Inside this page" : state.place.name], ["Sheet", `${state.step + 1} of ${STEPS.length}, ${STEPS[state.step].toLowerCase()}`]];
  return <footer className="title-block"><dl>{cells.map(([k, v]) => <div key={k}><dt>{k}</dt><dd>{v}</dd></div>)}</dl></footer>;
}

export function App() {
  const [dialog, setDialog] = useState(null); const [request, setRequest] = useState(() => readLink(location.hash));
  const { session, stage } = useMemo(() => { const st = makeStage(); return { stage: st, session: new Session({ bench: st }) }; }, []);
  const state = useSyncExternalStore(session.subscribe, session.get);
  const main = useRef(null); const first = useRef(true);
  useEffect(() => { if (!session.opened) { session.opened = true; session.open().catch((error) => { console.error(error); session.set({ problem: "The chain inside this page could not start. Try another browser." }); }); } if (inspect) window.__session = session; }, [session]);
  useEffect(() => { if (first.current) { first.current = false; return; } scrollTo({ top: 0 }); document.querySelector(".bar [aria-current]")?.scrollIntoView({ block: "nearest", inline: "center" }); main.current?.focus({ preventScroll: true }); }, [state.step]);
  const away = state.place.kind === "wallet"; useEffect(() => { if (!away) return undefined; const every = setInterval(() => session.watch(), 12000); return () => clearInterval(every); }, [away, session]);
  useEffect(() => { const heard = () => setRequest(readLink(location.hash)); addEventListener("hashchange", heard); return () => removeEventListener("hashchange", heard); }, []);
  const Page = PAGES[state.step];
  return (
    <div className={`app step-${state.step}`}>
      <header className="bar">
        <h1>{NAME}</h1>
        <nav aria-label="Steps"><ol>{STEPS.map((name, i) => <li key={name}><button type="button" aria-current={state.step === i ? "step" : undefined} disabled={i > 0 && !session.current} onClick={() => session.go(i)}><i>{i + 1}</i>{name}</button></li>)}</ol></nav>
        <div className="tools">{state.signed && !state.closed && <button type="button" className="link stop" onClick={() => session.revokeAll()}>Revoke all</button>}<button type="button" className="link" onClick={() => setDialog("connect")}>Connect</button><button type="button" className="link" onClick={() => setDialog("setup")}>Setup</button><button type="button" className="link about" onClick={() => setDialog("about")}>About</button></div>
      </header>
      {state.step < 4 && <div className="bench"><Headline session={session} state={state} /><Bench session={session} state={state} stage={stage} /></div>}
      <Approval session={session} state={state} />
      <main ref={main} tabIndex="-1" aria-label={STEPS[state.step]}><Page session={session} state={state} /><TitleBlock session={session} state={state} /></main>
      {request && <Stop key={request.digest ?? "broken"} request={request} onClose={() => { history.replaceState(null, "", location.pathname + location.search); setRequest(null); }} />}
      {dialog === "connect" && <Connect session={session} state={state} onClose={() => setDialog(null)} />}
      {dialog === "setup" && <Setup session={session} state={state} onClose={() => setDialog(null)} />}
      {dialog === "about" && <About onClose={() => setDialog(null)} />}
    </div>
  );
}
