// Before the first paint.
document.documentElement.dataset.js = "";
try { history.scrollRestoration = "manual"; } catch { /* a new test always starts at the top */ }

// How much moves. A system that asks for less motion gets it, except on Windows: there the same setting is switched off for
// speed, and by remote desktops, so the page moves and offers "Less motion" instead. What somebody chooses always wins.
{
  const { dataset } = document.documentElement;
  const asks = matchMedia("(prefers-reduced-motion: reduce)").matches;
  let less = asks && !/Windows/.test(navigator.userAgent);
  try { const chosen = localStorage.getItem("less-motion"); if (chosen) less = chosen === "yes"; } catch { /* the system decides */ }
  if (asks) dataset.asksCalm = "";
  if (less) dataset.calm = "";
}

// If the server fails to deliver the styles or the app, ask again instead of showing half a page.
addEventListener("error", ({ target: el }) => {
  if (!(el?.tagName === "SCRIPT" || (el?.tagName === "LINK" && el.rel === "stylesheet"))) return;
  try {
    const n = Number(sessionStorage.getItem("again")) || 0;
    if (n > 2) return;
    sessionStorage.setItem("again", n + 1);
    setTimeout(() => location.reload(), 400 + n * 1200);
  } catch { /* without storage it can't count, so it doesn't try */ }
}, true);
