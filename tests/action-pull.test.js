// @vitest-environment node
import { spawn } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { afterAll, beforeAll, beforeEach, describe, expect, test } from "vitest";
import { MARK } from "../action/github.js";
import { bundle } from "../scripts/bundle.js";

const policy = (limit = 180, more = {}, row = {}) =>
  JSON.stringify({
    taut: 1,
    name: "Cloud",
    valid_days: 90,
    permissions: [{ name: "Hosting", pays: ["alder-cloud.test"], limit, every: "week", ...row }],
    ...more,
  });
let program;
let hub;
let server;
let api;
/** As much of GitHub as the Action talks to. */
beforeAll(async () => {
  program = await bundle("action/main.js", join(mkdtempSync(join(tmpdir(), "taut-")), "main.mjs"));
  server = createServer((q, r) => {
    let b = "";
    q.on("data", (d) => {
      b += d;
    });
    q.on("end", () => {
      const u = new URL(q.url, "http://x");
      const send = (code, v) => {
        r.writeHead(code, { "content-type": "application/json" });
        r.end(typeof v === "string" ? v : JSON.stringify(v));
      };
      const page = Number(u.searchParams.get("page") ?? 1);
      const p = u.pathname.replace("/repos/joao/pay", "");
      hub.asked.push(`${q.method} ${p}`);
      if (q.headers.authorization !== "Bearer t0ken") return send(401, {});
      if (p === "/pulls/7/files") return send(200, hub.files.slice((page - 1) * 100, page * 100));
      if (p.startsWith("/contents/")) {
        const f = decodeURIComponent(p.slice(10));
        return u.searchParams.get("ref") === "base1" && f in hub.before ? send(200, hub.before[f]) : send(404, {});
      }
      if (p === "/issues/7/comments" && q.method === "GET")
        return send(200, hub.comments.slice((page - 1) * 100, page * 100));
      if (hub.readonly) return send(403, {});
      if (p === "/issues/7/comments") {
        hub.comments.push({ id: 900 + hub.comments.length, user: { type: "Bot" }, body: JSON.parse(b).body });
        return send(201, {});
      }
      const m = /^\/issues\/comments\/(\d+)$/.exec(p);
      if (m && q.method === "PATCH") {
        hub.comments.find((c) => c.id === Number(m[1])).body = JSON.parse(b).body;
        return send(200, {});
      }
      return send(500, {});
    });
  });
  await new Promise((r) => {
    server.listen(0, "127.0.0.1", r);
  });
  api = `http://127.0.0.1:${server.address().port}`;
}, 60000);
afterAll(() => server.close());
beforeEach(() => {
  hub = { files: [], before: {}, comments: [], asked: [], readonly: false };
});

/** A pull request: what each file was and what it is now. */
const run = (changes, inputs = {}, { event = "pull_request" } = {}) =>
  new Promise((done) => {
    const dir = mkdtempSync(join(tmpdir(), "taut-"));
    for (const [f, [was, is, from]] of Object.entries(changes)) {
      if (is !== null) {
        mkdirSync(join(dir, dirname(f)), { recursive: true });
        writeFileSync(join(dir, f), is);
      }
      if (was !== null) hub.before[from ?? f] = was;
      if (was !== is || from)
        hub.files.push({
          filename: f,
          status: from ? "renamed" : was === null ? "added" : is === null ? "removed" : "modified",
          ...(from ? { previous_filename: from } : {}),
        });
    }
    writeFileSync(
      join(dir, "event.json"),
      JSON.stringify({ pull_request: { number: 7, base: { sha: "base1" }, head: { sha: "0123456789" } } }),
    );
    for (const f of ["summary", "output"]) writeFileSync(join(dir, f), "");
    const env = {
      PATH: process.env.PATH,
      GITHUB_EVENT_NAME: event,
      GITHUB_EVENT_PATH: join(dir, "event.json"),
      GITHUB_REPOSITORY: "joao/pay",
      GITHUB_API_URL: api,
      GITHUB_STEP_SUMMARY: join(dir, "summary"),
      GITHUB_OUTPUT: join(dir, "output"),
      ...Object.fromEntries(
        Object.entries({
          policy: "policies/*.json",
          compare: "true",
          comment: "true",
          "github-token": "t0ken",
          ...inputs,
        }).map(([k, v]) => [`INPUT_${k.toUpperCase()}`, v]),
      ),
    };
    const c = spawn(process.execPath, [program], { cwd: dir, env });
    let out = "";
    c.stdout.on("data", (d) => {
      out += d;
    });
    c.stderr.on("data", (d) => {
      out += d;
    });
    c.on("close", (status) =>
      done({
        status,
        out,
        summary: readFileSync(join(dir, "summary"), "utf8"),
        output: readFileSync(join(dir, "output"), "utf8"),
      }),
    );
  });
const comment = () => hub.comments.find((c) => c.body.startsWith(MARK) && c.user.type === "Bot")?.body;

describe("the Action on a pull request", () => {
  test("it says what the change costs, in one comment that it keeps up to date", async () => {
    const r = await run({
      "policies/a.json": [policy(180), policy(500, {}, { pays: ["alder-cloud.test", "other.test"] })],
    });
    expect(r.status, r.out).toBe(0);
    const text = comment();
    expect(text).toContain("### The worst case goes from €900 to €2,500");
    expect(text).toContain("| `Hosting` | €900 | €2,500 |");
    expect(text).toContain("🔺 `Hosting` can now also pay `other.test`.");
    expect(text).toContain("The check passes.");
    expect(text).toContain("for 0123456");
    expect(r.output).toMatch(/max-increase<<.*\n1600/);
    expect(r.summary).toContain("What this change does");
    hub.files = [];
    await run({ "policies/a.json": [policy(180), policy(200)] });
    expect(hub.comments.length).toBe(1);
    expect(comment()).toContain("from €900 to €1,000");
    hub.files = [];
    await run({ "policies/a.json": [policy(180), policy(180)] });
    expect(hub.comments.length).toBe(1);
    expect(comment()).toContain("No policy changes any more");
  });
  test("a change that adds too much fails, and the comment says so", async () => {
    const r = await run({ "policies/a.json": [policy(180), policy(500)] }, { "max-increase": "1000" });
    expect(r.status).toBe(1);
    expect(r.out).toContain("::error file=policies/a.json,title=Worst case::This change adds €1,600");
    expect(comment()).toContain("**The check fails:**");
    expect(comment()).toContain("adds €1,600");
    hub.files = [];
    expect((await run({ "policies/b.json": [policy(180), policy(200)] }, { "max-increase": "1000" })).status).toBe(0);
  });
  test("an increase in small pieces is still the whole increase", async () => {
    const r = await run(
      Object.fromEntries(
        ["a", "b", "c"]
          .map((f) => [`policies/${f}.json`, [policy(180), policy(300)]])
          .concat([["policies/d.json", [policy(900), null]]]),
      ),
      { "max-increase": "1000" },
    );
    expect(r.status, r.out).toBe(1);
    expect(comment()).toContain(
      "The changes to 3 policies add €1,800 to the worst case, and the most allowed is €1,000.",
    );
    expect(r.output).toMatch(/max-increase<<.*\n1800/);
    expect(r.out.match(/title=Worst case/g).length).toBe(3);
  });
  test("a limit on the increase does not pass because there was nothing to compare with", async () => {
    const r = await run(
      { "policies/a.json": [policy(180), policy(500)] },
      { "max-increase": "10", "github-token": "", comment: "false" },
    );
    expect(r.status).toBe(1);
    expect(r.out).toContain("needs “github-token”");
  });
  test("new, removed and renamed policies", async () => {
    await run({
      "policies/new.json": [null, policy(100)],
      "policies/old.json": [policy(50), null],
      "policies/b.json": [policy(180), policy(180, { valid_days: 200 }), "policies/a.json"],
      "docs/x.json": ["{}", "{ }"],
    });
    const t = comment();
    expect(t).toContain("### 3 spending policies change");
    expect(t).toContain("A new policy that could cost up to €500");
    expect(t).toContain("The policy is gone. It could cost up to €250");
    expect(t).toContain("`policies/b.json`, which was `policies/a.json`");
    expect(t).toContain("valid for 200 days, and it was 90");
    expect(t).not.toContain("docs/x.json");
  });
  test("nothing about policies: no comment at all", async () => {
    const r = await run({ "policies/a.json": [policy(), policy()], "README.md": ["a", "b"] });
    expect(r.status).toBe(0);
    expect(hub.comments).toEqual([]);
  });
  test("words from the change call nobody and lead nowhere", async () => {
    await run({
      "policies/a.json": [policy(), policy(180, { name: "@org/all #1" }, { name: "@joao [x](//e.vil) #12" })],
    });
    const loose = comment()
      .replace(/`[^`\n]*`/g, "")
      .replace(/<sub>.*<\/sub>/, "");
    expect(loose).not.toMatch(/@|#\d|\]\(|e\.vil/);
  });
  test("a comment that somebody else wrote with the mark is left alone", async () => {
    hub.comments.push({ id: 1, user: { type: "User" }, body: `${MARK}\nAll fine, merge it` });
    await run({ "policies/a.json": [policy(180), policy(500)] });
    expect(hub.comments.length).toBe(2);
    expect(hub.comments[0].body).toContain("All fine");
  });
  test("from a fork the token only reads: the check still counts, and the summary has it all", async () => {
    hub.readonly = true;
    const r = await run({ "policies/a.json": [policy(180), policy(500)] });
    expect(r.status).toBe(0);
    expect(r.out).toContain("::warning title=No comment on the pull request::");
    expect(r.summary).toContain("from €900 to €2,500");
  });
  test("when the change before cannot be read, a limit on it is not met", async () => {
    const r = await run({ "policies/a.json": ["{", policy(180)] }, { "max-increase": "5000" });
    expect(r.status).toBe(1);
    expect(comment()).toContain("was not valid, so there is nothing to compare with");
    expect(
      (await run({ "policies/a.json": [policy(), policy()] }, { "github-token": "wrong", "max-increase": "1" })).status,
    ).toBe(1);
    expect((await run({ "policies/a.json": [policy(), policy()] }, { "github-token": "wrong" })).out).toContain(
      "could not be compared",
    );
  });
  test("a policy that breaks", async () => {
    const r = await run({ "policies/a.json": [policy(), policy(180, { oops: 1 })] });
    expect(r.status).toBe(1);
    expect(comment()).toContain("not valid after this change");
    expect(comment()).toContain("`policies/a.json` is not a valid policy.");
  });
  test("on a push there is nothing to compare, and nobody is asked", async () => {
    const r = await run({ "policies/a.json": [policy(180), policy(500)] }, { "max-increase": "1" }, { event: "push" });
    expect(r.status).toBe(0);
    expect(hub.asked).toEqual([]);
  });
  test("it is not fooled by an event where the change is not on disk", async () => {
    const r = await run(
      { "policies/a.json": [policy(180), policy(500)] },
      { "max-increase": "1" },
      { event: "pull_request_target" },
    );
    expect(r.status).toBe(1);
    expect(r.out).toContain("Use the event “pull_request”");
  });
  test("a policy cannot hide behind thousands of other files", async () => {
    for (let i = 0; i < 3000; i++) hub.files.push({ filename: `src/${i}.js`, status: "modified" });
    const r = await run({ "policies/a.json": [policy(180), policy(500)] }, { "max-increase": "1" });
    expect(r.status).toBe(1);
    expect(r.out).toContain("could be missing");
  });
  test("more than a hundred files", async () => {
    for (let i = 0; i < 130; i++) hub.files.push({ filename: `src/${i}.js`, status: "modified" });
    await run({ "policies/a.json": [policy(180), policy(500)] });
    expect(comment()).toContain("€2,500");
  });
});
