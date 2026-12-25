import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { expect, test } from "vitest";

test("the compiled contracts in the app match their source", () => {
  const file = new URL("../src/chain/contracts.json", import.meta.url);
  const before = readFileSync(file, "utf8");
  execFileSync(process.execPath, ["scripts/compile.js"]);
  expect(readFileSync(file, "utf8")).toBe(before);
});
