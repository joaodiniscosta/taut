import { useEffect, useMemo, useRef, useState } from "react";
import { comeBack } from "../lib/again";
import { calm as still } from "../lib/calm";
import { benchReady, isOpen, whenOpen } from "../lib/opening";
import { euro, fromMoney, periodOf } from "../lib/money";

/** Lets the tests behind the scenes: only on purpose. */
export const inspect = import.meta.env.DEV || location.hash === "#inspect";

/** What the session can ask the bench to show, before the bench has even loaded. */
export function makeStage() {
  const calm = still();
  const wait = (ms) =>
    new Promise((r) => {
      setTimeout(r, calm ? ms * 0.2 : ms);
    });
  const stage = {
    bench: null,
    async attempt(i, ok) {
      if (!ok) stage.bench?.jerk(i);
      await wait(ok ? 620 : 520);
    },
    pause: wait,
  };
  return stage;
}

/** The same reading as a flat drawing, for a device that cannot draw the bench. */
function Flat({ rows }) {
  return (
    <div className="flat" aria-hidden="true">
      {rows.map((r, i) => (
        <div key={i} className={`${r.revoked ? "revoked" : ""}${r.open ? " open" : ""}`}>
          <i style={{ width: `${r.used * 100}%` }} />
        </div>
      ))}
    </div>
  );
}

export function Bench({ session, state, stage }) {
  const box = useRef(null);
  const canvas = useRef(null);
  const lefts = useRef([]);
  const rights = useRef([]);
  const spots = useRef([]);
  const [flat, setFlat] = useState(false);
  const [ready, setReady] = useState(false);
  const { permissions, robbery } = state;
  const usage = session.usage();
  const live = session.current;
  const rows = useMemo(
    () =>
      permissions.map((p, i) => ({
        used: robbery?.usage?.[i]?.used ?? usage[i]?.used ?? 0,
        revoked: Boolean(usage[i]?.revoked || usage[i]?.expired),
        open: p.anyone,
      })),
    // What was used changes with the clock and with each payment, which the state says.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [permissions, robbery, state.live, state.now, live],
  );
  const latest = useRef({});
  latest.current = { rows, count: permissions.length };

  useEffect(() => {
    let gone = false;
    let bench = null;
    let sized = null;
    const c = canvas.current;
    const el = box.current;
    const undo = [];
    import("../bench/bench")
      .then(({ createBench }) => {
        if (gone) return;
        const on = (target, name, f, options) => {
          target.addEventListener(name, f, options);
          undo.push(() => target.removeEventListener(name, f, options));
        };
        bench = createBench(c, {
          calm: still(),
          slack: !isOpen(),
          onFrame: (places) => {
            const narrow = el.clientWidth < 760;
            spots.current = places;
            const leftmost = Math.min(...places.map((p) => p.left[0]));
            const rightmost = Math.max(...places.map((p) => p.right[0]));
            places.forEach((p, i) => {
              const l = lefts.current[i];
              const r = rights.current[i];
              if (!l || !r) return;
              if (narrow) {
                l.style.removeProperty("--room");
                r.style.removeProperty("--room");
                l.style.transform = `translate(16px, ${(p.cable[1] - 18).toFixed(1)}px) translateY(-100%)`;
                r.style.transform = `translate(${el.clientWidth - 16}px, ${(p.cable[1] - 18).toFixed(1)}px) translate(-100%, -100%)`;
              } else {
                l.style.transform = `translate(${(leftmost - 14).toFixed(1)}px, ${p.left[1].toFixed(1)}px) translate(-100%, -50%)`;
                l.style.setProperty("--room", `${Math.max(60, Math.round(leftmost - 24))}px`);
                r.style.setProperty(
                  "--room",
                  `${Math.max(90, Math.round(el.clientWidth - rightmost - 26 - 12 - (r.querySelector(".link") && el.clientWidth > 1240 ? 72 : 0)))}px`,
                );
                r.style.transform = `translate(${(rightmost + 26).toFixed(1)}px, ${p.right[1].toFixed(1)}px) translateY(-50%)`;
              }
            });
          },
        });
        const measure = () => {
          const w = el.clientWidth;
          const h = el.clientHeight;
          if (!w || !h) return;
          const narrow = w < 760;
          const n = Math.max(1, latest.current.count);
          const head = parseFloat(getComputedStyle(el).getPropertyValue("--head")) || 0;
          const margins = narrow
            ? { left: -30, right: -30, top: head + 20, bottom: 0 }
            : {
                left: Math.max(190, (w - 1500) / 2 + 190),
                right: Math.max(w < 1240 ? 190 : 262, (w - 1500) / 2 + 262),
                top: head,
                bottom: 4,
              };
          const unit = narrow ? Math.max(48, Math.min(66, w / 6.2)) : Math.max(58, Math.min(106, w / 13));
          bench.resize({
            w,
            h,
            dpr: Math.min(window.devicePixelRatio || 1, 2),
            unit,
            rowGap: Math.min(narrow ? 58 : 84, (h - margins.top - (narrow ? 14 : 44)) / n),
            thickness: narrow ? 0.09 : 0.076,
            height: narrow ? 0.3 : 0.46,
            margins,
          });
        };
        stage.bench = bench;
        bench.set(latest.current.rows);
        measure();
        setReady(true);
        benchReady();
        undo.push(whenOpen(() => bench.tighten()));
        bench.measure = measure;
        sized = new ResizeObserver(measure);
        sized.observe(el);
        undo.push(() => sized.disconnect());

        // Drag to look around; cross a cable to feel how tight it is.
        let drag = null;
        let over = -1;
        const at = (e) => {
          const r = c.getBoundingClientRect();
          return [e.clientX - r.left, e.clientY - r.top];
        };
        on(c, "pointerdown", (e) => {
          const w = bench.where();
          drag = { x: e.clientX, y: e.clientY, ...w };
          c.setPointerCapture(e.pointerId);
        });
        on(c, "pointermove", (e) => {
          if (drag) {
            bench.turn(
              drag.turn - (e.clientX - drag.x) * 0.0022,
              drag.tilt + (e.clientY - drag.y) * (e.pointerType === "touch" ? 0 : 0.0018),
            );
            return;
          }
          const [x, y] = at(e);
          const i = spots.current.findIndex(
            (p) =>
              Math.abs(y - (p.cable[1] + (p.start[1] - p.cable[1]) * 0)) < 9 && x > p.start[0] && x < p.stop[0] - 90,
          );
          if (i !== over && i >= 0) {
            const p = spots.current[i];
            bench.pluck(i, (x - p.start[0]) / (p.stop[0] - 90 - p.start[0]), 0.012);
          }
          over = i;
        });
        const up = () => {
          if (drag) {
            drag = null;
            bench.turn(0, 0);
          }
        };
        on(c, "pointerup", up);
        on(c, "pointercancel", up);
        on(c, "webglcontextlost", (e) => {
          e.preventDefault();
          setFlat(true);
        });
        if (inspect) window.__bench = bench;
      })
      .catch((error) => {
        if (comeBack(error, isOpen())) return;
        console.warn("The bench could not be drawn", error);
        if (!gone) {
          setFlat(true);
          benchReady();
        }
      });
    return () => {
      gone = true;
      undo.forEach((f) => f());
      bench?.close();
      stage.bench = null;
    };
  }, [stage]);
  useEffect(() => {
    stage.bench?.set(rows, Boolean(robbery && !robbery.done));
  }, [rows, stage, ready]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    stage.bench?.measure?.();
  }, [permissions.length, stage]);

  return (
    <section
      aria-label="The bench"
      className={`rig${flat ? " is-flat" : ""}${ready || flat ? " ready" : ""}`}
      ref={box}
      style={{ "--n": Math.max(1, permissions.length) }}
    >
      {flat ? (
        <Flat rows={rows} />
      ) : (
        <canvas
          ref={canvas}
          role="img"
          aria-label={`A test bench with ${permissions.length} steel cable${permissions.length === 1 ? "" : "s"}, one for each permission. The tighter the cable, the closer the permission is to its limit.`}
        />
      )}
      <ol className="readings" aria-label="Permissions">
        {permissions.map((p, i) => {
          const u = usage[i];
          const limit = live ? session.policy.grant.permissions[i] : null;
          return (
            <li
              key={p.id}
              style={{ "--i": i }}
              className={u.revoked || u.expired ? "revoked" : u.used > 0.999 ? "full" : ""}
            >
              <div
                className="who"
                ref={(n) => {
                  lefts.current[i] = n;
                }}
              >
                <i>{i + 1}</i>
                <b>{p.label || "Unnamed"}</b>
                <span className={p.anyone ? "warn" : ""}>
                  {p.anyone ? "Any payee" : p.payees.map((x) => x.name).join(", ") || "No payee yet"}
                </span>
              </div>
              <div
                className="load"
                ref={(n) => {
                  rights.current[i] = n;
                }}
              >
                <b>
                  {state.stopped ? (
                    "Stopped"
                  ) : u.revoked ? (
                    "Revoked"
                  ) : u.expired ? (
                    "Expired"
                  ) : live ? (
                    <>
                      {euro(u.left)}
                      <i className={fromMoney(u.left) >= 1e4 ? "roomy" : ""}> left</i>
                    </>
                  ) : (
                    euro(fromMoney(u.limit))
                  )}
                </b>
                <span>
                  {live
                    ? `of ${euro(u.limit)} ${periodOf(limit.period).each}`
                    : periodOf({ once: 0, day: 86400, week: 604800, month: 2592000 }[p.period]).each}
                </span>
                {live && !state.closed && !u.expired && (
                  <button
                    type="button"
                    className="link"
                    disabled={Boolean(robbery && !robbery.done)}
                    onClick={() => (u.revoked ? session.restore(i) : session.revoke(i))}
                    aria-label={`${u.revoked ? "Restore" : "Revoke"} ${p.label}`}
                  >
                    {u.revoked ? "Restore" : "Revoke"}
                  </button>
                )}
              </div>
            </li>
          );
        })}
      </ol>
    </section>
  );
}
