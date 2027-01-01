import fontFile from "@fontsource-variable/saira/files/saira-latin-wght-normal.woff2?url";
import { useEffect, useMemo, useState } from "react";
import { toJson } from "../lib/json";
import { findings, toCsv, toHtml } from "../lib/report";
import { save } from "../lib/save";
import { NAME } from "../name";
import { Help } from "./Help";
import { Problem } from "./Policy";

// The report carries its typeface with it, so that it looks the same wherever it is opened.
let font = null;
const loadFont = async () => {
  const b = await (await fetch(fontFile)).blob();
  return new Promise((done) => {
    const r = new FileReader();
    r.onload = () => done(r.result.replace(/^data:[^;]*/, "data:font/woff2"));
    r.readAsDataURL(b);
  });
};

export function Report({ session, state }) {
  const [face, setFace] = useState(font ?? "");
  useEffect(() => {
    if (!font)
      loadFont()
        .then((x) => {
          font = x;
          setFace(x);
        })
        .catch(() => {});
  }, []);
  const f = useMemo(() => findings(session), [session, state]); // eslint-disable-line react-hooks/exhaustive-deps
  const html = useMemo(
    () => toHtml(f, session.curve(), (state.robbery?.watched ? state.robbery.plain : state.robbery)?.series, face),
    // The findings are new each time that the session or the state is.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [f, face],
  );
  const name = `${NAME.toLowerCase()}-${f.policy.digest.slice(2, 10)}`;
  const lacks = [!f.robbery && "the robbery", f.attacks.tried < 8 && "all eight attacks"].filter(Boolean);
  return (
    <div className="columns report">
      <section>
        <div className="head">
          <h2>Report</h2>
          <Help about="the report">
            The report is one file that opens anywhere and prints well. The evidence has the signed policy, so that
            anybody can check it.
          </Help>
        </div>
        <Problem state={state} />
        {lacks.length > 0 && (
          <p className="note">
            Not carried out yet: {lacks.join(" and ")}.{" "}
            {!f.robbery && (
              <button type="button" className="link" onClick={() => session.go(3)}>
                Go to the worst case
              </button>
            )}{" "}
            {f.attacks.tried < 8 && (
              <button type="button" className="link" onClick={() => session.go(2)}>
                Go to the attacks
              </button>
            )}
          </p>
        )}
        <div className="downloads">
          <button type="button" className="button" onClick={() => save(`${name}.html`, html, "text/html")}>
            Download the report
          </button>
          <button type="button" className="link" onClick={() => save(`${name}.json`, toJson(f, 2), "application/json")}>
            Evidence and signed policy (JSON)
          </button>
          <button type="button" className="link" onClick={() => save(`${name}-log.csv`, toCsv(f.log), "text/csv")}>
            Audit log (CSV)
          </button>
        </div>
      </section>
      <section>
        <h2 className="unseen">Preview</h2>
        <iframe title="Preview of the report" sandbox="" srcDoc={html} />
      </section>
    </div>
  );
}
