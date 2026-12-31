import { useEffect, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import { toTop, useLeaving } from "./lib/leave";
import { comeBack } from "./lib/again";
import { calm } from "./lib/calm";
import { isOpen, watch, whenOpen } from "./lib/opening";
import { euro } from "./lib/money";
import { readLink } from "./lib/stop-link";
import { NAME } from "./name";
import { STEPS, Session } from "./session";
import { Bench, inspect, makeStage } from "./ui/Bench";
import { Connect } from "./ui/Connect";
import { Details } from "./ui/Details";
import { Headline, Reminder } from "./ui/Headline";
import { Policy } from "./ui/Policy";
import { Report } from "./ui/Report";
import { About, Setup } from "./ui/Setup";
import { Stop } from "./ui/Stop";
import { Attacks, Run } from "./ui/Work";
import { WorstCase } from "./ui/WorstCase";

const PAGES = [Policy, Run, Attacks, WorstCase, Report];

export function Approval({ session, state }) {
  const a = state.approval;
  if (!a) return null;
  return (
    <div className="approval" role="alertdialog" aria-label="The agent needs your approval">
      <p>
        <b>The agent needs your approval.</b> {euro(a.amount)} to {a.to}, under {a.permission}.
      </p>
      <div>
        <button type="button" className="button" onClick={() => session.answer(true)}>
          Approve once
        </button>
        {/* It comes up at any moment, so a key that was meant for something else must not pay. */}
        <button type="button" className="button second" autoFocus onClick={() => session.answer(false)}>
          Decline
        </button>
      </div>
    </div>
  );
}

export function App() {
  const [dialog, setDialog] = useState(null);
  const [request, setRequest] = useState(() => readLink(location.hash));
  const { session, stage } = useMemo(() => {
    const st = makeStage();
    return { stage: st, session: new Session({ bench: st }) };
  }, []);
  const state = useSyncExternalStore(session.subscribe, session.get);
  const main = useRef(null);
  const first = useRef(true);
  const mark = useRef(null);
  useEffect(() => {
    if (!session.opened) {
      session.opened = true;
      session.open().catch((error) => {
        if (comeBack(error, isOpen())) return;
        console.error(error);
        session.set({ problem: "The chain inside this page could not start. Try another browser." });
      });
    }
    if (inspect) window.__session = session;
  }, [session]);
  useEffect(() => {
    if (first.current) {
      first.current = false;
      return;
    }
    scrollTo({ top: 0 });
    document.querySelector(".bar [aria-current]")?.scrollIntoView({ block: "nearest", inline: "center" });
    main.current?.focus({ preventScroll: true });
  }, [state.step]);
  useEffect(() => {
    let stop = () => {};
    const off = whenOpen(() => {
      stop = watch(main.current);
    });
    return () => {
      off();
      stop();
    };
  }, []);
  useLayoutEffect(() => {
    // the mark under the steps goes from one to the next
    const b = document.querySelector(".bar nav [aria-current]");
    if (!b) return;
    const r = { x: b.offsetLeft, w: b.offsetWidth };
    const from = mark.current;
    mark.current = r;
    if (from && from.x !== r.x && isOpen() && !calm())
      b.animate([{ transform: `translateX(${from.x - r.x}px) scaleX(${from.w / r.w})` }, { transform: "none" }], {
        duration: 380,
        easing: "cubic-bezier(.3,.1,.2,1)",
        pseudoElement: "::after",
      });
  }, [state.step]);
  const outside = state.place.kind === "wallet";
  useEffect(() => {
    if (!outside) return undefined;
    const every = setInterval(() => session.watch(), 12000);
    return () => clearInterval(every);
  }, [outside, session]);
  useEffect(() => {
    const heard = () => setRequest(readLink(location.hash));
    addEventListener("hashchange", heard);
    return () => removeEventListener("hashchange", heard);
  }, []);
  const away = useLeaving(state.step);
  const Page = PAGES[state.step];
  return (
    <div className={`app step-${state.step}`}>
      <header className="bar">
        <h1>{NAME}</h1>
        <nav aria-label="Steps">
          <ol>
            {STEPS.map((name, i) => (
              <li key={name}>
                <button
                  type="button"
                  aria-current={state.step === i ? "step" : undefined}
                  disabled={i > 0 && !session.current}
                  onClick={() => session.go(i)}
                >
                  <i>{i + 1}</i>
                  {name}
                </button>
              </li>
            ))}
          </ol>
        </nav>
        <div className="tools">
          {state.step < 4 && <Reminder session={session} state={state} shown={away} onClick={toTop} />}
          {state.signed && !state.closed && (
            <button type="button" className="link stop" onClick={() => session.revokeAll()}>
              Revoke all
            </button>
          )}
          <button type="button" className="link" onClick={() => setDialog("connect")}>
            Connect
          </button>
          <button type="button" className="link" onClick={() => setDialog("setup")}>
            Setup
          </button>
          <button type="button" className="link about" onClick={() => setDialog("about")}>
            About
          </button>
        </div>
      </header>
      <div className="bench" inert={state.step === 4}>
        <div>
          <Headline session={session} state={state} />
          <Bench session={session} state={state} stage={stage} />
        </div>
      </div>
      <Approval session={session} state={state} />
      <main ref={main} tabIndex="-1" aria-label={STEPS[state.step]}>
        <Page session={session} state={state} onSetup={() => setDialog("setup")} />
        <footer className="foot" key={`foot${state.step}`}>
          <button type="button" className="link" onClick={() => setDialog("details")}>
            Details of this test
          </button>
        </footer>
      </main>
      {request && (
        <Stop
          key={request.digest ?? "broken"}
          request={request}
          onClose={() => {
            history.replaceState(null, "", location.pathname + location.search);
            setRequest(null);
          }}
        />
      )}
      {dialog === "connect" && <Connect session={session} state={state} onClose={() => setDialog(null)} />}
      {dialog === "details" && <Details session={session} state={state} onClose={() => setDialog(null)} />}
      {dialog === "setup" && <Setup session={session} state={state} onClose={() => setDialog(null)} />}
      {dialog === "about" && <About onClose={() => setDialog(null)} />}
    </div>
  );
}
