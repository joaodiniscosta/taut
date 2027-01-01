// The server sometimes fails for a moment. What is missing is asked for again, instead of showing half a page.
const FAMILY = "Saira Variable";
export const wait = (ms) =>
  new Promise((r) => {
    setTimeout(r, ms);
  });

/** The letters of the page. A font that failed once stays failed, so it is asked for under another address. */
export async function letters() {
  try {
    if ((await document.fonts.load(`640 40px "${FAMILY}"`)).length) return true;
  } catch {
    /* asked again below */
  }
  const file = document.querySelector('link[rel="preload"][as="font"]')?.href;
  if (!file) return false;
  for (let n = 1; n < 5; n++) {
    await wait(n * 350);
    try {
      document.fonts.add(
        await new FontFace(FAMILY, `url("${file}?again=${n}") format("woff2")`, {
          weight: "100 900",
          stretch: "50% 125%",
          display: "swap",
        }).load(),
      );
      return true;
    } catch {
      /* once more */
    }
  }
  return false;
}

/** A part of the program that did not arrive cannot be asked for twice by the same page, so the page itself comes again, three times at most, and never once somebody can use it. */
export function comeBack(error, open) {
  if (open || !/import|module|fetch|load/i.test(String(error?.message))) return false;
  try {
    const n = Number(sessionStorage.getItem("again")) || 0;
    if (n > 2) return false;
    sessionStorage.setItem("again", n + 1);
    setTimeout(() => location.reload(), 400 + n * 1200);
    return true;
  } catch {
    return false;
  }
}
