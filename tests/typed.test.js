import { expect, test } from "vitest";
import { plainMoney, shownMoney, typedMoney } from "../src/lib/typed";

test("what is written stays, and means what it says", () => {
  const read = (s) => {
    const t = typedMoney(s);
    return t && [t.text, t.value];
  };
  expect(["", "5", "5.", "5.0", "5.05", "5,05", ".5", "."].map(read)).toEqual([
    ["", null],
    ["5", 5],
    ["5.", 5],
    ["5.0", 5],
    ["5.05", 5.05],
    ["5,05", 5.05],
    [".5", 0.5],
    [".", null],
  ]);
  expect(["000000", "05", "0.05", "0"].map(read)).toEqual([
    ["0", 0],
    ["5", 5],
    ["0.05", 0.05],
    ["0", 0],
  ]);
});
test("a pasted amount keeps its thousands, in either way of writing them", () => {
  expect(["€2,400", "2.400", "2 400 €", "1,200.50", "1.200,50", "900,000"].map((s) => typedMoney(s).value)).toEqual([
    2400, 2400, 2400, 1200.5, 1200.5, 900000,
  ]);
});
test("three digits after a dot or a comma are thousands, as in the text of the draft", () => {
  expect(["5.05", "5.055", "2,40", "2,400", "5.0550"].map((s) => typedMoney(s).value)).toEqual([
    5.05, 5055, 2.4, 2400, 5.055,
  ]);
});
test("what cannot be an amount is not taken", () => {
  for (const s of ["12a", "1.2.3", "1,2345,6", "-5", "1e9", "1000000000", "0x10", "Infinity"])
    expect(typedMoney(s), s).toBeNull();
});
test("amounts to read and amounts to write", () => {
  expect([900000, 1250.5, 0, null, 12].map(shownMoney)).toEqual(["900,000", "1,250.50", "0", "", "12"]);
  expect([900000, 1250.5].map(plainMoney)).toEqual(["900000", "1250.50"]);
  // a glance at €1,565.265 is a million and a half
  expect([1565.265, 5.005, 0.005].map(shownMoney)).toEqual(["1,565.2650", "5.0050", "0.005"]);
  for (const n of [0.5, 12, 1250.5, 999999999]) expect(typedMoney(plainMoney(n)).value).toBe(n);
});
