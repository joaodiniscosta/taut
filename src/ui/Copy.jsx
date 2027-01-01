import { useState } from "react";

/** Puts a text on the clipboard, and says so for a moment. */
export function Copy({ text }) {
  const [done, setDone] = useState(false);
  return (
    <button
      type="button"
      className="link"
      onClick={() =>
        navigator.clipboard.writeText(text).then(
          () => {
            setDone(true);
            setTimeout(() => setDone(false), 1600);
          },
          () => {},
        )
      }
    >
      {done ? "Copied" : "Copy"}
    </button>
  );
}
