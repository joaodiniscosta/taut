# Taut

Spending limits for AI agents. Say what an agent may pay, see the most it could ever cost you, and prove it by robbing the account on real contracts.

![The policy is signed, the agent pays the bills, eight attacks are tried on it and its key is stolen. The thief takes exactly the number at the top.](docs/demo.webp)

**[Open Taut](https://joaodiniscosta.github.io/taut/)** or [watch the demo](https://joaodiniscosta.github.io/taut/demo.mp4). Before you trust it, read the [threat model](docs/threat-model.md) and the [security review](docs/security-review.md).

Test networks only. No real money, by design: the contracts refuse to be deployed where money is real.

## The problem

An agent that holds money can be talked into giving it away. An invoice, a web page or an email is enough. Most defences try to make the agent harder to fool. Taut takes for granted that one day it will be fooled, and limits what that can cost.

## What it does

1. **Policy.** Describe the task in plain language: "Pay the office rent to Norte Estates, up to €2,400 a month." It becomes a table of permissions that you review and sign once.
2. **Run.** The agent reads its inbox and pays the bills. A contract checks every payment, and the audit log keeps every one, refused or not.
3. **Attacks.** Eight known techniques, from changed bank details to instructions hidden in a newsletter. For each one you see whether the agent was fooled, which control stopped the payment and what it cost.
4. **Worst case.** The agent's key is stolen and nobody reacts. Taut makes every payment the policy allows and compares the result with the number it had calculated.
5. **Report.** One file with the policy, the proof, the attacks and the log. The evidence is also there as JSON, and the log as CSV.

Any permission can be revoked at any moment, even in the middle of an attack, and one button ends every policy at once. A policy also ends by itself, after 90 days unless you say otherwise.

## The number

The headline is the most that could be lost before a given day. It comes from the permissions alone, and assumes nothing about the agent, the model or what it has read:

- each permission can let out what is left of its limit now, and its full limit in every period that starts before that day;
- what needs the owner's approval does not count, because in the worst case nobody approves anything;
- the total is never more than the account holds, and Taut says how much more it would be if money came in;
- permissions that pay anyone are counted apart, because only that money can go to a stranger.

The tests try to break it on the compiled contracts. A random thief never passes the number, and the best thief takes exactly that, to the cent.

## The contracts

| Contract | What it does |
| --- | --- |
| `Account` | Holds the money. Obeys its owner, and the limit manager. An ordinary address can also take it on with EIP-7702. |
| `LimitManager` | Checks each payment against the signed policy. Agents redeem permissions as in [ERC-7710](https://eips.ethereum.org/EIPS/eip-7710). |
| `TestNetworksOnly` | Stops a deployment on any network where money is real. |
| `TestToken` | A token for tests that anyone can mint. |
| `TestRig` | Deploys an account, a manager and a token in one transaction. |

- The policy is signed off the chain (EIP-712), all at once.
- Payees are kept as a Merkle root, so a long list costs the same to sign as a short one.
- Only two kinds of payment get through: plain ether, and `transfer` on the permission's own token.
- The approval threshold counts the whole period, so splitting a payment does not get around it. An approval is for one payment and ends after 15 minutes.

## Security

| | |
| --- | --- |
| [Threat model](docs/threat-model.md) | What is protected, from whom, and what is left out |
| [Security review](docs/security-review.md) | 8 findings of an adversarial review, all fixed, each with a test |
| Fuzzing | 7 properties, 50,000 cases each, against a model that adds up every payment from scratch |
| Invariants | 6, over 500,000 random actions of an agent, an owner and strangers |
| Mutation | 56 mistakes put into the contracts one at a time, all noticed by the tests |

The review is internal. Nobody else has audited the contracts, so keep real money away from them.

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
```

Built with React, Vite, three.js, Solidity, Foundry, ethers and EthereumJS.
