# Security review

An adversarial review of the contracts and of the number they promise, made while building version 1.0. **It is an internal review, not an audit by a third party.** Use Taut on test networks only: the contracts refuse to be deployed anywhere else.

| | |
| --- | --- |
| Scope | `Account.sol`, `LimitManager.sol`, `TestNetworksOnly.sol`, and the calculation in `src/chain/loss.js` |
| Out of scope | `TestToken.sol` (anyone can mint it, on purpose), wallets, models |
| Method | Reading line by line with the agent as the attacker, a working attack for each contract finding, fuzzing, invariants, Slither, and mutation testing |
| Result | 8 findings, all fixed |

## Findings

| | Finding | Severity | Status |
| --- | --- | --- | --- |
| T-01 | Storage left by another wallet could name a stranger as the owner | High | Fixed |
| T-02 | An empty list of payees meant anyone | High | Fixed |
| T-03 | Approvals never ended | Medium | Fixed |
| T-04 | A policy nobody remembered could not be revoked, and never ended | Medium | Fixed |
| T-05 | The number was too low if more money came in | Medium | Fixed |
| T-06 | The robbery stopped early without saying so | Medium | Fixed |
| T-07 | Payments of zero could plant lookalike addresses | Low | Fixed |
| T-08 | Nothing kept the contracts away from real money | Low | Fixed |

### T-01. Storage left by another wallet could name a stranger as the owner

`owner` was in storage slot 0. With EIP-7702 an ordinary address can take on the code of `Account`, and keeps its storage. If it had used another wallet before, slot 0 could already hold something, and `Account` would read it as the owner. Whoever controlled that address could take everything.

**Fix.** The owner is in a slot of its own, `taut.account.owner`, worked out as in ERC-7201.
**Test.** `test_T01_leftoversInStorageDoNotOwnTheAccount`

### T-02. An empty list of payees meant anyone

A Merkle root of zero stood for "pays anyone", and zero is also what an empty list, or a field somebody forgot, looks like. One bug in an app that signs policies would have turned the strictest permission into the loosest.

**Fix.** Zero now pays nobody. Anyone is a value that has to be written on purpose, `ANYONE`, and the app refuses to sign an empty list.
**Test.** `test_T02_anEmptyListPaysNobody`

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

## Attacks that did not work

A payee that calls back into the manager, a fake account that says yes to everything, a token that answers false or is not there, a huge answer meant to burn gas, a signature used on another account or network, the second form of a signature, a branch of the Merkle tree passed off as a payee, a proof borrowed from somebody else, `approve` and `transferFrom` instead of `transfer`, extra bytes, ether sent along with a token payment, a batch mode, and more permissions than can be revoked. All of them are tests in [`Audit.t.sol`](../tests/solidity/Audit.t.sol).

## How it was tested

| | What it does | Amount |
| --- | --- | --- |
| Attacks | One test for each finding and for each attack above | 21 tests |
| Fuzzing | Random policies, payments, signatures, lists and calls, against a simple model that adds up every payment from scratch | 7 properties, 50,000 cases each |
| Invariants | An agent, an owner, strangers and the clock do anything in any order, and six invariants have to hold after every step | 2,000 sequences of 250 actions |
| Mutation | One mistake at a time is put into the contracts, to see whether the Solidity tests notice | 56 of 56 noticed |
| Static analysis | Slither 0.11.6, 102 detectors | 18 results, none exploitable |
| App | Contracts on two virtual machines, the calculation, the agents and whole sessions | 91 tests |

The first round of mutation testing noticed 43 of the 56 mistakes. One of those that got through removed the check of the function being called, which would have let the agent ask for an `approve`. The contract was right and the tests were not, so the missing ones were written.

What Slither reported, and why it stays:

- **The account sends ether anywhere** (`arbitrary-send-eth`, `low-level-calls`). That is what an account is for. Only the owner and the manager can ask for it.
- **Comparisons with the time of the block** (`timestamp`). Periods and dates need them, and a few seconds do not change a daily limit.
- **`s.window == window`** (`incorrect-equality`). It compares the number of a period, not a balance.
- **Calls inside a loop** (`calls-loop`). ERC-7710 redeems in batches. One failure undoes the whole batch, which only the agent pays for.
- **No check for a manager of zero** (`missing-zero-check`). Nobody can call from the zero address, so that account would only obey its owner.
- The rest is about style: assembly for the owner's slot, complexity, names, a missing `is IAccount`.

## Repeat it

```sh
npm run test:contracts                       # attacks, fuzzing and invariants, half a minute
FOUNDRY_PROFILE=long npm run test:contracts  # the long run of the table, about a quarter of an hour
npm run test:mutants                         # the 56 mistakes, some minutes
npm test                                     # the app
```

What remains open on purpose is in the [threat model](threat-model.md#what-it-does-not-do).
