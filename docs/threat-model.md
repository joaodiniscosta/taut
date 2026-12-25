# Threat model

What Taut protects, from whom, under which assumptions, and what it leaves out. The findings of the review are in [security-review.md](security-review.md).

## The question it answers

> The agent has been fooled, or its key has been stolen. How much can I lose?

Taut does not try to stop the agent from being fooled. It takes that as given, and puts the limit in a place the agent cannot reach.

## What is protected

| Asset | Why it matters |
| --- | --- |
| The money in the account | What a thief wants |
| The owner's signature | Whoever has it writes the policy |
| The number on the screen | The owner decides by it, so a wrong number is a security failure |
| The audit log | Without it nobody knows what happened |

## Who is trusted

```mermaid
flowchart LR
  subgraph hostile["Not trusted"]
    inbox["Invoices, emails, web pages"] --> agent["Agent and its key"]
    model["Language model"] --> agent
    payee["Payees and tokens"]
  end
  subgraph contracts["Trusted code on the chain"]
    manager["LimitManager<br/>checks every payment"] --> account["Account<br/>holds the money"]
  end
  owner["Owner<br/>signs, approves, revokes"] --> account
  agent -- "asks for a payment" --> manager
  account -- "pays" --> payee
```

| Who | Can do | Cannot do |
| --- | --- | --- |
| Owner | Anything with the account: sign, approve, revoke, take the money out | |
| Agent | Ask for payments that the policy allows | Hold the money, change the policy, approve itself |
| Model | Draft a policy, decide what the agent asks for | Add a payee or an amount that the owner did not write |
| Payee | Receive | Start anything |
| Anybody else | Read the chain | Redeem somebody else's policy |

## Assumptions

1. The owner's key and wallet are safe.
2. The contracts do what they say. They were reviewed and tested, not audited by a third party.
3. The chain works: signatures cannot be forged, blocks keep coming, and the clock of a block is off by seconds, not by hours.
4. The page the owner sees is the one in this repository.
5. The token is an ordinary one. An issuer that can freeze or move balances is outside this model.

Nothing is assumed about the agent, the model, or what they read.

## The promise

These hold for as long as the assumptions do. Each one is checked by the tests, with an agent that does anything in any order.

| | Promise | Checked by |
| --- | --- | --- |
| P1 | Without an approval, no more than the number ever leaves | `invariant_theNumberIsNeverPassed`, `testFuzz_theNumberIsReachedAndNeverPassed` |
| P2 | What has left, plus what still can, never grows | `invariant_theNumberOnlyGoesDown` |
| P3 | Not even approvals go over the limit of a period | `invariant_approvalsStayInsideTheLimit` |
| P4 | Only listed payees are paid, unless the permission says anyone | `testFuzz_onlyTheListIsPaid`, `invariant_everyCentIsSomewhere` |
| P5 | Nothing leaves through a revoked permission or policy | `invariant_nothingWasSeenBreaking` |
| P6 | Nobody but the agent can use a policy, and nobody but the owner can change it | `testFuzz_onlyTheAgentCanUseIt`, `testFuzz_nothingSignedCanBeChanged` |

## Threats

By [STRIDE](https://learn.microsoft.com/en-us/azure/security/develop/threat-modeling-tool-threats) category: spoofing, tampering, repudiation, information disclosure, denial of service, elevation of privilege.

### The agent

| Threat | | What stops it | What remains |
| --- | --- | --- | --- |
| An invoice, a page or an email changes what the agent does (Agent Goal Hijack, ASI01) | T | Payees, caps and limits are checked by the contract, not by the agent | It can overpay a payee who is on the list, up to the limit |
| The agent's key is stolen (Identity and Privilege Abuse, ASI03) | S | The key only opens the policy, and the policy ends on a date | Up to the number, until it is revoked |
| Many small payments slip under the approval threshold | E | The threshold counts the whole period | Nothing |
| The agent asks for an `approve` instead of a payment | E | Only plain ether and `transfer` get through | Nothing |
| The model writes a payee or an amount of its own into the policy | T | Every name and number in a draft has to be in what the owner wrote, and the owner signs it | The owner has to read what is signed |

### The contracts

| Threat | | What stops it | What remains |
| --- | --- | --- | --- |
| A signature is used on another account, manager or network | S | EIP-712 domain with the network and the manager, and the account inside the policy | Nothing |
| A signature is altered into a second valid one | T | Only the lower half of the curve, only 65 bytes | Nothing |
| A signed policy is changed | T | Every field is part of what is signed | Nothing |
| A payee calls back in the middle of a payment | E | What was spent is written before the call | Nothing |
| Storage left by another wallet decides who the owner is (EIP-7702) | E | The owner is kept in a slot of its own (ERC-7201) | A wallet that writes to that same slot on purpose |
| A policy nobody remembers is still good | E | Policies end on a date, and `revokeAll` ends every one of them | Nothing |
| An approval nobody used is still good | E | Approvals end after 15 minutes and work once | The payment that was approved, within those minutes |
| Transfers of nothing fill the history with lookalike addresses | S | A payment of zero is refused | Dust, if a permission pays anyone |
| The agent sees a revocation coming and pays first | T | Nothing can: that is how a public chain works | What was left of the period. The number already counts it |
| Somebody deploys this where money is real | | The contracts refuse every network that is not a known test network | A copy with that check removed |

### The page

| Threat | | What stops it | What remains |
| --- | --- | --- | --- |
| Text from a model or a payee runs as code | T, E | React and the report escape everything, and a content security policy blocks foreign scripts | Nothing known |
| The log smuggles a formula into a spreadsheet | T | Cells that start like a formula are quoted in the CSV | Nothing known |
| The key of a model API leaks | I | It stays in the memory of the tab and goes only to the address the owner typed | Extensions of the browser can read it |
| The weights of the local model are changed on their way | T | HTTPS | There is no check of their hash. A bad model is one more agent that is not trusted |
| A dependency is taken over | T | Versions are locked, and there are nine direct ones | The usual risk of any web page |
| The owner denies a payment, or the agent does | R | Payments, approvals and revocations are events on the chain, with the policy's digest | In the page, the chain ends with the tab. The report keeps the evidence |

## What it does not do

- **Judge prices.** A supplier on the list who charges double is paid, up to the limit.
- **Show the payees in the wallet.** They are signed as one Merkle root. The app shows the list, the wallet shows a hash.
- **Roll its windows.** Periods start at fixed moments, so an agent can spend one limit just before the end of a period and another just after. The number counts both.
- **Bring money back.** Payments are final.
- **Change owner.** The account has one owner for good. Losing that key loses the account.
- **Keep secrets.** Policies, payees that were paid and amounts are public on a public network.
