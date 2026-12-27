// The little that the Action needs from GitHub: the policy before the change,
// and one comment that is kept up to date.
import { readFileSync } from "node:fs";

export const MARK = "<!-- taut: what this change could cost -->";
const VERSION = "2022-11-28";

export function pullRequest(env = process.env) {
  // Not on "pull_request_target": there the files on disk are the old ones, and every change would look like none.
  if (env.GITHUB_EVENT_NAME !== "pull_request" || !env.GITHUB_EVENT_PATH) return null;
  const { pull_request: p } = JSON.parse(readFileSync(env.GITHUB_EVENT_PATH, "utf8"));
  return p ? { number: p.number, base: p.base.sha, head: p.head.sha } : null;
}

export class GitHub {
  constructor({ token, repo, api = "https://api.github.com" }) {
    Object.assign(this, { token, repo, api });
  }
  async ask(method, path, { body, accept = "application/vnd.github+json" } = {}) {
    const r = await fetch(`${this.api}/repos/${this.repo}${path}`, {
      method,
      redirect: "error",
      signal: AbortSignal.timeout(30_000),
      headers: {
        accept,
        authorization: `Bearer ${this.token}`,
        "x-github-api-version": VERSION,
        "user-agent": "taut",
        ...(body ? { "content-type": "application/json" } : {}),
      },
      body: body && JSON.stringify(body),
    });
    if (!r.ok)
      throw Object.assign(new Error(`GitHub answered ${r.status} to ${method} ${path.split("?")[0]}`), {
        status: r.status,
      });
    return r;
  }
  async #all(path, most = 30) {
    const out = [];
    for (let page = 1; page <= most; page++) {
      const l = await (await this.ask("GET", `${path}?per_page=100&page=${page}`)).json();
      out.push(...l);
      if (l.length < 100) break;
    }
    return out;
  }

  /** The files that a pull request touches: { path, from, status }. */
  async changed(number) {
    const files = await this.#all(`/pulls/${number}/files`);
    if (files.length >= 3000)
      throw new Error(
        "This pull request touches more files than GitHub lists, so a policy could be missing from the comparison",
      ); // GitHub says so nowhere else
    return files.map((f) => ({ path: f.filename, from: f.previous_filename ?? f.filename, status: f.status }));
  }
  /** A file as it was in a commit, or null if it was not there. */
  async fileAt(path, ref) {
    try {
      return await (
        await this.ask(
          "GET",
          `/contents/${path.split("/").map(encodeURIComponent).join("/")}?ref=${encodeURIComponent(ref)}`,
          { accept: "application/vnd.github.raw+json" },
        )
      ).text();
    } catch (error) {
      if (error.status === 404) return null;
      throw error;
    }
  }
  /** Writes the comment, or changes the one from last time. Only one of a bot: anybody can write the mark in a comment of their own. */
  async comment(number, text, { onlyIfThere = false } = {}) {
    const mine = (await this.#all(`/issues/${number}/comments`)).find(
      (c) => c.user?.type === "Bot" && c.body?.startsWith(MARK),
    );
    const body = `${MARK}\n${text}`.slice(0, 65_000);
    if (mine) {
      if (mine.body !== body) await this.ask("PATCH", `/issues/comments/${mine.id}`, { body: { body } });
      return "changed";
    }
    if (onlyIfThere) return "nothing";
    await this.ask("POST", `/issues/${number}/comments`, { body: { body } });
    return "written";
  }
}
