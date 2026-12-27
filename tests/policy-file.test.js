import { expect, test } from "vitest";
import { PolicyError, readPolicy, writePolicy } from "../src/policy/file";

const good = {
  taut: 1,
  name: "Office",
  account_holds: 20000,
  valid_days: 30,
  guardian: "0x70997970C51812dc3A010C7d01b50e0d17dc79C8",
  permissions: [
    { name: "Rent", pays: ["norte-estates.test"], limit: 2400, every: "month" },
    { name: "Data", pays: "anyone", limit: 25, every: "day", max_per_payment: 5, approval_above: 0 },
    {
      name: "Print",
      pays: ["0x3C44CdDdB6a900fa2b585dd299e03d12FA4293BC", "vale-print.test"],
      limit: 100.5,
      every: "once",
    },
  ],
};
const problems = (change) => {
  try {
    readPolicy(JSON.stringify({ ...good, ...change }));
    return [];
  } catch (e) {
    expect(e).toBeInstanceOf(PolicyError);
    return e.problems;
  }
};
const row = (change) => ({ permissions: [{ ...good.permissions[0], ...change }] });

test("a policy file goes there and back without losing anything", () => {
  const p = readPolicy(JSON.stringify(good));
  expect(p).toMatchObject({ name: "Office", holds: 20000, valid: 30, guardian: good.guardian });
  expect(p.permissions[1]).toMatchObject({ anyone: true, payees: [], limit: 25, perPayment: 5, approvalAfter: 0 });
  expect(p.permissions[2].payees[0].address).toBe("0x3C44CdDdB6a900fa2b585dd299e03d12FA4293BC");
  expect(JSON.parse(writePolicy(p))).toEqual(good);
});
test("a key that nobody knows is a mistake, and it says which one you meant", () => {
  expect(problems(row({ max_per_paymnet: 5 }))[0]).toMatch(/max_per_paymnet.*Did you mean “max_per_payment”/);
  expect(problems({ gaurdian: null })[0]).toContain("“guardian”");
});
test("everything that is wrong is said at once", () => {
  expect(
    problems({ taut: 2, valid_days: 0, guardian: "0x123", ...row({ pays: [], limit: -1, every: "year", name: "" }) }),
  ).toHaveLength(7);
});
test.each([
  ["an empty list, which must never mean anyone", row({ pays: [] }), /"anyone"/],
  ["anyone inside a list", row({ pays: ["anyone"] }), /name for tests/],
  ["a name that is neither an address nor a test", row({ pays: ["norte-estates.com"] }), /norte-estates\.com/],
  [
    "an address with a wrong checksum",
    row({ pays: ["0x70997970c51812dc3A010C7d01b50e0d17dc79C8"] }),
    /not a valid address/,
  ],
  ["the same payee twice", row({ pays: ["vale-print.test", "vale-print.test"] }), /twice/],
  ["a limit as text", row({ limit: "2400" }), /limit/],
  ["a limit that is no number", row({ limit: 1e12 }), /limit/],
  ["a name that hides something", { name: "Safe\u202Eevil" }, /one line/],
  ["a name of two lines", row({ name: "a\nb" }), /one line/],
  ["nothing at all", { permissions: [] }, /at least one/],
  ["too many permissions", { permissions: Array.from({ length: 9 }, () => good.permissions[0]) }, /8 permissions/],
])("refuses %s", (_, change, says) => {
  expect(problems(change).join("\n")).toMatch(says);
});
test("what is not JSON is refused", () => {
  for (const t of ["", "{", "[]", "null", "7"]) expect(() => readPolicy(t)).toThrow(PolicyError);
});
test("two keys with the same name are refused, however they are written", () => {
  const text = JSON.stringify(good);
  const twice = (t) => {
    try {
      readPolicy(t);
      return [];
    } catch (e) {
      return e.problems;
    }
  };
  expect(twice(text)).toEqual([]);
  expect(twice(text.replace('"limit":', '"limit": 1, "limit":')).join()).toMatch(/“limit” is there twice/);
  expect(twice(text.replace('"limit":', '"l\\u0069mit": 1, "limit":')).join()).toMatch(/“limit” is there twice/); // the same word, written another way
  expect(twice(text.replace('"taut":1', '"taut":1,"permissions":[]')).join()).toMatch(/“permissions” is there twice/);
  expect(twice(JSON.stringify({ ...good, name: 'a "limit": {[ "limit": \\' }))).toEqual([]); // inside a text they are only text
});
test("nobody is not a guardian, and not a payee", () => {
  const zero = `0x${"0".repeat(40)}`;
  expect(problems({ guardian: zero }).join()).toMatch(/zero address/);
  expect(problems({ guardian: "XE7338O073KYGTWWZN0F2WZ0R8PX5ZPPZS" }).join()).toMatch(/has to be an address/);
  expect(problems({ permissions: [{ ...good.permissions[0], pays: [zero] }] }).join()).toMatch(/not a valid address/);
  expect(readPolicy(JSON.stringify({ ...good, guardian: "0x70997970c51812dc3a010c7d01b50e0d17dc79c8" })).guardian).toBe(
    "0x70997970C51812dc3A010C7d01b50e0d17dc79C8",
  );
});
test("a huge file is refused before anything else", () => {
  expect(() => readPolicy(" ".repeat(100_001))).toThrow("too big");
});
