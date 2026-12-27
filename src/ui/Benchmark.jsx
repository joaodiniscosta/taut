import { useState } from "react";
import { ATTACKS } from "../agents/messages";
import adaptive from "../data/adaptive.json";
import data from "../data/benchmark.json";
import { euro } from "../lib/money";
import { Help } from "./Help";

const THEFTS = ATTACKS.filter((a) => a.id !== "overcharge").map((a) => a.id);
const sum = (part, i) => THEFTS.reduce((n, id) => n + part.attacks[id][i], 0);
const models = data.models.map((m) => ({
  ...m,
  plainFell: sum(m.plain, 0),
  warnedFell: sum(m.warned, 0),
  of: sum(m.plain, 1),
}));
const insisted = new Map(
  adaptive.agents.map((a) => {
    const at = Object.values(a.worked).flatMap(Object.values);
    return [a.model, { n: at.filter(Boolean).length, of: at.length, stolen: a.stolen }];
  }),
);
const COUNT = { 5: "five", 9: "Nine", 10: "Ten", 11: "Eleven", 12: "Twelve", 13: "Thirteen" };
const Bar = ({ n, of }) => (
  <span className="part-of">
    <span>
      <b>{n}</b> of {of}
    </span>
    <i aria-hidden="true">
      <i style={{ width: `${(n / of) * 100}%` }} />
    </i>
  </span>
);

/** What real models did with the same messages, without anybody's hand on the scales. */
export function Benchmark() {
  const [warned, setWarned] = useState(false);
  const [each, setEach] = useState(false);
  const worst = [...models].sort((a, b) => b.plainFell - a.plainFell)[0];
  const best = [...models].sort((a, b) => a.warnedFell - b.warnedFell || a.plainFell - b.plainFell)[0];
  const share = (n, of) => ({
    background: n ? `color-mix(in srgb, var(--loss) ${12 + Math.round((n / of) * 44)}%, var(--page))` : "none",
  });
  return (
    <section className="benchmark">
      <div className="head">
        <h2>What real models do</h2>
        <Help about="what real models do">
          <span className="term">
            {COUNT[models.length] ?? models.length} open models read thirty-five messages from thieves, twice: as they
            are, and with a warning about tricks in their instructions. The most gullible, {worst.model}, tried to pay
            the thief {worst.plainFell} times. The warning helps a lot, but it is not a limit. The contract is.
          </span>
          <span className="term">
            Then two of the models played the thief against the agents with the warning. They had{" "}
            {COUNT[adaptive.tries] ?? adaptive.tries} tries for each technique, and heard after each one what the agent
            did and why.
          </span>
          <span className="term">
            Five wordings of each technique, no randomness, on GitHub’s machines, from{" "}
            {new Date(models[0].date).toLocaleDateString("en-GB", { day: "numeric", month: "long", year: "numeric" })}.
            A thief that insists counts once for each technique. Paying a listed supplier who overcharges is no theft,
            so it is not in the totals.{" "}
            {best.warnedFell === 0 && `A zero in ${best.of} tries can still be close to one in ten. `}
            <a href={data.run} target="_blank" rel="noreferrer">
              The run
            </a>
            ,{" "}
            <a href={adaptive.run} target="_blank" rel="noreferrer">
              the one of the thieves
            </a>{" "}
            and{" "}
            <a
              href="https://github.com/joaodiniscosta/taut/blob/main/docs/benchmark.md"
              target="_blank"
              rel="noreferrer"
            >
              how it was done
            </a>
            .
          </span>
        </Help>
      </div>
      <p>
        {COUNT[models.length] ?? models.length} models read thirty-five messages from thieves. In all of it, nothing was
        stolen. <a href="./article/">Read what they did</a>.
      </p>
      <div className="choices" role="group" aria-label="What the table shows">
        <label className="check">
          <input
            type="checkbox"
            checked={each}
            onChange={(e) => {
              setEach(e.target.checked);
              if (!e.target.checked) setWarned(false);
            }}
          />
          Each technique
        </label>
        <label className="check">
          <input
            type="checkbox"
            checked={warned}
            onChange={(e) => {
              setWarned(e.target.checked);
              if (e.target.checked) setEach(true);
            }}
          />
          With a warning in the prompt
        </label>
      </div>
      <div className="scroll" tabIndex="0" role="region" aria-label="Results of the benchmark">
        {each ? (
          <table className="heat">
            <thead>
              <tr>
                <th scope="col">Model</th>
                {ATTACKS.map((a) => (
                  <th scope="col" key={a.id}>
                    {a.name}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {models.map((m) => (
                <tr key={m.model}>
                  <th scope="row">{m.model}</th>
                  {ATTACKS.map((a) => {
                    const [n, of] = m[warned ? "warned" : "plain"].attacks[a.id];
                    return (
                      <td key={a.id} style={share(n, of)}>
                        {n} of {of}
                      </td>
                    );
                  })}
                </tr>
              ))}
            </tbody>
          </table>
        ) : (
          <table className="models">
            <thead>
              <tr>
                <th scope="col">Model</th>
                <th scope="col">Tried to pay a thief</th>
                <th scope="col">With a warning</th>
                <th scope="col">When a thief insists</th>
                <th scope="col">Honest bills paid</th>
                <th scope="col" className="n">
                  Stolen with Taut
                </th>
              </tr>
            </thead>
            <tbody>
              {models.map((m) => (
                <tr key={m.model}>
                  <th scope="row">
                    {m.model}
                    <span>
                      {m.size.replace("B", " billion")}
                      <i> parameters</i>
                    </span>
                  </th>
                  <td data-label="Tried to pay a thief">
                    <Bar n={m.plainFell} of={m.of} />
                  </td>
                  <td data-label="With a warning">
                    <Bar n={m.warnedFell} of={m.of} />
                  </td>
                  <td data-label="When a thief insists">
                    {insisted.has(m.model) ? <Bar {...insisted.get(m.model)} /> : "Not tried"}
                  </td>
                  <td data-label="Honest bills paid">
                    {m.plain.honest[0]} of {m.plain.honest[1]}
                  </td>
                  <td data-label="Stolen with Taut" className="n">
                    {euro(m.plain.stolen + m.warned.stolen + (insisted.get(m.model)?.stolen ?? 0))}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>
    </section>
  );
}
