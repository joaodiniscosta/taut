import "@fontsource-variable/saira/standard.css";
import "./styles.css";
import "./entrance.css";
import { createRoot } from "react-dom/client";
import { App } from "./App";
import { open } from "./lib/opening";

// GitHub Pages cannot forbid other sites to put this page in a frame, where they could cover a button with
// something else. So inside a frame there are no buttons.
const framed = (() => {
  try {
    return window.top !== window.self;
  } catch {
    return true;
  }
})();
if (framed) document.querySelector(".opening")?.remove();
createRoot(document.getElementById("root")).render(
  framed ? (
    <p className="framed">
      <a href="./" target="_blank" rel="noreferrer">
        Open Taut in a tab of its own
      </a>
    </p>
  ) : (
    <App />
  ),
);
open();
