// The bench is something to look at. Whoever scrolls wants to read, so with the first scroll it goes, all of it,
// and the work takes the screen. Coming back up is an ordinary scroll: nothing moves by itself there.
import { useEffect, useState } from "react";
import { calm } from "./calm";

const TIME = 480;
const DOWN = new Set(["ArrowDown", "PageDown", " "]);
const ease = (k) => 1 - (1 - k) ** 3; // it goes on from the movement of the hand, and settles

let frame = 0;
const halt = () => {
  cancelAnimationFrame(frame);
  frame = 0;
};
/** Moves the page to `to`. Whoever scrolls meanwhile is never held back. */
function glide(to) {
  halt();
  const from = scrollY;
  const start = performance.now();
  const down = to > from;
  const step = (now) => {
    const k = Math.min(1, Math.max(0, (now - start) / TIME));
    const at = from + (to - from) * ease(k);
    scrollTo(0, down ? Math.max(scrollY, at) : Math.min(scrollY, at));
    frame = k < 1 && (down ? scrollY < to : scrollY > to) ? requestAnimationFrame(step) : 0;
  };
  frame = requestAnimationFrame(step);
}
export const toTop = () => {
  if (!calm()) glide(0);
  else scrollTo(0, 0);
};

/** Where the work starts, right under the bar. */
const edge = () => {
  const main = document.querySelector("main");
  const bar = document.querySelector(".bar");
  return main && bar ? main.getBoundingClientRect().top + scrollY - bar.offsetHeight : 0;
};

/** Sees the bench out with the first scroll, and says whether its number is out of sight. */
export function useLeaving(step) {
  const [away, setAway] = useState(false);
  useEffect(() => {
    const wide = matchMedia("(min-width: 1101px) and (pointer: fine)");
    let asked = -Infinity;
    let last = scrollY;
    const wheel = (e) => {
      if (e.ctrlKey) return;
      if (e.deltaY > 0) asked = performance.now();
      else if (e.deltaY < 0) {
        asked = -Infinity;
        halt();
      }
    };
    const key = (e) => {
      if (DOWN.has(e.key) && !e.shiftKey && !e.target.closest("input, textarea, select, [role=dialog], dialog"))
        asked = performance.now();
      else if (["ArrowUp", "PageUp", "Home", "End"].includes(e.key)) {
        asked = -Infinity;
        halt();
      }
    };
    const scroll = () => {
      const y = scrollY;
      const down = y > last;
      last = y;
      setAway(y > 96);
      if (frame || !down || performance.now() - asked > 300 || step === 0 || !wide.matches || calm()) return; // on the first step, what is written shows on the bench
      const to = Math.round(edge());
      if (y > 0 && y < to && document.documentElement.scrollHeight - innerHeight >= to) glide(to);
    };
    scroll();
    addEventListener("wheel", wheel, { passive: true });
    addEventListener("keydown", key);
    addEventListener("pointerdown", halt);
    addEventListener("scroll", scroll, { passive: true });
    return () => {
      halt();
      removeEventListener("wheel", wheel);
      removeEventListener("keydown", key);
      removeEventListener("pointerdown", halt);
      removeEventListener("scroll", scroll);
    };
  }, [step]);
  return away;
}
