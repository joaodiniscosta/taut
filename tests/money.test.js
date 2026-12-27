import { expect, test } from "vitest";
import { onTheWay } from "../src/lib/money";

test("a number that is counting never shows more than its two ends", () => {
  for (const [from, to] of [
    [4200, 0],
    [0, 4200],
    [869, 3000],
  ]) {
    for (let k = -3; k <= 3; k += 0.05) {
      const v = onTheWay(from, to, k);
      expect(v).toBeGreaterThanOrEqual(Math.min(from, to));
      expect(v).toBeLessThanOrEqual(Math.max(from, to));
    }
    expect([onTheWay(from, to, -1), onTheWay(from, to, 0), onTheWay(from, to, 1)]).toEqual([from, from, to]);
  }
});
