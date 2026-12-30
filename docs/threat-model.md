# Threat model

What Taut protects, from whom, under which assumptions, and what it leaves out. The findings of the review are in [security-review.md](security-review.md).

## The question it answers

> The agent has been fooled, or its key has been stolen. How much can I lose?

Taut does not try to stop the agent from being fooled. It takes that as given, and puts the limit in a place the agent cannot reach. How often real models are fooled is in the [benchmark](benchmark.md).

## What is protected

| Asset                    | Why it matters                                                                            |
| ------------------------ | ----------------------------------------------------------------------------------------- |
| The money in the account | What a thief wants                                                                        |
| The owner's signature    | Whoever has it writes the policy                                                          |
| The number on the screen | The owner decides by it, so a wrong number is a security failure                          |
| The policy file          | A reviewer approves it, so it must not say one thing to people and another to the program |
| The audit log            | Without it nobody knows what happened                                                     |

## Who is trusted

```mermaid
flowchart TB
  subgraph hostile["Not trusted"]
    inbox["Invoices, emails, web pages"] --> agent["Agent and its key"]
    model["Language model"] --> agent
    seller["APIs that charge (x402)"] --> agent
  end
  subgraph contracts["Trusted code on the chain"]
    manager["LimitManager: checks every payment"] --> account["Account: holds the money"]
  end
  agent -- "asks for a payment" --> manager
  seller -- "brings a signed order" --> manager
  owner["Owner: signs, approves, revokes"] --> account
  guardian["Guardian: can only stop"] --> manager
  account -- "pays" --> payee["Payees and tokens, not trusted"]
```

| Who                                 | Can do                                                               | Cannot do                                              |
| ----------------------------------- | -------------------------------------------------------------------- | ------------------------------------------------------ |
| Owner                               | Anything with the account: sign, approve, revoke, take the money out | Bring back a policy that was stopped                   |
| Guardian                            | Stop a policy for good, with a signature and without gas             | Pay, approve, restore, see anything that is not public |
| Agent                               | Ask for payments that the policy allows, or sign an order for one    | Hold the money, change the policy, approve itself      |
| Model                               | Draft a policy, decide what the agent asks for                       | Add a payee or an amount that the owner did not write  |
| Seller, or whoever carries an order | Collect exactly what the order says, once, before it ends            | Change the amount or the payee, or use it again        |
| Payee                               | Receive                                                              | Start anything                                         |
| Anybody else                        | Read the chain                                                       | Use somebody else's policy                             |

## Assumptions

1. The owner's key and wallet are safe.
2. The contracts do what they say. They were reviewed, tested and partly proved, not audited by a third party.
3. The chain works: signatures cannot be forged, blocks keep coming, and the clock of a block is off by seconds, not by hours.
4. The page, the command and the Action that are used are the ones in this repository.
5. The token is an ordinary one. An issuer that can freeze or move balances is outside this model.

Nothing is assumed about the agent, the model, the sellers, or what they write.

## The promise

These hold for as long as the assumptions do. Each is tested with an agent that does anything in any order, and the ones marked with a proof hold for every possible value, not only for those that were tried.

|     | Promise                                                                       | Tested by                                                                       | Proved by  |
| --- | ----------------------------------------------------------------------------- | ------------------------------------------------------------------------------- | ---------- |
| P1  | Without an approval, no more than the number ever leaves                      | `invariant_theNumberIsNeverPassed`, `testFuzz_theNumberIsReachedAndNeverPassed` | P1, P2     |
| P2  | What has left, plus what still can, never grows                               | `invariant_theNumberOnlyGoesDown`                                               | P1, P2, P3 |
| P3  | Not even approvals go over the limit of a period                              | `invariant_approvalsStayInsideTheLimit`                                         | P0         |
| P4  | Only listed payees are paid, unless the permission says anyone                | `testFuzz_onlyTheListIsPaid`, `invariant_everyCentIsSomewhere`                  | P0         |
| P5  | Nothing leaves through a revoked or stopped policy                            | `invariant_nothingWasSeenBreaking`                                              | P4         |
| P6  | Nobody but the agent can use a policy, and nobody but the owner can change it | `testFuzz_onlyTheAgentCanUseIt`, `testFuzz_nothingSignedCanBeChanged`           | P0, P3, P6 |
| P7  | An order pays what the agent signed, once, and in time                        | `testFuzz_nothingInAnOrderCanBeChanged`                                         | P5         |

What the proofs cover, and what they take for granted, is in the [security review](security-review.md#what-is-proved).

## Threats

By [STRIDE](https://learn.microsoft.com/en-us/azure/security/develop/threat-modeling-tool-threats) category: spoofing, tampering, repudiation, information disclosure, denial of service, elevation of privilege.

### The agent

| Threat                                                                                |     | What stops it                                                                                       | What remains                                                                                                                                                                                                                                                                                                                                                           |
| ------------------------------------------------------------------------------------- | --- | --------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| An invoice, a page or an email changes what the agent does (Agent Goal Hijack, ASI01) | T   | Payees, caps and limits are checked by the contract, not by the agent                               | It can overpay a payee who is on the list, up to the limit. The MCP server asks the owner first when a bill is about the same as one that was paid, or is half as dear again as usual. A first bill has nothing to be compared with, and one that is split into unequal parts looks like several: only a cap per payment, a threshold and the limit are left for those |
| The agent's key is stolen (Identity and Privilege Abuse, ASI03)                       | S   | The key only opens the policy, and the policy ends on a date                                        | Up to the number, until it is revoked or stopped                                                                                                                                                                                                                                                                                                                       |
| Many small payments slip under the approval threshold                                 | E   | The threshold counts the whole period                                                               | Nothing                                                                                                                                                                                                                                                                                                                                                                |
| The agent asks for an `approve` instead of a payment                                  | E   | Only plain ether and `transfer` get through                                                         | Nothing                                                                                                                                                                                                                                                                                                                                                                |
| The model writes a payee or an amount of its own into the policy                      | T   | Every name and number in a draft has to be in what the owner wrote, and the owner signs it          | The owner has to read what is signed                                                                                                                                                                                                                                                                                                                                   |
| The agent talks the owner into an approval                                            | S   | The request shows the payee and the amount first, and the agent's reason as a quotation of one line | An owner who approves without reading. The limit of the period still holds                                                                                                                                                                                                                                                                                             |

### The contracts

| Threat                                                             |     | What stops it                                                                                                                                                    | What remains                                                                                                                 |
| ------------------------------------------------------------------ | --- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------- |
| A signature is used on another account, manager or network         | S   | EIP-712 domain with the network and the manager, and the account inside the policy                                                                               | Nothing                                                                                                                      |
| A signature is altered into a second valid one                     | T   | Only the lower half of the curve, only 65 bytes                                                                                                                  | Nothing                                                                                                                      |
| A signed policy is changed                                         | T   | Every field is part of what is signed                                                                                                                            | Nothing                                                                                                                      |
| The owner signs something else than the page shows                 | S   | The wallet shows every payee, limit and date, and no hash. The app shows the same fields, the network and the contract too, with what each number means          | An owner who does not look at the wallet                                                                                     |
| A payee calls back in the middle of a payment                      | E   | What was spent is written before the call                                                                                                                        | Nothing                                                                                                                      |
| Storage left by another wallet decides who the owner is (EIP-7702) | E   | The owner is kept in a slot of its own (ERC-7201)                                                                                                                | A wallet that writes to that same slot on purpose                                                                            |
| A policy nobody remembers is still good                            | E   | Policies end on a date, and `revokeAll` ends every one of them, also one signed for a later epoch because a node lied about it: the next epoch cannot be guessed | Whoever builds the block of a `revokeAll` can influence the step, but would need the owner's signature for that exact number |
| An approval nobody used is still good                              | E   | Approvals end after 15 minutes and work once                                                                                                                     | The payment that was approved, within those minutes                                                                          |
| Transfers of nothing fill the history with lookalike addresses     | S   | A payment of zero is refused                                                                                                                                     | Dust, if a permission pays anyone                                                                                            |
| The agent sees a revocation coming and pays first                  | T   | Nothing can: that is how a public chain works                                                                                                                    | What was left of the period. The number already counts it                                                                    |
| A guardian's key is stolen                                         | D   | It can only stop, which costs time and no money                                                                                                                  | The agent stops working until the owner signs a new policy                                                                   |
| Anybody makes the contract write that a made-up policy was stopped | R   | It changes nothing in any real policy                                                                                                                            | An event with a digest that nobody signed. Watch digests, not only accounts                                                  |
| Somebody deploys this where money is real                          |     | The contracts refuse every network that is not a known test network                                                                                              | A copy with that check removed                                                                                               |

### Buying from an API (x402)

| Threat                                                                    |     | What stops it                                                                                                                                       | What remains                                                                                                                                     |
| ------------------------------------------------------------------------- | --- | --------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------ |
| A price with another payee, or more than agreed                           | T   | The order names the payee and the amount, the policy checks both, and `taut_fetch` needs the most the agent accepts                                 | A listed seller who is dear, up to the limit. `--seller host=0.5` caps one request, and one that takes over half of a period waits for the owner |
| An order is brought twice, late, or by somebody else                      | S   | Each works once, ends after its seconds, and can name who may bring it. The agent prefers sellers that say who that is                              | With a seller that does not say, somebody else can bring the order first. The seller is paid, and may still not deliver                          |
| The seller collects and says that it failed, or says nothing              | R   | The contract is asked whether the order was paid, whatever the seller answers                                                                       | An order that is still open can be collected until it ends. The history finds out                                                                |
| The answer of the seller tells the agent what to do                       | T   | It reaches the agent marked as information from that address                                                                                        | The agent can still be fooled. See the first table                                                                                               |
| A fooled agent puts a secret in the address it asks for, and pays nothing | I   | `taut_fetch` only talks to the hosts that the owner named with `--seller`, and there is none by default. It is checked before the name is looked up | A seller on the list can be sent anything. What other tools of the agent can send is outside Taut                                                |
| The address leads into the owner's own network (SSRF)                     | I   | Only https, the name is looked up once, addresses of private networks are refused, redirects are not followed                                       | Another public service that trusts the owner's address                                                                                           |

### The monitor

| Threat                                                             |     | What stops it                                                                                                                                                                                                       | What remains                                                                                       |
| ------------------------------------------------------------------ | --- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------- |
| A thief knows the rules and stays below them                       | E   | Nothing in the monitor. The contract still holds                                                                                                                                                                    | Up to the number. In the tests, a patient thief took 98% of it without an alert                    |
| A thief is quick: everything that is open goes in one block        | E   | Nothing: a monitor acts after it sees                                                                                                                                                                               | What was open in that period. It saves what opens later                                            |
| Somebody cuts the line to the network                              | D   | After five minutes without seeing it, the monitor says so by another way. A node that answers and stands still counts as one that does not answer. It uses several nodes                                            | Those five minutes                                                                                 |
| A node leaves payments out, or makes up the end of the policy      | T   | What was seen is compared with what the contract keeps: the sum of each period, and whether the policy is over. Two nodes of different people are asked, and have to agree. An order to stop has to be seen by both | Two nodes that lie together, or one when the other is down. The monitor says when only one is left |
| The SIEM is down, or slow                                          | D   | Stopping comes first. Alerts wait and are sent again. When there are too many, the least serious are dropped first                                                                                                  | A thousand alerts are kept                                                                         |
| Somebody sends false alerts to the SIEM                            | S   | Each alert can be signed with a shared secret (HMAC-SHA256, with the time in it)                                                                                                                                    | A receiver that does not check                                                                     |
| The guardian has no ether to stop it                               | D   | The order is signed all the same, and the alert has a link with which anybody can bring it                                                                                                                          | Somebody has to open it                                                                            |
| The key of the guardian leaks from the monitor                     | S   | It can stop and nothing else                                                                                                                                                                                        | The agent is stopped. No money moves                                                               |
| An agent, or somebody who fools it, causes false alarms on purpose | D   | Only serious ones stop it, and only if you ask for that                                                                                                                                                             | Lost time                                                                                          |
| The monitor is switched off while the money goes                   | D   | With `--state` it goes through everything it missed, and can still stop. Without it, what is over a day old is only told                                                                                            | Whatever went out in the meantime                                                                  |

### The page

| Threat                                                                                 |      | What stops it                                                                                                              | What remains                                                                                                                                                                                                      |
| -------------------------------------------------------------------------------------- | ---- | -------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Text from a model or a payee runs as code                                              | T, E | React and the report escape everything, and a content security policy blocks foreign scripts                               | Nothing known                                                                                                                                                                                                     |
| The log smuggles a formula into a spreadsheet                                          | T    | Cells that start like a formula are quoted in the CSV                                                                      | Nothing known                                                                                                                                                                                                     |
| The key of a model API leaks                                                           | I    | It stays in the memory of the tab and goes only to the address the owner typed                                             | Extensions of the browser can read it                                                                                                                                                                             |
| The agent file leaks                                                                   | I    | It is only made when asked for, and says that it holds a key. The command warns when others on the computer can read it    | Whoever has it is the agent: up to the number                                                                                                                                                                     |
| A guardian opens a link that somebody else made, and thinks that the agent was stopped | S    | The link carries the owner's signature under the policy, and the page asks the account about it before it brings the order | For a guardian, a false link with an account of its own. The page shows who signed the policy, to compare with the owner. An owner who opens one is told: the page only takes a policy signed by that same wallet |
| A node says that the new contracts are somewhere else                                  | T    | The addresses come from who made them, and are worked out in the page                                                      | Nothing                                                                                                                                                                                                           |
| Another site puts the page in a frame and covers a button                              | S    | In a frame the page shows only a link to itself                                                                            | Nothing known                                                                                                                                                                                                     |
| The weights of the local model are changed on their way                                | T    | HTTPS                                                                                                                      | There is no check of their hash. A bad model is one more agent that is not trusted                                                                                                                                |
| A dependency is taken over                                                             | T    | Versions are locked, and there are nine direct ones                                                                        | The usual risk of any web page                                                                                                                                                                                    |
| The owner denies a payment, or the agent does                                          | R    | Payments, approvals, revocations and stops are events on the chain, with the policy's digest                               | In the page, the chain ends with the tab. The report keeps the evidence                                                                                                                                           |

### The policy file and the Action

| Threat                                                                   |     | What stops it                                                                                                                                                                             | What remains                                                                                                    |
| ------------------------------------------------------------------------ | --- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------- |
| A change makes a policy costlier, and nobody notices                     | T   | The Action signs it on real contracts, robs the account and fails above the limit                                                                                                         | A policy outside the pattern of files, or a change to the workflow itself. Protect both with a review           |
| The file says one thing to people and another to the program             | T   | Keys that nobody knows, keys that are there twice, hidden characters and wrong checksums are refused                                                                                      | A payee that is simply the wrong one                                                                            |
| A pull request makes the comparison say that nothing changed             | T   | The policy before the change comes from GitHub and not from the files of the change. Too many files to list is an error, and so is an event where the change is not on disk               | A change to the workflow itself                                                                                 |
| The comment on the pull request calls people, or links somewhere         | S   | Every word from the change is shown as code                                                                                                                                               | Nothing known                                                                                                   |
| Somebody writes a comment that looks like the one of the Action          | S   | Only a comment of a bot is updated, and the check fails or passes by itself                                                                                                               | A reader who does not look at who wrote it                                                                      |
| A name in the file gives orders to GitHub, or writes markdown of its own | E   | Names are one line, commands are switched off while text of the file is printed, and markdown is escaped                                                                                  | Nothing known                                                                                                   |
| The Action or the package changes under you                              | T   | The Action runs the bundle that is in the repository, and every deployment checks that it is the one its source makes. The command has a signed statement of the commit it was built from | The address of the command always has the newest one. Pin the Action to a commit, and the command in a lockfile |

## What it does not do

- **Notice everything.** The monitor is a second line. The number at the top never counts on it.
- **Judge prices.** The contract pays a supplier on the list who charges double, up to the limit. The MCP server notices some of it and asks, but whoever has the key does not go through it.
- **Roll its windows.** Periods start at fixed moments, so an agent can spend one limit just before the end of a period and another just after. The number counts both.
- **Share a limit.** Each policy counts for itself. Two agents with €100 each can spend €200.
- **Bring money back.** Payments are final.
- **Change owner.** The account has one owner for good. Losing that key loses the account.
- **Remember.** The page forgets a policy when its tab is closed. The link of Connect is the way back: with it and the wallet, the owner has every control again. Whoever loses it has the watch file, the contracts themselves, and the date on which the policy ends.
- **Keep secrets.** Policies, payees that were paid and amounts are public on a public network.
