import { useState } from "react";
import { PERIODS, euro } from "../lib/money";
import { badAddress, payee } from "../lib/payees";
import { uncapped } from "../policy/file";
import { EXAMPLES, MAX_ROWS } from "../session";
import { WhatYouSign } from "./Signed";

export const Problem = ({ state }) => state.problem && <p className="problem" role="alert">{state.problem}</p>;

function Amount({ value, onChange, label, empty }) {
  const has = value !== null && value !== undefined && value !== "";
  return <span className="amount">{has && "€"}<input inputMode="decimal" aria-label={label} placeholder={empty} value={value ?? ""} onChange={(e) => { const v = e.target.value.replace(",", ".").replace(/[^\d.]/g, "").replace(/^([^.]*\.)|\./g, "$1").slice(0, 9); onChange(v === "" ? null : v.endsWith(".") || /\.\d?0$/.test(v) ? v : Number(v)); }} /></span>;
}

function Row({ p, i, session }) {
  const [name, setName] = useState("");
  const add = () => { if (!name.trim()) return; if (badAddress(name)) { session.set({ problem: `“${name.trim()}” is not a valid address. Part of it may be missing, or a letter may be wrong.` }); return; } const x = payee(name); if (!p.payees.some((y) => y.handle === x.handle)) session.edit(p.id, { payees: [...p.payees, x], anyone: false }); setName(""); };
  return (
    <tr>
      <th scope="row"><i>{i + 1}</i><input className="name" aria-label={`Name of permission ${i + 1}`} value={p.label} maxLength="24" onChange={(e) => session.edit(p.id, { label: e.target.value })} /></th>
      <td data-label="Pays" className="payees">
        {p.anyone ? <b className="warn">Anyone</b> : p.payees.map((x) => <span className="chip" key={x.handle} title={`${x.handle}, ${x.address}`}>{x.name}<button type="button" onClick={() => session.edit(p.id, { payees: p.payees.filter((y) => y !== x) })} aria-label={`Remove ${x.name} from ${p.label}`}>×</button></span>)}
        {!p.anyone && p.payees.length < 4 && <input className="add" aria-label={`Add a payee to ${p.label}`} placeholder={p.payees.length ? "Add" : "Who?"} value={name} maxLength="44" onChange={(e) => setName(e.target.value)} onBlur={add} onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); add(); } }} />}
        <label className="check"><input type="checkbox" checked={p.anyone} onChange={(e) => session.edit(p.id, { anyone: e.target.checked })} />Anyone</label>
      </td>
      <td data-label="Limit"><Amount label={`Limit of ${p.label}`} value={p.limit || null} empty="0" onChange={(v) => session.edit(p.id, { limit: v ?? 0 })} /><select aria-label={`Period of ${p.label}`} value={p.period} onChange={(e) => session.edit(p.id, { period: e.target.value })}>{PERIODS.map((x) => <option key={x.id} value={x.id}>{x.each}</option>)}</select></td>
      <td data-label="Per payment"><Amount label={`Cap per payment of ${p.label}`} value={p.perPayment} empty="No cap" onChange={(v) => session.edit(p.id, { perPayment: v })} /></td>
      <td data-label="Approval after"><Amount label={`Approval threshold of ${p.label}`} value={p.approvalAfter} empty="Never" onChange={(v) => session.edit(p.id, { approvalAfter: v })} /></td>
      <td className="end"><button type="button" className="link" onClick={() => session.remove(p.id)} aria-label={`Remove permission ${p.label}`} title="Remove"><span className="word">Remove</span><span className="cross">×</span></button></td>
    </tr>
  );
}

export function Policy({ session, state }) {
  const { permissions, draft, busy, signed, changed, closed, holds, horizon, valid } = state; const done = signed && !changed && !closed; const worst = session.worst(); const short = worst.topped > worst.total; const open = uncapped(permissions);
  return (
    <div className="columns policy">
      <section>
        <h2>What may the agent pay?</h2>
        <p>Say it in your own words, or start from an example. The draft only uses names and amounts that you wrote.</p>
        <label className="field"><span className="unseen">The task</span><textarea rows="6" maxLength="1200" value={state.job} onChange={(e) => session.set({ job: e.target.value })} /></label>
        <div className="actions"><button type="button" className="button second" disabled={Boolean(busy)} onClick={() => session.draft()}>{busy === "drafting" ? "Drafting…" : "Draft the policy"}</button></div>
        <div className="examples" role="group" aria-label="Examples">{EXAMPLES.map((e) => <button type="button" className="link" key={e.id} aria-pressed={state.job === e.text} disabled={Boolean(busy)} onClick={() => session.pick(e.id)}>{e.name}</button>)}</div>
        {draft?.failed && <p className="note">The model did not answer well, so plain rules made this draft.</p>}
        {draft?.dropped?.length > 0 && <p className="note">The model also asked for {draft.dropped.join(" and ")}. That was thrown away.</p>}
      </section>
      <section>
        <div className="title"><h2>Permissions</h2><button type="button" className="button" disabled={Boolean(busy) || !state.ready || done} onClick={() => session.sign()}>{busy === "signing" ? "Signing…" : done ? "Signed" : signed ? "Sign a new policy" : "Sign the policy"}</button></div>
        <Problem state={state} />
        <div className="scroll"><table className="editor">
          <thead><tr><th scope="col">Name</th><th scope="col">Pays</th><th scope="col">Limit</th><th scope="col">Per payment</th><th scope="col">Approval after</th><th><span className="unseen">Remove</span></th></tr></thead>
          <tbody>{permissions.map((p, i) => <Row key={p.id} p={p} i={i} session={session} />)}</tbody>
        </table></div>
        {permissions.length < MAX_ROWS && <button type="button" className="link add-row" onClick={() => session.add()}>Add a permission</button>}
        <div className="terms">
          <label>Test funds in the account<Amount label="Test funds in the account" value={holds} empty="0" onChange={(v) => session.setHolds(Number(v) || 0)} /></label>
          <label>Policy valid for<select value={valid} onChange={(e) => session.setValid(Number(e.target.value))}>{[[7, "7 days"], [30, "30 days"], [90, "90 days"], [365, "a year"]].map(([d, n]) => <option key={d} value={d}>{n}</option>)}</select></label>
          <label>Count the worst case over<select value={horizon} onChange={(e) => session.setHorizon(Number(e.target.value))}>{[[7, "7 days"], [30, "30 days"], [90, "90 days"], [365, "a year"]].map(([d, n]) => <option key={d} value={d}>{n}</option>)}</select></label>
          <label className="who-stops">Who else can stop it<select value={state.guardian.kind} onChange={(e) => session.setGuardian({ kind: e.target.value })}><option value="none">Nobody</option><option value="test">A guardian for this test</option><option value="address">A guardian of mine</option></select></label>
          {state.guardian.kind === "address" && <label className="wide">Address of the guardian<input value={state.guardian.address} placeholder="0x…" maxLength="42" spellCheck="false" autoCapitalize="off" autoComplete="off" onChange={(e) => session.setGuardian({ address: e.target.value.trim() })} /></label>}
          {open.length > 0 && <p className="small">{open.length === permissions.length ? "Every permission" : open.map((x) => `“${x}”`).join(", ")} can pay its whole limit in one payment. If the bills are smaller, a cap per payment refuses one that is inflated.</p>}
          {short && <p className="small">The account holds less than these limits allow. If more money comes in, the agent could cost up to {euro(worst.topped)}.</p>}
        </div>
        <WhatYouSign session={session} state={state} />
      </section>
    </div>
  );
}
