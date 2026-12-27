// How much moves on the page. public/first.js decides it before anything is drawn.
const marks = () => (typeof document === "undefined" ? {} : document.documentElement.dataset);
export const calm = () => "calm" in marks();
/** Whether there is a choice to offer: only to people whose system asks for less motion. */
export const asksCalm = () => "asksCalm" in marks();
export function setCalm(less) {
  try {
    localStorage.setItem("less-motion", less ? "yes" : "no");
  } catch {
    return;
  }
  location.reload();
}
