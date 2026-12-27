import { useId, useRef, useState } from "react";

/** A small question mark that opens an explanation, so that the page itself can stay quiet. */
export function Help({ about, children }) {
  const id = `help${useId().replace(/\W/g, "")}`;
  const button = useRef(null);
  const box = useRef(null);
  const off = useRef(null);
  const [at, setAt] = useState({});
  const before = (e) => {
    if (e.newState !== "open") return;
    const b = button.current.getBoundingClientRect();
    const bar = document.querySelector(".bar")?.offsetHeight ?? 0;
    const over = b.top - bar;
    const under = innerHeight - b.bottom;
    const low = under < 260 && over > under; // on the side with room, and never higher than that room
    setAt({
      maxHeight: `min(58vh, ${Math.max(90, Math.round((low ? over : under) - 21))}px)`,
      left: `max(16px, min(${Math.round(b.left - 14)}px, 100vw - var(--w) - 16px))`,
      ...(low
        ? { bottom: Math.round(innerHeight - b.top + 9), top: "auto" }
        : { top: Math.round(b.bottom + 9), bottom: "auto" }),
    });
  };
  const toggled = (e) => {
    off.current?.();
    off.current = null;
    if (e.newState !== "open") return;
    const y = scrollY;
    const go = () => {
      if (Math.abs(scrollY - y) > 24) box.current?.hidePopover?.();
    };
    addEventListener("scroll", go, { passive: true });
    off.current = () => removeEventListener("scroll", go);
  }; // it belongs to its place, so it does not stay when the page goes on
  return (
    <span className="help">
      <button type="button" ref={button} className="ask" popoverTarget={id} aria-label={`Help: ${about}`}>
        ?
      </button>
      <span
        id={id}
        ref={box}
        popover="auto"
        className="answer"
        role="note"
        style={at}
        onBeforeToggle={before}
        onToggle={toggled}
      >
        {children}
      </span>
    </span>
  );
}
/** One thing and what it means, for an explanation with several. */
export const Term = ({ name, children }) => (
  <span className="term">
    <b>{name}</b>
    {children}
  </span>
);
