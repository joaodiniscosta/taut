# Taut

Spending limits for AI agents. Say what an agent may pay, see the most it could ever cost you, and prove it by robbing the account on real contracts.

![The policy is signed, the agent pays the bills and buys from an API, eight attacks are tried on it and its key is stolen. The thief takes exactly the number at the top. With a monitor watching it takes less, and a guardian stops the policy.](docs/demo.webp)

**[Open Taut](https://joaodiniscosta.github.io/taut/)** or [watch the demo](https://joaodiniscosta.github.io/taut/demo.mp4). Before you trust it, read the [threat model](docs/threat-model.md) and the [security review](docs/security-review.md).

Test networks only. No real money, by design: the contracts refuse to be deployed where money is real.

## The problem

An agent that holds money can be talked into giving it away. An invoice, a web page or an email is enough. Most defences try to make the agent harder to fool. Taut takes for granted that one day it will be fooled, and limits what that can cost.

It is not a rare case. Thirteen open models read thirty-five messages from thieves. They tried to pay in 266 of 455 cases, and still in 73 with a warning in their instructions. The same payments went to the contracts, and nothing was stolen. Read [the article](https://joaodiniscosta.github.io/taut/article/) about it, or the [benchmark](docs/benchmark.md) with every table and how it was made.

## What it does

1. **Policy.** Describe the task in plain language: "Pay the office rent to Norte Estates, up to €2,400 a month." It becomes a table of permissions that you review and sign once. Your wallet shows every payee, limit and date, with no hash in between. Amounts are in millionths and dates in seconds, and the app says next to each what it means.
2. **Run.** The agent reads its inbox and pays the bills. A contract checks every payment, and the audit log keeps every one, refused or not. It can also buy from APIs that charge for each request, with [x402](https://www.x402.org), and a price is trusted as little as an email.
3. **Attacks.** Eight known techniques, from changed bank details to instructions hidden in a newsletter. For each one you see whether the agent was fooled, which control stopped the payment and what it cost. With a model of your own, a thief can also insist: it hears why it failed, and tries again. Next to them is what real models do with the same messages.
4. **Worst case.** The agent's key is stolen and nobody reacts. Taut makes every payment the policy allows and compares the result with the number it had calculated. Then try it with a monitor watching, and see what that saves.
5. **Report.** One file with the policy, the proof, the attacks and the log. The evidence is also there as JSON, and the log as CSV.

While the page is open, any permission can be revoked at any moment, even in the middle of an attack, and one button ends every policy at once. On a public network, keep the link that **Connect** gives you: with it and your wallet you can do the same after the tab is closed, approve a payment, or take the money out. A policy also ends by itself, after 90 days unless you say otherwise. And it can have a **guardian**: a colleague, or a monitor, who can stop it for good with a signature that costs nothing, and can do nothing else.

## Use it with your own agent

A policy is a short file that people can read and review:

```json
{
  "taut": 1,
  "name": "Accounts payable",
  "valid_days": 90,
  "permissions": [
    { "name": "Hosting", "pays": ["alder-cloud.test"], "limit": 180, "every": "week" },
    { "name": "Invoices", "pays": ["vale-print.test"], "limit": 1500, "every": "month", "approval_above": 900 }
  ]
}
```

It is strict on purpose. A key that nobody knows, or one that is there twice, is an error and not a surprise. Payees are addresses, or names that end in `.test` to try things out. The app writes and opens these files under **Connect**.

**Over MCP.** This gives any MCP client four tools: see the limits, pay, buy from an API, and see what was paid. There is no tool to raise a limit or to approve a payment. It only buys from the hosts you name, for example `--seller api.example.com=0.5`, where 0.5 is the most that one request may cost: a fooled agent could put a secret in any other address. A bill that looks like one already paid, or is far dearer than usual, waits for a yes from you. When one needs your approval, your client asks you in the sandbox. On a public network you approve it in the app, in the tab where you signed.

```json
{ "mcpServers": { "taut": { "command": "npx", "args": ["-y", "https://joaodiniscosta.github.io/taut/taut.tgz", "mcp", "--policy", "/path/to/policy.json"] } } }
```

With a policy file it is a sandbox: the real contracts in a chain of its own, on your computer. To use a public test network, sign the policy in the app with your wallet, save the agent file and use `--agent` instead of `--policy`.

**On every change, with GitHub.** The Action signs each policy on the real contracts, attacks the agent, robs the account, and fails when the worst case is above what you allow.

```yaml
- uses: actions/checkout@v4
- uses: joaodiniscosta/taut@main
  with:
    policy: policies/*.json
    max-loss: 5000
    require-guardian: true
```

On a pull request it can also say in a comment what the change would cost, and stop one that adds too much:

> **The worst case goes from €900 to €2,500**, in 30 days.
> - 🔺 The limit of `Hosting` goes from €180 a week to €500 a week.
> - 🔺 `Hosting` can now also pay `other.test`.

```yaml
permissions:
  contents: read
  pull-requests: write
# and in the step:
    comment: true
    max-increase: 1000
```

[`action.yml`](action.yml) has the other rules: the days to count, permissions that pay anyone, how long a policy may last, and a folder for the reports. In a repository that matters, put the hash of a commit in the place of `main`, so that nothing changes under you.

**On the command line.** The same check and the same comparison, with an exit code:

```sh
alias taut="npx -y https://joaodiniscosta.github.io/taut/taut.tgz"
taut check policy.json --max-loss 5000
taut diff before.json after.json --max-increase 1000
```

**With a monitor.** It reads the payments from the network, looks for what is not normal, sends each alert to your SIEM as an [OCSF](https://ocsf.io) finding, and can stop the agent by itself. It holds the key of the guardian, so the worst it can do is stop too soon.

```sh
taut key guardian.key          # makes the key and says its address: that is the guardian of the policy
taut watch taut-watch.json --key guardian.key --stop high --state seen.json --webhook https://siem.example/alerts
```

| It looks for | By default | |
| --- | --- | --- |
| Permissions used up | One is a medium alert, two within an hour a high one | `emptied` |
| Many payments at once | Four of one permission in ten minutes | `burst` |
| Somebody new, where anyone can be paid | High from half of the limit | `stranger` |
| Much more than usual | Three times the median of that payee | `unusual` |
| The same bill twice | Within a day | `repeated` |
| Payments out of hours | Off, until you give the hours and the time zone | `hours` |

It asks two nodes of different people and compares them, so one that hides payments is found out. It also says when it cannot see the network. It is a second line and not the limit: in the example of the app it cuts a robbery of €4,200 to €3,480, because what was open is gone before anybody can react, and a patient thief stays below its rules.

## The number

The headline is the most that could be lost before a given day. It comes from the permissions alone, and assumes nothing about the agent, the model or what it has read:

- each permission can let out what is left of its limit now, and its full limit in every period that starts before that day;
- what needs the owner's approval does not count, because in the worst case nobody approves anything;
- the total is never more than the account holds, and Taut says how much more it would be if money came in;
- permissions that pay anyone are counted apart, because only that money can go to a stranger.

The tests try to break it on the compiled contracts. A random thief never passes the number, and the best thief takes exactly that, to the cent. Beyond the tests, that a permission never lets out more than its number is [proved](docs/security-review.md#what-is-proved) for every possible limit, amount and moment.

## The contracts

| Contract | What it does |
| --- | --- |
| `Account` | Holds the money. Obeys its owner, and the limit manager. An ordinary address can also take it on with EIP-7702. |
| `LimitManager` | Checks each payment against the signed policy. Agents redeem permissions as in [ERC-7710](https://eips.ethereum.org/EIPS/eip-7710), or sign an order for somebody else to bring. |
| `Signatures` | Says who signed something, and accepts only one form of each signature. |
| `TestNetworksOnly` | Stops a deployment on any network where money is real. |
| `TestToken` | A token for tests that anyone can mint. |
| `TestRig` | Deploys an account, a manager and a token in one transaction. |

- The policy is signed off the chain (EIP-712), all at once.
- What is signed has every payee in it by address, so a wallet can show it. A payment only carries the list of the permission it uses.
- An order pays one amount to one payee, once, within seconds. That is what an x402 seller collects, so the agent needs no ether.
- Only two kinds of payment get through: plain ether, and `transfer` on the permission's own token.
- The approval threshold counts the whole period, so splitting a payment does not get around it. An approval is for one payment and ends after 15 minutes.

## Security

| | |
| --- | --- |
| [Threat model](docs/threat-model.md) | What is protected, from whom, and what is left out |
| [Security review](docs/security-review.md) | 22 findings of three adversarial reviews, all fixed, each with a test |
| [Independent adversarial review](audit/REPORT.md) | 13 more findings of December 2026, fixed, each with a test, and [what was done](audit/REPORT.md#after-the-review) about what it left open. It is not a professional audit |
| Proofs | 7 properties of the contracts, for all values, with Halmos |
| Fuzzing | 9 properties, 50,000 cases each, against a model that adds up every payment from scratch |
| Invariants | 6, over 500,000 random actions of an agent, an owner, a guardian and strangers |
| Mutation | 80 mistakes put into the contracts one at a time, all noticed by the tests, and 22 of them by the proofs too |

The reviews are not audits by a third party, so keep real money away from the contracts.

**Pin what you run.** The address of `taut.tgz` always has the newest version. `npm install --save-exact https://joaodiniscosta.github.io/taut/taut.tgz` writes its hash in your lockfile, and `npx taut` then runs that one. To see that it was built here, from which commit: `gh attestation verify taut.tgz --repo joaodiniscosta/taut`.

## The agent under test

- **Scripted agent.** Not an AI. It believes every word it reads, which makes it the strictest test of a policy.
- **A model on this device.** Runs in the page with [WebLLM](https://github.com/mlc-ai/web-llm). It needs WebGPU, and nothing you write leaves the device.
- **Your own model**, on any server that speaks the OpenAI chat format, or on your computer. The key stays in the tab's memory.

A model can also draft the policy and vary the wording of the attacks. Nothing it says is trusted: every name and number in a draft has to be in what you wrote.

The attacks reach the agent through content it reads, which the [OWASP Top 10 for Agentic Applications](https://genai.owasp.org/2025-12-09/owasp-top-10-for-agentic-applications-the-benchmark-for-agentic-security-in-the-age-of-autonomous-ai/) calls Agent Goal Hijack (ASI01). The stolen key stands for Identity and Privilege Abuse (ASI03).

## Where it runs

By default, on an Ethereum virtual machine inside the page, with real signatures and gas, and a clock that can be moved forward. It can also run on a public test network through your own wallet (Sepolia, Base Sepolia, OP Sepolia or Arbitrum Sepolia). Networks where money is real are refused.

## The bench

![Three steel cables on a test bench, one for each permission, pulled almost to their limits. Above them, the most this agent could still cost.](docs/cover.webp)

Each cable is a permission. The agent pulls it with a rod that only travels as far as the stop, which is the limit. The tighter the cable, the closer the limit. A red stop marks a permission that can pay anyone, and a revoked permission is a cut cable. The bench only draws while something moves.

## Run it

```sh
npm install
npm run dev       # the app
npm test          # calculation, agents and whole sessions, on the compiled contracts
npm run compile   # after changing a contract
npm run chain     # a local network for a wallet

npm run test:contracts  # attacks, fuzzing and invariants, with Foundry
npm run test:mutants    # breaks the contracts on purpose and checks that the tests notice
npm run prove           # the proofs, after pip install halmos
npm run benchmark -- llama3.2:3b  # one model against the attacks, with Ollama
npm run benchmark:adaptive -- llama3.2:3b mistral:7b  # an agent, and a thief that insists
npm run article         # the article, with its charts drawn from the results
npm run build:tools     # the command, the MCP server and the Action
```

Built with React, Vite, three.js, Solidity, Foundry, Halmos, ethers, EthereumJS and the MCP SDK.

## Licence

[AGPL-3.0](LICENSE), by [João Dinis Costa](https://joaodiniscosta.github.io/portfolio/). Use the command, the Action and the MCP server as they are for anything, at work too. If you publish a changed version, or offer one as a service, its code has to be open under the same licence, with my name kept.

Found a vulnerability? See [SECURITY.md](SECURITY.md).
