# Changelog

## 1.3.0, 2 January 2027

- **The command line is on npm**: `npx @joaodiniscosta/taut`. The address that the documents and the page gave before fails with npm 12, which does not run a package from an address.
- Fixed: where the owner approves a payment for an agent outside the page, “1,250” was read as €1.25. It now means the same as in the rest of the page.
- **An amount means the same wherever it is written, shown or read.** What was read by half:
  - In the text of a draft, €1.2345 was €1,234, €2k was €2, and a number pasted with its thousands apart, like 1 250 €, could be €250. “Floor 120 €80” was €120. What is not understood now waits for you.
  - €5.005, as the page showed it, was €5,005 for the box and for a draft. It is shown as €5.0050.
  - The agent paid €0.01 for a bill of €0.005, and what was stolen was counted in cents.
  - A limit of 0.0000000001 in a policy file was signed as a limit of nothing. It is refused.
- **A higher limit is never called tighter** in a pull request, also when the policy gets shorter at the same time.
- The period that a model gives to a limit has to be in what you wrote, like its names and its amounts.
- A draft says which amounts you wrote and no permission uses, such as a second limit in the same sentence.
- A day says its year. A policy for a year was shown to end on the day it was signed.
- `taut diff --max-increase` counts to the last decimal, as the Action does, and `--days` takes only whole days.
- New tests try thousands of amounts, policies and changes that nobody wrote by hand.
- A signed policy is read by the same code, as strict, from a link, by the monitor and by the MCP server.
- About 350 lines less, and nothing that anybody can see: what was written two or three times is written once.

## 1.2.2, 31 December 2026

What a [second independent review](audit/REPORT-2.md) found, all fixed. Each has a test that fails on 1.2.1.

- **A revocation that the wallet replaced by another transaction is not shown as done.** The same goes for payments and stops.
- **A false link with an account of its own no longer fools the owner.** The page only takes a policy that the same wallet signed, and shows a guardian who signed it.
- **A node that stands still raises the alarm** after five minutes, as one that does not answer does. A payment hidden at the end of a period is missed after it.
- **A bill that comes back with a cent more** waits for a person too.
- A stop or a restore that fails says so.
- Amounts under a cent are read and shown as they are: €0.005 was read as €5, and shown as €0.01.
- When the agent asks for an approval, the key that was already on its way declines it.
- `minimatch` and `ws` without known flaws. Neither is in what is published.
- The command line is ready to have a package of its own on npm, `@joaodiniscosta/taut`: from the first release on, each one publishes it without a token.

## 1.2.1, 27 December 2026

- The built app is tested in two browsers before each publication: signing, a run, the eight attacks, the robbery, and accessibility on every step.
- Fixed: the bench no longer blinks when the wallet details open.
- A shorter README. [Using Taut](docs/usage.md) and [How Taut works](docs/how-it-works.md) have the detail, and [CONTRIBUTING](CONTRIBUTING.md) says where things are.

## 1.2.0, 26 December 2026

Everything that an [independent adversarial review](audit/REPORT.md) found, and what it left open.

### Fixed

- **The 13 findings of the review**, 2 of them high: the page cut a pasted address and paid another one, and nobody could stop a policy after closing the tab. Each has a test that fails on 1.1.0.
- **The link from Connect does all that the tab did.** With the wallet of the owner it also shows what was spent, revokes or restores one permission, approves a payment, ends every policy and takes the money out.
- **A bill that comes twice, or is far dearer than usual, waits for a person.** The contract cannot tell, because the payee is on the list. The MCP server can, and asks.
- **One node cannot lie to the monitor.** It compares two nodes of different people: what was spent, whether the policy is over, and whether an order to stop arrived.
- **A node cannot say where new contracts are.** The page works the addresses out.
- **The sample x402 seller** only calls the contract it knows, with little gas, and takes only orders that nobody else can bring first.
- **In a frame of another site the page shows no buttons.**

### Changed

- `taut_fetch` only talks to the sellers that you name with `--seller <host>`, and `--seller <host>=0.5` caps the price of one request. **An agent that bought from real APIs needs this option now.**
- With `--agent`, the MCP server keeps a file next to the agent file with what was paid.
- **The licence is AGPL-3.0.** Using Taut as it is stays free for everybody. A changed version that is published has to be open too. The contracts said MIT until now.
- `taut check` and the app say when a permission can pay its whole limit at once.
- `taut.tgz` has a signed statement of the commit it was built from: `gh attestation verify taut.tgz --repo joaodiniscosta/taut`.

## 1.1.0, 26 December 2026

Taut puts a limit on what an AI agent can spend. You sign a policy, see the most it could ever cost you, and prove it by robbing the account on real contracts.

**[Open the app](https://joaodiniscosta.github.io/taut/)** or read the article, **[The invoice that fooled thirteen AI models](https://joaodiniscosta.github.io/taut/article/)**.

### New

- **Benchmark.** Thirteen open models against 35 messages from thieves. They tried to pay after 58% of them, and after 16% with a warning in the prompt. Nothing was stolen.
- **A thief that insists.** Another model writes the messages, hears why they failed and tries again. It got through with 40 of 91 tricks, 14 of them where every fixed message had failed.
- **Monitor.** `taut watch` reads the payments from the network, sends alerts to a SIEM (OCSF), and can stop the agent as its guardian.
- **GitHub Action.** Checks every policy, and says in the pull request what a change would cost: "from €4,200 to €5,800".
- **MCP server and command line.** Give your own agent a way to pay within a policy.
- **Purchases with x402**, with the same limits.
- **A guardian** who can stop a policy with a signature, and do nothing else.
- **A signature people can read.** The wallet shows every payee, limit and date.

### Security

- 7 properties of the contracts proved for all values, with Halmos.
- 22 findings of three internal adversarial reviews, all fixed, each with a test.
- 273 tests of the app and tools, 48 of the contracts, and 78 deliberate mistakes that all got noticed.

Test networks only. Nobody outside the project has audited the contracts, and they refuse to be deployed where money is real.
