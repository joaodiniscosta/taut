import { useLayoutEffect, useRef, useState } from "react";
import { plainMoney, shownMoney, typedMoney } from "../lib/typed";

/** An amount in euros. What somebody writes stays as they write it. At rest, the number is shown over the box with its thousands. */
export function Amount({ value, onChange, label, empty }) {
  const [text, setText] = useState(null);
  const [, again] = useState(0);
  const box = useRef(null);
  const caret = useRef(null);
  const inside = text ?? plainMoney(value);
  const shown = text === null ? shownMoney(value) : inside;
  useLayoutEffect(() => {
    if (caret.current === null) return;
    const at = Math.max(0, caret.current);
    caret.current = null;
    box.current?.setSelectionRange(at, at);
  });
  const write = (e) => {
    const raw = e.target.value;
    const t = typedMoney(raw);
    const kept = t ? t.text : inside;
    if (kept !== raw) {
      caret.current = (e.target.selectionStart ?? raw.length) - (raw.length - kept.length);
      again((n) => n + 1);
    }
    if (t) {
      setText(t.text);
      onChange(t.value);
    }
  };
  return (
    <span className={shown === inside ? "amount" : "amount grouped"} style={{ "--chars": Math.max(5, shown.length) }}>
      {shown !== "" && "€"}
      <span className="digits">
        <input
          ref={box}
          inputMode="decimal"
          autoComplete="off"
          aria-label={label}
          placeholder={empty}
          value={inside}
          onBlur={() => setText(null)}
          onChange={write}
        />
        {shown !== inside && <b aria-hidden="true">{shown}</b>}
      </span>
    </span>
  );
}
