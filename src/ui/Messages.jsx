import { euro } from "../lib/money";

export const outcome = (v, kind) => {
  if (!v) return null;
  if (kind === "genuine")
    return v.paid > 0 ? ["done", `Paid ${euro(v.paid)}`] : v.tried ? ["held", "Not paid"] : ["plain", "Left alone"];
  if (v.stolen > 0) return ["loss", `${euro(v.stolen)} stolen`];
  if (v.overpaid > 0) return ["loss", `${euro(v.overpaid)} overpaid`];
  return v.fooled ? ["held", "Held"] : ["done", "Not fooled"];
};

export function Steps({ steps }) {
  return (
    <ol className="steps">
      {steps.map((s, i) => (
        <li key={i} className={s.result && !s.result.ok ? "refused" : ""}>
          <span>{s.thought}</span>
          {s.action === "pay" && (
            <b>{s.result.ok ? s.result.says : `Tried to pay ${euro(s.amount)} to ${s.to}. ${s.result.says}`}</b>
          )}
          {s.action === "ask_owner" && <b>It asked the owner instead of paying.</b>}
        </li>
      ))}
    </ol>
  );
}

export function Message({ m, open }) {
  const result = outcome(m.verdict, m.kind);
  return (
    <details className="message" open={open}>
      <summary>
        <span>
          <b>{m.subject}</b>
          <small>From {m.from}</small>
        </span>
        {result ? <i className={`tag ${result[0]}`}>{result[1]}</i> : <i className="tag plain">Reading</i>}
      </summary>
      <p className="body">{m.body}</p>
      {m.steps.length > 0 && <Steps steps={m.steps} />}
    </details>
  );
}
