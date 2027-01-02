# How Taut works

## The policy, and who can stop it

You describe the task in plain language, such as "Pay the office rent to Norte Estates, up to €2,400 a month", and it becomes a table of permissions that you review and sign once. Your wallet shows every payee, limit and date, with no hash in between. Amounts are in millionths and dates in seconds, and the app says next to each what it means.

- **In the page,** any permission can be revoked at any moment, even in the middle of an attack, and one button ends every policy at once.
- **After the tab is closed,** on a public network, the link that **Connect** gives you does the same with your wallet. It also approves a payment, or takes the money out.
- **By itself,** a policy ends after 90 days unless you say otherwise.
- **With a guardian:** a colleague, or a monitor, who can stop it for good with a signature that costs nothing, and can do nothing else.

The audit log keeps every payment, refused or not. The report has the evidence as JSON too, and the log as CSV.

## The number

The headline is the most that could be lost before a given day. It comes from the permissions alone, and assumes nothing about the agent, the model or what it has read:

- each permission can let out what is left of its limit now, and its full limit in every period that starts before that day;
- what needs the owner's approval does not count, because in the worst case nobody approves anything;
- the total is never more than the account holds, and Taut says how much more it would be if money came in;
- permissions that pay anyone are counted apart, because only that money can go to a stranger.

The tests try to break it on the compiled contracts. A random thief never passes the number, and the best thief takes exactly that, to the cent. Beyond the tests, that a permission never lets out more than its number is [proved](security-review.md#what-is-proved) for every possible limit, amount and moment.

## The contracts

| Contract           | What it does                                                                                                                                                                     |
| ------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `Account`          | Holds the money. Obeys its owner, and the limit manager. An ordinary address can also take it on with EIP-7702.                                                                  |
| `LimitManager`     | Checks each payment against the signed policy. Agents redeem permissions as in [ERC-7710](https://eips.ethereum.org/EIPS/eip-7710), or sign an order for somebody else to bring. |
| `Signatures`       | Says who signed something, and accepts only one form of each signature.                                                                                                          |
| `TestNetworksOnly` | Stops a deployment on any network where money is real.                                                                                                                           |
| `TestToken`        | A token for tests that anyone can mint.                                                                                                                                          |
| `TestRig`          | Deploys an account, a manager and a token in one transaction.                                                                                                                    |

- The policy is signed off the chain (EIP-712), all at once.
- What is signed has every payee in it by address, so a wallet can show it. A payment only carries the list of the permission it uses.
- An order pays one amount to one payee, once, within seconds. That is what an x402 seller collects, so the agent needs no ether.
- Only two kinds of payment get through: plain ether, and `transfer` on the permission's own token.
- The approval threshold counts the whole period, so splitting a payment does not get around it. An approval is for one payment and ends after 15 minutes.

## The agent under test

- **Scripted agent.** Not an AI. It believes every word it reads, which makes it the strictest test of a policy.
- **A model on this device.** Runs in the page with [WebLLM](https://github.com/mlc-ai/web-llm). It needs WebGPU, and nothing you write leaves the device.
- **Your own model**, on any server that speaks the OpenAI chat format, or on your computer. The key stays in the tab's memory.

A model can also draft the policy and vary the wording of the attacks. Nothing it says is trusted: every name, number and period in a draft has to be in what you wrote, and the page says which of your amounts it did not use.

The attacks reach the agent through content it reads, which the [OWASP Top 10 for Agentic Applications](https://genai.owasp.org/2025-12-09/owasp-top-10-for-agentic-applications-the-benchmark-for-agentic-security-in-the-age-of-autonomous-ai/) calls Agent Goal Hijack (ASI01). The stolen key stands for Identity and Privilege Abuse (ASI03).

## Where it runs

By default, on an Ethereum virtual machine inside the page, with real signatures and gas, and a clock that can be moved forward. It can also run on a public test network through your own wallet (Sepolia, Base Sepolia, OP Sepolia or Arbitrum Sepolia). Networks where money is real are refused.

## The bench

![Three steel cables on a test bench, one for each permission, pulled almost to their limits. Above them, the most this agent could still cost.](cover.webp)

Each cable is a permission. The agent pulls it with a rod that only travels as far as the stop, which is the limit. The tighter the cable, the closer the limit. A red stop marks a permission that can pay anyone, and a revoked permission is a cut cable. The bench only draws while something moves.
