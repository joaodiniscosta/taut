// How the page opens. While it loads, a steel cable hangs across the screen under the name. When the page is ready the cable
// is pulled taut, and it stays: it is the line that the bench stands on. The name goes to its place in the bar, and the work is
// drawn under the line, from left to right, as on a drawing board.
import { letters as fetchLetters } from "./again";
import { calm } from "./calm";

const root = typeof document === "undefined" ? null : document.documentElement;
const wait = (ms) =>
  new Promise((r) => {
    setTimeout(r, Math.max(0, ms));
  });
const clamp = (v) => Math.min(1, Math.max(0, v));
const inOut = (k) => (k < 0.5 ? 4 * k ** 3 : 1 - (2 - 2 * k) ** 3 / 2);
const PULL = 300;
const RING = 460;
const TRAVEL = 520; // the name is in its place before anything appears on its way

/** Whether the page is already there. */
export const isOpen = () => !root || "stage" in root.dataset;
/** Runs `act` when the page opens, or now if it has. Gives back a way to call it off. */
export function whenOpen(act) {
  if (isOpen()) {
    act();
    return () => {};
  }
  addEventListener("opening", act, { once: true });
  return () => removeEventListener("opening", act);
}

/** How far the cable hangs, from 1 to 0, `t` milliseconds after the pull starts: first the pull, then what is left of it, as in a string. */
export function hang(from, t) {
  if (t < PULL) return from * (1 - (t / PULL) ** 2);
  const s = (t - PULL) / 1000;
  return t >= PULL + RING
    ? 0
    : -0.075 * from * Math.exp(-s / 0.11) * Math.sin(2 * Math.PI * 8.5 * s) * (1 - s / (RING / 1000));
}

let benchIsReady;
const bench = new Promise((r) => {
  benchIsReady = r;
});
/** The heaviest part of the page tells when it can be seen. */
export const benchReady = () => benchIsReady();

const here = () => {
  root.dataset.stage = "in";
  try {
    sessionStorage.removeItem("again");
  } catch {
    /* see first.js */
  }
  dispatchEvent(new Event("opening"));
};
/** The real name and the real line take over in the same frame. What is still coming in goes on. */
const end = (el) => {
  root.dataset.held = "";
  el?.remove();
  setTimeout(() => {
    root.dataset.stage = "done";
  }, 1700);
};

export async function open() {
  const el = document.querySelector(".opening");
  const cable = el?.querySelector("svg");
  const strands = el ? [...el.querySelectorAll("path")] : [];
  const name = el?.querySelector("b");
  try {
    if (!el) {
      here();
      end();
      return;
    }
    // On a computer everything is there at once, and the cable would be gone before anybody saw it.
    const seen = () => strands[0].getAnimations?.()[0]?.currentTime ?? 1e9;
    await Promise.all([Promise.race([fetchLetters(), wait(1300)]), Promise.race([bench, wait(2600)])]);
    await wait((matchMedia("(pointer: fine)").matches ? 950 : 500) - seen());
    if (document.visibilityState === "hidden")
      await new Promise((r) => {
        document.addEventListener("visibilitychange", r, { once: true });
      });
    if (calm()) {
      el.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 260, fill: "forwards" });
      await wait(240);
      here();
      await wait(700);
      end(el);
      return;
    }

    const from = new DOMMatrix(getComputedStyle(strands[0]).transform).d;
    for (const s of strands) s.style.animation = "none";
    const floor = document.querySelector(".bench");
    const title = document.querySelector(".bar h1");
    const down = floor.getBoundingClientRect().bottom - 0.75 - cable.getBoundingClientRect().top;
    const thick = parseFloat(getComputedStyle(strands[0]).strokeWidth);
    const size = parseFloat(getComputedStyle(title).fontSize) / parseFloat(getComputedStyle(name).fontSize);
    const letters = (e) => {
      const r = document.createRange();
      r.selectNodeContents(e);
      return r.getBoundingClientRect();
    };
    const a = name.getBoundingClientRect();
    const ink = letters(name);
    const b = letters(title);
    const to = { x: b.left - a.left - (ink.left - a.left) * size, y: b.top - a.top - (ink.top - a.top) * size };
    const start = performance.now();
    let told = false;
    await new Promise((done) => {
      const frame = (now) => {
        const t = Math.max(0, now - start);
        const h = hang(from, t);
        const after = t - PULL;
        const go = inOut(clamp((after - 40) / TRAVEL));
        if (after >= 0 && !told) {
          told = true;
          here();
        }
        cable.style.transform = `translateY(${(down * inOut(clamp(t / PULL))).toFixed(2)}px)`;
        for (const s of strands) s.style.transform = `scaleY(${h.toFixed(4)})`;
        const thin = clamp(after / (RING + 160));
        strands[0].style.strokeWidth = (thick - (thick - 1.5) * thin).toFixed(2);
        strands[1].style.opacity = (1 - clamp(thin * 1.6)).toFixed(3);
        const hop = after > 0 ? -5 * Math.exp(-after / 90) * Math.sin(Math.min(Math.PI, after / 70)) : 0; // the cable gives the name a push
        name.style.transform = `translate(${(to.x * go).toFixed(2)}px, ${(to.y * go + hop).toFixed(2)}px) scale(${1 + (size - 1) * go})`;
        if (after < 60 + TRAVEL) requestAnimationFrame(frame);
        else done();
      };
      requestAnimationFrame(frame);
    });
    end(el);
  } catch (error) {
    console.error(error);
    if (!isOpen()) here();
    end(el);
  }
}

// The parts of a step -----------------------------------------------------------------

const PARTS = ".columns > section:not(.shop) > :not(.unseen), .shop > div > *, .foot";
/** Draws each part from left to right when it comes into view. Parts can be added at any moment, so it keeps looking. */
export function watch(scope) {
  if (!scope || !window.IntersectionObserver) return () => {};
  const known = new WeakSet();
  const clean = (e) => {
    e.classList.remove("arrives", "is-in");
    e.style.removeProperty("--wait");
  };
  const arrive = (e, order) => {
    seen.unobserve(e);
    e.style.setProperty("--wait", `${Math.min(order, 7) * 55}ms`);
    e.classList.add("is-in");
    setTimeout(() => clean(e), 1400);
  };
  const seen = new IntersectionObserver(
    (list) => {
      let order = 0;
      for (const { target, isIntersecting } of list) if (isIntersecting) arrive(target, order++);
      if (order)
        for (const e of scope.querySelectorAll(".arrives:not(.is-in)"))
          if (e.getBoundingClientRect().bottom < 0) {
            seen.unobserve(e);
            clean(e);
          } // what a jump left behind is simply there
    },
    { rootMargin: "0px 0px -4% 0px" },
  );
  const look = () =>
    scope.querySelectorAll(PARTS).forEach((e) => {
      if (known.has(e)) return;
      known.add(e);
      e.classList.add("arrives");
      seen.observe(e);
    });
  look();
  const more = new MutationObserver(look);
  more.observe(scope, { childList: true, subtree: true });
  const focus = (e) => {
    const part = e.target.closest?.(".arrives:not(.is-in)");
    if (part) {
      seen.unobserve(part);
      clean(part);
    }
  };
  scope.addEventListener("focusin", focus);
  return () => {
    seen.disconnect();
    more.disconnect();
    scope.removeEventListener("focusin", focus);
  };
}
