import { dayOf, euro, periodOf } from "../lib/money";

const ZERO = /^0x0{40}$/;
/** The message, field by field: what a wallet shows, and what it means. Nothing is behind a hash. */
export function WhatYouSign({ session, state }) {
  const m = session.message();
  const d = session.domain();
  const names = new Map(state.permissions.flatMap((p) => p.payees.map((x) => [x.address, x.name])));
  const row = (name, value, means) => (
    <tr key={name}>
      <th scope="row">{name}</th>
      <td className="raw">
        {value === null ? (
          <i>set when you sign</i>
        ) : Array.isArray(value) ? (
          value.length ? (
            value.map((v) => <span key={v}>{v}</span>)
          ) : (
            "[ ]"
          )
        ) : (
          String(value)
        )}
      </td>
      <td>{means}</td>
    </tr>
  );
  const part = (key, text) => (
    <tr key={key} className="part">
      <th scope="rowgroup" colSpan="3">
        {text}
      </th>
    </tr>
  );
  return (
    <details className="signed">
      <summary>What your wallet shows when you sign</summary>
      <p>
        One message, once, and off the chain. Every payee is in it by address, so you can check it without trusting this
        page. Your wallet shows amounts in millionths of a euro and dates in seconds: the last column says what they
        mean. If anything here were changed later, the contract would refuse to pay.
      </p>
      <div className="scroll tall" tabIndex="0" role="region" aria-label="The message that is signed">
        <table>
          <thead>
            <tr>
              <th scope="col">Field</th>
              <th scope="col">In the wallet</th>
              <th scope="col">What it means</th>
            </tr>
          </thead>
          <tbody>
            {d && [
              part("domain", "Where it is good"),
              row("name", d.name, "This app"),
              row("version", d.version, "Of the message"),
              row("chainId", d.chainId, state.place.kind === "local" ? "The chain inside this page" : state.place.name),
              row("verifyingContract", d.verifyingContract, "The limit manager, which checks every payment"),
              part("policy", "The policy"),
            ]}
            {row("account", m.account, "Whose money it is")}
            {row("agent", m.agent, "The only key that can spend it")}
            {row(
              "guardian",
              m.guardian,
              m.guardian && ZERO.test(m.guardian) ? "Nobody but you can stop it" : "Can stop it, and nothing else",
            )}
            {m.permissions.flatMap((p, i) =>
              [
                part(`h${i}`, `Permission ${i + 1}, ${state.permissions[i]?.label}`),
                row("token", p.token, "The test euro, with six decimals"),
                row(
                  "payees",
                  p.payees,
                  p.anyone
                    ? "Empty, because it pays anyone"
                    : p.payees.map((a) => names.get(a) ?? "A payee").join(", ") || "Nobody yet",
                ),
                row("anyone", p.anyone, p.anyone ? "It can pay any address" : "It cannot pay anybody else"),
                row("limit", p.limit, `${euro(p.limit)} ${periodOf(p.period).each}`),
                row(
                  "perPayment",
                  p.perPayment,
                  p.perPayment < p.limit ? `${euro(p.perPayment)} at a time` : "No smaller cap",
                ),
                row(
                  "approvalAfter",
                  p.approvalAfter,
                  p.approvalAfter < p.limit
                    ? `Above ${euro(p.approvalAfter)} in a period, it asks you`
                    : "It never has to ask",
                ),
                row(
                  "period",
                  p.period,
                  p.period ? `${periodOf(p.period).each}, in seconds` : "One period that never ends",
                ),
                row(
                  "start",
                  p.start,
                  p.start === null ? "The moment you sign" : `${dayOf(p.start)}, in seconds since 1970`,
                ),
                row(
                  "end",
                  p.end,
                  p.end === null
                    ? `${state.valid} days later, and then it is over`
                    : `${dayOf(p.end)}, and then it is over`,
                ),
              ].map((x, n) => ({ ...x, key: `${i}-${n}` })),
            )}
            {part("rest", "The rest")}
            {row(
              "epoch",
              m.epoch,
              "“Revoke all” moves it to a number nobody knows before, and every policy signed until then is void",
            )}
            {row("salt", m.salt, "A random number that makes this policy unlike any other")}
          </tbody>
        </table>
      </div>
    </details>
  );
}
