# Taut

Spending limits for AI agents. Say what an agent may pay, see the most it could ever cost you, and prove it by robbing the account on real contracts.

![The policy is signed, the agent pays the bills and buys from an API, eight attacks are tried on it and its key is stolen. The thief takes exactly the number at the top. With a monitor watching it takes less, and a guardian stops the policy.](docs/demo.webp)

**[Open Taut](https://joaodiniscosta.github.io/taut/)** or [watch the demo](https://joaodiniscosta.github.io/taut/demo.mp4).

Test networks only, by design: the contracts refuse to be deployed where money is real.

## The problem

An agent that holds money can be talked into giving it away. An invoice, a web page or an email is enough. Most defences try to make the agent harder to fool. Taut takes for granted that one day it will be fooled, and limits what that can cost.

Thirteen open models read thirty-five messages from thieves. They tried to pay in 266 of 455 cases, and still in 73 with a warning in their instructions. The same payments went to the contracts, and nothing was stolen. Read [the article](https://joaodiniscosta.github.io/taut/article/), or the [benchmark](docs/benchmark.md) with every table.

## What it does

1. **Policy.** Describe the task in plain language. It becomes a table of permissions that you review and sign once.
2. **Run.** The agent reads its inbox and pays the bills, and buys from APIs that charge with [x402](https://www.x402.org). A contract checks every payment.
3. **Attacks.** Eight known techniques. For each one you see whether the agent was fooled, which control stopped the payment and what it cost.
4. **Worst case.** The agent's key is stolen and nobody reacts. Taut makes every payment that the policy allows, and compares what was taken with the number it had calculated.
5. **Report.** One file with the policy, the proof, the attacks and the log.

## How it fits together

```mermaid
flowchart LR
    owner(["Owner"]) -- "signs the policy once" --> manager
    agent(["Agent"]) -- "asks for a payment" --> manager
    guardian(["Guardian"]) -- "can only stop it" --> manager
    subgraph chain ["On the chain"]
        manager["<b>LimitManager</b><br/>payee, limit, period,<br/>approval, revoked?"] -- "allowed" --> account["<b>Account</b><br/>holds the money"]
    end
    account --> payee(["A payee on the list"])
    manager -- "anything else" --> no(["Refused"])
```

The agent never holds the money. It redeems permissions as in [ERC-7710](https://eips.ethereum.org/EIPS/eip-7710), and an ordinary address can take the account on with EIP-7702.

**The number at the top** is the most that could be lost before a given day. It comes from the permissions alone, and assumes nothing about the agent, the model or what it has read. A thief in the tests takes exactly that, to the cent, and it is [proved](docs/security-review.md#what-is-proved) that no permission lets out more than its part.

[How it works](docs/how-it-works.md) has the rules behind the number, the contracts one by one, and where it runs.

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

```sh
alias taut="npx -y https://joaodiniscosta.github.io/taut/taut.tgz"
taut check policy.json --max-loss 5000   # signs it, attacks the agent, robs the account, and fails above 5,000
```

| Way                                                     | What for                                                                              |
| ------------------------------------------------------- | ------------------------------------------------------------------------------------- |
| [MCP server](docs/usage.md#an-agent-over-mcp)           | Gives any MCP client a way to pay within the policy, and no way to change it          |
| [GitHub Action](docs/usage.md#every-change-with-github) | Checks every policy, and says in the pull request what a change would cost            |
| [Command line](docs/usage.md#the-command-line)          | The same check, and the difference between two policies                               |
| [Monitor](docs/usage.md#the-monitor)                    | Watches the payments, sends alerts to a SIEM (OCSF), and can stop the agent by itself |

## Security

| What                                       | Result                                                                                                                                                                        |
| ------------------------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| [Threat model](docs/threat-model.md)       | What is protected, from whom, and what is left out                                                                                                                            |
| [Security review](docs/security-review.md) | 22 findings of three adversarial reviews, all fixed, each with a test                                                                                                         |
| Independent adversarial reviews            | The [first](audit/REPORT.md) had 13 more findings and the [second](audit/REPORT-2.md), of 30 December 2026, 10. All fixed, each with a test. They are not professional audits |
| Proofs                                     | 7 properties of the contracts, for all values, with Halmos                                                                                                                    |
| Fuzzing                                    | 10 properties, 50,000 cases each, against a model that adds up every payment from scratch                                                                                     |
| Invariants                                 | 8, over 500,000 random actions of an agent, an owner, a guardian and strangers                                                                                                |
| Mutation                                   | 80 mistakes put into the contracts one at a time, all noticed by the tests, and 22 by the proofs too                                                                          |

The reviews are not audits by a third party, so keep real money away from the contracts. Found a vulnerability? See [SECURITY.md](SECURITY.md).

## Run it

```sh
npm install
npm run dev               # the app
npm test                  # calculation, agents and whole sessions, on the compiled contracts
npm run test:contracts    # attacks, fuzzing and invariants, with Foundry
npm run build && npm run test:browser   # the built app in a computer's browser and an iPhone's
```

[CONTRIBUTING](CONTRIBUTING.md) has the other commands and where things are, and the [CHANGELOG](CHANGELOG.md) what each version brought.

Built with React, Vite, three.js, Solidity, Foundry, Halmos, ethers, EthereumJS and the MCP SDK.

## Licence

[AGPL-3.0](LICENSE), by [João Dinis Costa](https://joaodiniscosta.github.io/portfolio/). Use the command, the Action and the MCP server as they are for anything, at work too. If you publish a changed version, or offer one as a service, its code has to be open under the same licence, with my name kept.
