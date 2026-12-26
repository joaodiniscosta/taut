# Changelog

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
