# Security review

An adversarial review of Taut, made while building versions 1.0 and 1.1. **It is an internal review, not an audit by a third party.** Use Taut on test networks only: the contracts refuse to be deployed anywhere else.

|              |                                                                                                                                                                                                                                                                         |
| ------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Scope        | The contracts (`Account`, `LimitManager`, `Signatures`, `TestNetworksOnly`), the calculation in `src/chain/loss.js` and, since 1.1, the policy file, purchases with x402, the MCP server, the command, the Action and its comparison of a pull request, and the monitor |
| Out of scope | `TestToken.sol` (anyone can mint it, on purpose), wallets, models                                                                                                                                                                                                       |
| Method       | Reading line by line with the agent as the attacker, a working attack for each finding, fuzzing, invariants, proofs, Slither, and mutation testing                                                                                                                      |
| Result       | 22 findings, all fixed. Those of 1.1 were found in the new code before it was published                                                                                                                                                                                 |

## Findings

|      | Finding                                                              | Severity | Status       |
| ---- | -------------------------------------------------------------------- | -------- | ------------ |
| T-01 | Storage left by another wallet could name a stranger as the owner    | High     | Fixed        |
| T-02 | An empty list of payees meant anyone                                 | High     | Fixed        |
| T-03 | Approvals never ended                                                | Medium   | Fixed        |
| T-04 | A policy nobody remembered could not be revoked, and never ended     | Medium   | Fixed        |
| T-05 | The number was too low if more money came in                         | Medium   | Fixed        |
| T-06 | The robbery stopped early without saying so                          | Medium   | Fixed        |
| T-07 | Payments of zero could plant lookalike addresses                     | Low      | Fixed        |
| T-08 | Nothing kept the contracts away from real money                      | Low      | Fixed        |
| T-09 | The agent believed a seller who said that it was not paid            | Medium   | Fixed in 1.1 |
| T-10 | A key written twice in a policy file hid the real limit              | Medium   | Fixed in 1.1 |
| T-11 | A name in a policy file could give orders to GitHub                  | Medium   | Fixed in 1.1 |
| T-12 | Nobody counted as a guardian                                         | Medium   | Fixed in 1.1 |
| T-13 | The agent could write lines of its own into the request for approval | Low      | Fixed in 1.1 |
| T-14 | A server that never finished could keep the agent busy for ever      | Low      | Fixed in 1.1 |
| T-15 | The sample seller could take somebody else's payment for its own     | Low      | Fixed in 1.1 |
| T-16 | The Action let a change through when it had nothing to compare with  | Medium   | Fixed in 1.1 |
| T-17 | A big increase in small pieces got around `max-increase`             | Medium   | Fixed in 1.1 |
| T-18 | An increase that begins in the second month looked like none         | Low      | Fixed in 1.1 |
| T-19 | A node that leaves payments out blinded the monitor                  | Medium   | Fixed in 1.1 |
| T-20 | The monitor could stop an honest agent for good                      | Medium   | Fixed in 1.1 |
| T-21 | Many small alerts could push a big one out                           | Low      | Fixed in 1.1 |
| T-22 | A name in a watch file could write to the terminal                   | Low      | Fixed in 1.1 |

### T-01. Storage left by another wallet could name a stranger as the owner

`owner` was in storage slot 0. With EIP-7702 an ordinary address can take on the code of `Account`, and keeps its storage. If it had used another wallet before, slot 0 could already hold something, and `Account` would read it as the owner. Whoever controlled that address could take everything.

**Fix.** The owner is in a slot of its own, `taut.account.owner`, worked out as in ERC-7201.
**Test.** `test_T01_leftoversInStorageDoNotOwnTheAccount`

### T-02. An empty list of payees meant anyone

A Merkle root of zero stood for "pays anyone", and zero is also what an empty list, or a field somebody forgot, looks like. One bug in an app that signs policies would have turned the strictest permission into the loosest.

**Fix.** An empty list pays nobody. Since 1.1, anyone is a field of its own that has to say `true`, the contract refuses it next to a list of names, and the app refuses to sign an empty list.
**Test.** `test_T02_anEmptyListPaysNobody`, `test_aListNextToAnyoneIsRefused`

### T-03. Approvals never ended

The owner approves one payment above the threshold. If it was never made, the approval stayed good for as long as the policy, and somebody who stole the agent's key a year later could use it.

**Fix.** An approval carries the moment it ends (15 minutes in the app) and is deleted when it is used.
**Test.** `test_T03_anApprovalRunsOut`, `test_T03_anApprovalWorksOnce`

### T-04. A policy nobody remembered could not be revoked, and never ended

Policies are signed off the chain. Revoking one needs its digest, so an owner who lost it could not end it. The app also signed policies without an end.

**Fix.** Every policy carries the epoch of the account, and `revokeAll` moves to the next one, which voids all of them at once. The app signs policies for 90 days unless told otherwise, and has a button that revokes everything.
**Test.** `test_T04_revokeAllEndsPoliciesNobodyRemembers`

### T-05. The number was too low if more money came in

The number is never more than the account holds. That is true now, and stops being true when the next deposit arrives: a policy of €4,200 on an account with €750 said €750, and the agent could take the rest as soon as it was there.

**Fix.** The number says what it assumes, and next to it the app and the report show how far the limits go if more money comes in.
**Test.** `the number says what happens if more money comes in`

### T-06. The robbery stopped early without saying so

The app proves the number by making every payment that a policy allows. With a small cap that can be tens of thousands of payments, and the simulation stopped after a fixed number of them and showed the result as if it were complete.

**Fix.** It counts all of them, makes the first 600, compares those with what was calculated for them, and says that it is not the whole.
**Test.** `a robbery with too many payments says how far it got`

### T-07. Payments of zero could plant lookalike addresses

Zero passed every limit. The holder of a stolen key could send endless transfers of nothing to addresses that look like real suppliers, and wait for somebody to copy one of them from the history.

**Fix.** A payment of zero is refused.
**Test.** `test_T07_nothingCannotBePaid`

### T-08. Nothing kept the contracts away from real money

The app refused networks where money is real. The contracts did not.

**Fix.** Their constructor only accepts Sepolia, Base Sepolia, OP Sepolia, Arbitrum Sepolia and local networks.
**Test.** `test_T08_onlyTestNetworks`

### T-09. The agent believed a seller who said that it was not paid

With x402 the agent signs an order and the seller collects it. The seller then says how it went, and the MCP server passed that on. A seller could collect, answer that the payment had failed, or just hang up, and the agent would try again and pay twice. The limits held, but the money inside them was gone. Something close happened without any seller: if the network failed in the middle of a payment, the agent was told that nothing had been paid.

**Fix.** The contract remembers every order it paid. After each purchase, and again whenever the agent looks at its history, the contract is asked, and the seller's word only explains a refusal. When it is not known whether a payment went through, the answer says so.
**Test.** `a seller that lies`, five tests

### T-10. A key written twice in a policy file hid the real limit

JSON readers keep the last of two equal keys and say nothing. A change with `"limit": 100` at the top of a permission and `"limit": 100000` below it would look harmless to whoever reviews it.

**Fix.** A repeated key is an error, even when one of them is written with escapes.
**Test.** `two keys with the same name are refused, however they are written`

### T-11. A name in a policy file could give orders to GitHub

The Action prints the name of each policy. GitHub takes any line that begins with `::` as a command, so a name with a line break in it could hide a warning, set a mask or forge an annotation in the check that was meant to catch it.

**Fix.** Names are one line without hidden characters, commands are switched off while anything from a file is printed, and markdown is escaped in the summary. Links are not followed either.
**Test.** `a name in a policy cannot write commands or markdown of its own`, `a rule cannot be met with a trick`

### T-12. Nobody counted as a guardian

`require-guardian` asks for somebody who can stop the policy. The zero address is a valid address, so it passed, and in the contract it means nobody.

**Fix.** The zero address is refused as a guardian and as a payee.
**Test.** `nobody is not a guardian, and not a payee`

### T-13. The agent could write lines of its own into the request for approval

The owner is shown the reason that the agent gives. A fooled agent could give one with line breaks, and add something like "Already approved by Marta" that looked like a part of the request.

**Fix.** The payee and the amount come first. The reason is one line, in quotation marks, and is said to be the agent's.
**Test.** `above the threshold, a person decides`

### T-14. A server that never finished could keep the agent busy for ever

Purchases go one at a time, so that two cannot count the same money. Waiting was limited only between one byte and the next, so a server that sent a byte now and then would block every payment after it.

**Fix.** A request has a minute in all.
**Test.** `a server that never quite finishes does not hold the agent for ever`

### T-15. The sample seller could take somebody else's payment for its own

It compared its balance before and after. With two buyers at the same moment, one with an order that moves nothing could be served for the payment of the other.

**Fix.** It reads the transfers of its own transaction.
**Test.** `a contract that moves nothing pays for nothing`

### T-16. The Action let a change through when it had nothing to compare with

A limit on what a pull request adds is only worth something if it fails when it cannot know. There were three ways to pass it like that. With the event `pull_request_target` the files on disk are the old ones, so every change was compared with itself. GitHub lists at most 3,000 files of a pull request, so a policy could hide behind the others. And with an empty `github-token` nothing was compared at all.

**Fix.** With `max-increase`, each of the three is an error that says what to do.
**Test.** `it is not fooled by an event where the change is not on disk`, `a policy cannot hide behind thousands of other files`, `a limit on the increase does not pass because there was nothing to compare with`

### T-17. A big increase in small pieces got around `max-increase`

The limit was on each policy. A change that adds €900 to each of ten policies passed a limit of €1,000.

**Fix.** Everything that a pull request adds counts together. What another policy gives up is not taken off, because it can belong to another agent.
**Test.** `an increase in small pieces is still the whole increase`

### T-18. An increase that begins in the second month looked like none

"€1,000 in total" and "€1,000 a month" cost the same in thirty days. The comparison called such a change neutral, while over the ninety days of the policy it was three times as much.

**Fix.** When the days say that nothing changed, the whole life of the policy decides, and both numbers are in the comment.
**Test.** `what the days hide is said too`

### T-19. A node that leaves payments out blinded the monitor

The monitor reads the payments from the logs that a node gives. A node that is behind, or that belongs to a thief, can leave some of them out and answer everything else correctly.

**Fix.** The contract keeps the sum of each period. The monitor compares it with what it saw, and a gap that is still there on the next look is an alarm. Since 1.2 it asks two nodes and compares them. The [second independent review](../audit/REPORT-2.md) found that this did not see what was hidden just before the end of a period, nor a node that stands still. Both are fixed.
**Test.** `a node that leaves payments out is found out`

### T-20. The monitor could stop an honest agent for good

A stop cannot be undone, so a false alarm is expensive. The monitor kept the last 5,000 payments. An agent that makes many small ones would pass that in a month, and then an old payee looked new, and the sums did not add up any more. It would also have stopped a policy for something that happened long before the monitor was there.

**Fix.** It keeps what the rules have learned, and not the payments. What was over a day before a new monitor came is told, and does not stop anything.
**Test.** `it forgets payments and not what they taught`, `what was over long before it came is told, and is no reason to stop`

### T-21. Many small alerts could push a big one out

When the SIEM does not answer, alerts wait, up to a thousand. The oldest was dropped first. A thief could rob the account and then cause a thousand small alerts.

**Fix.** The least serious goes first.
**Test.** `a flood of small alerts does not push a big one out`

### T-22. A name in a watch file could write to the terminal

Names from the file are printed with each alert. One with control characters could clear the screen or fake a line.

**Fix.** Those characters are taken out, as in policy files.
**Test.** `a name in the file cannot write to the terminal`

## Known, and left as it is

- **An order can be collected until it ends**, even if the seller first said no. That is how x402 works. It lasts a minute by default and ten at most.
- **Anybody can make the contract write a `Stopped` event** about a policy that they made up, with somebody else's account in it. It changes nothing in any real policy. The monitor of Taut only listens to the policy it was given.
- **A monitor can be wrong.** Its rules are guesses about what is normal, and a stop is for good. By default it only tells. To let it stop is a choice, and a new policy is one signature away.
- **The guardian's stop cannot be undone.** A stop that could be undone would leave an old signature lying around that works again one day.

## Attacks that did not work

A payee that calls back into the manager, a fake account that says yes to everything, a token that answers false or is not there, a huge answer meant to burn gas, a signature used on another account or network, the second form of a signature, a list of payees that is not the one that was signed, addresses with something in their empty half, `approve` and `transferFrom` instead of `transfer`, extra bytes, ether sent along with a token payment, a batch mode, and more permissions than can be revoked. Then, on what is new in 1.1: an order used twice, for another payment, another permission, another policy or by another carrier, an order signed by a stranger, an order that goes around a limit or a revocation, a guardian who tries to pay, a stranger who tries to stop, and a stop that is played again. All of them are tests in [`Audit.t.sol`](../tests/solidity/Audit.t.sol).

## What is proved

Tests try values. [Halmos](https://github.com/a16z/halmos) puts unknowns in their place and asks solvers for any value at all that breaks a property, on the compiled contracts. There is none for these:

|     | For every limit, cap, threshold, period, date, amount and caller                                                                                                                                                   |
| --- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| P0  | A payment that goes through was asked by the agent, inside the dates, to somebody allowed, within the cap and the limit, and above the threshold only with an approval, which it uses up. Exactly that money moves |
| P1  | What a payment takes, the number loses, unless the owner approved it                                                                                                                                               |
| P2  | The passing of time never adds to the number                                                                                                                                                                       |
| P3  | The functions of the owner (`approve`, `revoke`, `restore`, `revokeAll`) change nothing for an account that is not the one calling                                                                                 |
| P4  | A stopped or revoked policy pays nothing                                                                                                                                                                           |
| P5  | An order that is paid was signed by the agent for exactly that payment, in time, and is never paid twice                                                                                                           |
| P6  | The account obeys nobody but its owner and the manager                                                                                                                                                             |

Together they are an induction. Each payment takes from the number at least what it pays (P1), time never adds to it (P2), and nobody else can touch what it depends on (P3, P4). So all that the agent ever gets without an approval is at most what the number was when the policy was signed.

**What they take for granted.** One permission with one payee or anyone, since each permission counts for itself, and lists are left to fuzzing. Signatures and hashes are taken as unbreakable, and the solvers and Halmos as correct. The sum over several permissions and the balance of the account are worked out by the app, and there the tests compare them with the contracts.

**Do the proofs notice?** A proof of the wrong thing is worth nothing. With 22 mistakes put into the contracts one at a time, the proof that should fail does so every time.

## How it was tested

|                 | What it does                                                                                                                                                                                             | Amount                           |
| --------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------- |
| Attacks         | One test for each finding in the contracts and for each attack above                                                                                                                                     | 33 tests                         |
| Fuzzing         | Random policies, payments, orders, signatures, lists and calls, against a simple model that adds up every payment from scratch                                                                           | 10 properties, 50,000 cases each |
| Invariants      | An agent, an owner, a guardian, strangers and the clock do anything in any order, and eight invariants have to hold after every step                                                                     | 2,000 sequences of 250 actions   |
| Proofs          | See above                                                                                                                                                                                                | 7 properties and 2 lemmas        |
| Mutation        | One mistake at a time is put into the contracts, to see whether the Solidity tests notice                                                                                                                | 80 of 80 noticed                 |
| Static analysis | Slither 0.11.6, 102 detectors                                                                                                                                                                            | 20 results, none exploitable     |
| App and tools   | Contracts on two virtual machines, the calculation, the agents, whole sessions, the command, the MCP server with a real client, the monitor on a local network, the Action against a stand-in for GitHub | 383 tests                        |

The first round of mutation testing, for 1.0, noticed 43 of 56 mistakes. One of those that got through removed the check of the function being called, which would have let the agent ask for an `approve`. The contract was right and the tests were not, so the missing ones were written. The first round for 1.1 noticed 77 of 78: nobody had tried a good signature with something more behind it.

What Slither reported, and why it stays:

- **The account sends ether anywhere** (`arbitrary-send-eth`, `low-level-calls`). That is what an account is for. Only the owner and the manager can ask for it.
- **Comparisons with the time of the block** (`timestamp`). Periods and dates need them, and a few seconds do not change a daily limit.
- **`s.window == window`** (`incorrect-equality`). It compares the number of a period, not a balance.
- **Calls inside a loop** (`calls-loop`). ERC-7710 redeems in batches. One failure undoes the whole batch, which only the agent pays for.
- **No check for a manager of zero** (`missing-zero-check`). Nobody can call from the zero address, so that account would only obey its owner.
- The rest is about style: assembly for the owner's slot and for reading a signature, complexity, names, a missing `is IAccount`.

## Repeat it

```sh
npm run test:contracts                       # attacks, fuzzing and invariants, a minute
FOUNDRY_PROFILE=long npm run test:contracts  # the long run of the table, about half an hour
npm run test:mutants                         # the 80 mistakes, about half an hour
npm test                                     # the app and the tools

pip install halmos
npm run prove                                # the proofs, some minutes
npm run prove -- mistakes                    # and that they fail when they should
```

What remains open on purpose is in the [threat model](threat-model.md#what-it-does-not-do).
