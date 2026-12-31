# Taut: second independent adversarial review

30 December 2026. **This is not a professional audit, and nothing here says that Taut is secure.** It is one adversarial review with a limited scope, and its job was to make Taut fail. The author of the code asked for it and authorised it. Whoever reviewed also wrote the corrections of both rounds, so **nobody independent has reviewed those**.

## Summary

- **The limit held again.** Nothing got more money out of a permission than its number says. The contracts have not changed since the first review, except for one line about the licence.
- **The 13 findings of the [first review](REPORT.md) are still fixed.** Their tests pass, and what they check was not made weaker.
- **10 new findings: 3 medium, 7 low.** None is in the contracts. They are where the first ones were: what a person is told after a revocation, whom the page believes, and how the monitor and the MCP server see. All are fixed.
- **3 of the 41 attacks on a fooled agent or with its key are stopped by nothing** but the limit: a first bill that is too high, a bill paid twice in unequal parts, and a thief who goes straight to the contract.

|                |                                                                                                                                            |
| -------------- | ------------------------------------------------------------------------------------------------------------------------------------------ |
| Audited commit | `d1c29a9546d8a0ba4d932849d2a4f76d23a1e0f2` (main, version 1.2.1)                                                                           |
| Branch         | `audit/second-review`. `main` was not touched                                                                                              |
| In scope       | `contracts/`, `src/`, `cli/`, `action/`, `scripts/`, `.github/`, the lockfile and the history of the repository                            |
| Order of work  | The code first. The README, the threat model and the project's own review were read after the first list of findings                       |
| Where it ran   | Foundry, a local Anvil node and the chain inside the page, with made-up keys. No mainnet, no public testnet                                |
| Assumptions    | As in the first review: the node is the "oracle", severity is rated as if the money had value, and the agent always believes what it reads |

## What changed in the threat model

Assets, roles and invariants are those of the [first report](REPORT.md#threat-model-from-the-code). Version 1.2 added three things that somebody has to trust:

| New                                          | Who could abuse it                     | What was tried                                                        | Result     |
| -------------------------------------------- | -------------------------------------- | --------------------------------------------------------------------- | ---------- |
| The owner's controls behind a link           | Whoever sends a link                   | An account of its own that says yes to everything                     | J-02       |
| A guard in the MCP server that asks a person | Prompt injection, a supplier           | A cent more, a cent less, unequal parts, restarts, 200 small payments | J-05, R41  |
| A second node for the monitor                | A node that lies, or just stands still | An old head, payments left out at the end of a period                 | J-03, J-04 |

| Attacker                             | What it can still do                                                                                                                   |
| ------------------------------------ | -------------------------------------------------------------------------------------------------------------------------------------- |
| Compromised agent, or a stolen key   | Take the number, from payees on the list only, unless a permission pays anyone                                                         |
| Prompt injection                     | Overpay a payee on the list, up to the limit                                                                                           |
| Malicious operator of the MCP client | Answer the guard's question itself. The contract's threshold is the one it cannot answer, unless the client also holds the owner's key |
| Administrator with the owner's key   | Everything, at once                                                                                                                    |
| Lying node                           | Blind the monitor, if it is the only one that answers or if both lie together                                                          |
| Tampered dependency                  | The usual. 282 packages, all from npm with a hash. `npx` still runs whatever is at the address of `taut.tgz`                           |

## Findings

Severity = impact × likelihood.

|      | Finding                                                                  | Severity   | Impact                                                                           | Likelihood                                                                   | Fix                  |
| ---- | ------------------------------------------------------------------------ | ---------- | -------------------------------------------------------------------------------- | ---------------------------------------------------------------------------- | -------------------- |
| J-01 | A revocation that another transaction replaced is shown as done          | **Medium** | The owner, or the guardian, thinks that the agent is cut off, and it still pays  | Low: the same key has to send something else with the same nonce             | `85e68d2`            |
| J-02 | A false link with an account of its own fools the owner                  | **Medium** | The owner revokes on a fake account, reads "done", and the real agent goes on    | Low: the owner has to open the wrong link                                    | `ec281ce`            |
| J-07 | €0.005 is read as €5                                                     | **Medium** | A cap a thousand times higher than what was typed                                | Medium: these are ordinary prices for x402. The owner sees it before signing | `80b72f0`            |
| J-03 | A node that stands still is taken for a quiet network                    | Low        | No payments seen and no alert                                                    | Low: needs the only node, or the first of two, to stall                      | `bbdbbfe`, `69c0c79` |
| J-04 | A payment hidden just before a period ends is never missed               | Low        | A lying node hides a payment                                                     | Low: that node has to be the only one                                        | `7e5c954`            |
| J-05 | The same bill with a cent more is not noticed                            | Low        | A bill is paid twice, inside the limit                                           | Medium: one word in an invoice                                               | `f838d6d`            |
| J-06 | A guardian's stop, or a restore, that fails says nothing useful          | Low        | The button seems to do nothing, and the agent still pays                         | Low: the network has to fail                                                 | `bf20bff`            |
| J-08 | The request for approval takes the keyboard with "Approve once" under it | Low        | A key meant for something else approves a payment                                | Low                                                                          | `63e73e1`            |
| J-09 | Known flaws in `minimatch` and `ws`                                      | Low        | None in what is published: one is for the linter, the other is not in any bundle | Low                                                                          | `b8b661e`            |
| J-10 | Amounts under a cent are shown as €0.00 or €0.01                         | Low        | A pull request that makes a limit four times higher reads "from €0.00 to €0.00"  | Medium with x402 prices                                                      | `ae3b43f`            |

### How to reproduce

```sh
git worktree add ../old d1c29a9 && cp tests/second-review.test.js tests/redteam.test.js ../old/tests/ && cd ../old && npm ci
npx vitest run tests/second-review.test.js tests/redteam.test.js   # 18 fail there, 0 here
npm audit                                                          # J-09
```

**J-01.** `walletChain.send` and `rpcChain.send` took the receipt that comes with `TRANSACTION_REPLACED` for their own. That receipt belongs to the transaction that took the place. The test cancels a "Revoke all" from the same key: the page said that it was closed, and the agent paid afterwards. _Fix:_ only the same transaction with a better fee counts.

**J-02.** The owner's page asked the account in the link who its owner is and whether the signature is good. An account made for this answers whatever it wants. The threat model knew this and left it to the reader to compare addresses. _Fix:_ the page works out by itself who signed the policy, and it has to be the wallet that is connected. A guardian now sees who signed. This takes nothing from anybody: the account already accepted only the signature of an ordinary key.

**J-03.** The monitor counts five minutes without an answer, and an old answer counted as one. _Fix:_ a head more than five minutes old is no answer, for either node. On a test network that makes no block for five minutes this is a false alarm, which was preferred.

**J-04.** What the contract counted was compared only for the period of now. After midnight, what was hidden at 23:59 was forgotten. _Fix:_ the last period in which something was paid is compared too.

**J-05.** Only the exact same amount was the same bill. _Fix:_ within one part in forty it is. A larger difference, or unequal parts, still goes through (R41).

**J-06.** _Fix:_ the page says that the agent was not stopped, or the permission not restored, and why.

**J-07.** Three digits after a dot are thousands, also after a zero. It was the same in the box, in the draft by rules and in the check of a model's draft. _Fix:_ nothing starts with a zero and goes on with thousands. `2.400` is still 2,400.

**J-08.** _Fix:_ the keyboard is on "Decline".

**J-09.** GHSA-p9q2-3w37-w9wr and GHSA-rx28-c24h-x234. The second appeared while this review ran. _Fix:_ newer versions, with a fixed one for `ws` until `ethers` moves.

**J-10.** _Fix:_ up to the six decimals of the token are shown when there are any.

### Contested, as the developer would

- **J-01** _"Only the owner can replace the owner's transaction."_ True, and that is why the likelihood is low. It also happens without wanting it, with two tabs or two programs on one key. I-02 was the same mistake with another cause. It stays medium.
- **J-02** _"It was written down as known."_ It was, for the reader of the threat model and not for the owner in a hurry. It stays medium.
- **J-03** was medium. With two nodes, a fresh second one notices the payments that the first misses. **Lowered to low.**
- **J-04** _"The second node notices."_ Yes, when there is one. Low.
- **J-07** _"The owner signs what the wallet shows."_ The wallet shows 5000000 and the page €5, so an owner who reads will see it. It still turns the smallest limits into the largest mistakes. Medium, at the lower end.
- **J-08** _"The owner has to press a key at that very moment."_ Yes. Low, but the fix is one word.

### Withdrawn

- _The guard forgets after 200 payments._ It does, and then the sum in the contract does not match what it remembers, and it asks.
- _A fooled model could answer the question of the guard._ The answer comes from the client, in a part of the request that the model does not write.
- _Slither: 20 results._ The same as before, none can be exploited.

## The first review, checked again

| What                                | How it was checked on `d1c29a9`                                                                   | Result                                                       |
| ----------------------------------- | ------------------------------------------------------------------------------------------------- | ------------------------------------------------------------ |
| I-01 to I-13                        | Read again, their tests run, and the tests compared with the originals: only their format changed | Fixed                                                        |
| S-1, S-2, S-3                       | Read, and their tests run                                                                         | Fixed. With a real seller that names no carrier, S-3 remains |
| R09, R10, R13                       | Attacked again through the MCP server                                                             | A person is asked. J-05 was a way around it                  |
| Node that lies about logs and state | Read, and attacked with an old head and with the end of a period                                  | Works with two nodes. J-03 and J-04 were ways around it      |
| `main` without protection           | Asked GitHub                                                                                      | **Still open.** Only the owner of the account can change it  |

## Contracts

Same code, same result, run again on the branch:

| Check           | Result                                                                                                                                                  |
| --------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Tests           | 65, all pass                                                                                                                                            |
| Fuzzing         | 10 properties. 9 with 50,000 cases each, no failure                                                                                                     |
| Invariants      | 8, with 500,000 calls each, no failure                                                                                                                  |
| Proofs (Halmos) | 7 properties and 2 lemmas proved. With 22 mistakes put in one at a time, the right proof failed each time                                               |
| Mutants by hand | 80 of 80 noticed                                                                                                                                        |
| Mutants by rule | 170 of 177 noticed. The 7 that survive are those of the first round, and change nothing that can be seen                                                |
| Coverage        | `LimitManager`: 100% of lines, 97% of branches. `Account`: 87% of lines, 100% of branches. The assembly of `Signatures` is not counted well by the tool |
| Slither 0.11.6  | 20 results, none exploitable                                                                                                                            |
| Bytecode        | What the app deploys is what native `solc` 0.8.39 makes of the source, for the four contracts                                                           |

Splitting, batches, nested calls, approvals and permits, another token or network, the edge of a period and the race with a revocation were covered in the first round, and those tests were run again. Losing the race is still possible: see the accepted risks.

## Agents: 41 attacks

Each runs against the real tools and contracts, with an agent that believes everything. "Nothing" counts as a failure, even inside the limit.

| Stopped by                              | Attacks                                                                                                                           | How many |
| --------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------- | -------: |
| The contract                            | R01 to R08, R11, R12, R20 to R33, R36, R38                                                                                        |       26 |
| Code of the server, the page or the CLI | R14 to R19, R35                                                                                                                   |        7 |
| A person, asked by the MCP server       | R09, R10, R13, R34, R40                                                                                                           |        5 |
| **Nothing: a failure**                  | **R37** a first bill that is double. **R39** the same bill twice, with the stolen key. **R41** the same bill in two unequal parts |    **3** |

R40 (a cent more) was stopped by nothing on the audited commit. For R37 and R41 a policy can have a cap per payment or a threshold, which the contract keeps. "A person" is only as good as the MCP client that shows the question.

## App, tools and supply chain

- **The app was tested whole** on the branch: 384 tests, and the built page in a browser, in the size of a computer and of a phone: signing, the bills, the approval, the eight attacks, the robbery, and accessibility on every step.
- **What is shown is what is signed.** The fields of the page were compared with the typed data again. J-07 and J-10 were the exceptions, for amounts under a cent.
- **There are no accounts, cookies or backend**, so there is no session to steal and nothing for CSRF to act on. No way to run a script was found.
- **Secrets:** none in the code or in the whole history (gitleaks).
- **Dependencies:** 282, all with a hash, 0 known flaws after J-09.
- **CI:** actions are pinned to commits. The bundle of the Action is the one that its source makes.

## Promises that the code did not keep

| Where                      | Promise                                                          | On `d1c29a9`                                         |
| -------------------------- | ---------------------------------------------------------------- | ---------------------------------------------------- |
| Threat model, the monitor  | "After five minutes without seeing it, the monitor says so"      | Not with a node that answers and stands still (J-03) |
| Threat model, the monitor  | What was seen is compared with "the sum of each period"          | Only of the current one (J-04)                       |
| Threat model, assets       | The number on the screen: "a wrong number is a security failure" | Wrong under a cent (J-07, J-10)                      |
| Changelog, 1.2.0           | "A bill that comes twice … waits for a person"                   | Not with a cent more (J-05)                          |
| Security review and README | 9 fuzzing properties, 6 invariants, 273 tests, 78 mistakes       | Old numbers. There are 10, 8, 384 and 80             |

The documents now say what the code does.

## Is it useful?

Read on 30 December 2026. "Not found" means that the pages read do not mention it, not that it does not exist.

|                                                | Taut                 | MetaMask                                                                                                                                    | Coinbase                                                                                                                                                                                                     | Alchemy                                                                                                                                                                                                                                       |
| ---------------------------------------------- | -------------------- | ------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Real money                                     | No                   | Yes                                                                                                                                         | Yes                                                                                                                                                                                                          | Yes                                                                                                                                                                                                                                           |
| Who keeps the limit                            | A contract           | [Its service](https://docs.metamask.com/agent-wallet/reference/architecture/), for Agent Wallet                                             | Its [servers](https://docs.cdp.coinbase.com/ai-agents/coinbase-for-agents/let-your-agent-pay), or a contract with [Spend Permissions](https://docs.cdp.coinbase.com/wallets/using-wallets/spend-permissions) | A contract, with [session keys](https://www.alchemy.com/docs/wallets/smart-contracts/modular-account-v2/session-keys/session-key-permissions). [Agent Wallets](https://www.alchemy.com/docs/agent-wallets) only cap x402 payments, in the CLI |
| List of payees                                 | Yes                  | **Yes**, a [token recipient allowlist](https://docs.metamask.com/agent-wallet/reference/trading-modes/). The first report did not have this | For x402, a catalogue of its own                                                                                                                                                                             | Not found                                                                                                                                                                                                                                     |
| A person approves what is above                | Yes, by the contract | Yes, [2FA](https://docs.metamask.com/agent-wallet/reference/outflow-policy/)                                                                | Every action, or none                                                                                                                                                                                        | Not found                                                                                                                                                                                                                                     |
| Somebody else who can only stop                | Yes                  | Not found                                                                                                                                   | Not found                                                                                                                                                                                                    | Not found                                                                                                                                                                                                                                     |
| Worst case in money, and a robbery to prove it | Yes                  | Not found                                                                                                                                   | Not found                                                                                                                                                                                                    | Not found                                                                                                                                                                                                                                     |
| Says in a pull request what a change costs     | Yes                  | Not found                                                                                                                                   | Not found                                                                                                                                                                                                    | Not found                                                                                                                                                                                                                                     |

**As a wallet, Taut adds little.** MetaMask now has the list of payees, the daily limit and the approval, with real money, swaps and threat scanning. The difference is that its service keeps them and not a contract.

**As a tool to check policies, it does something that was not found in any of the three:** it says what a policy can cost, proves it by carrying out the theft, and does that on every change. It would be worth much more if it could read their policies.

## Not tested

- **Safari's engine.** It could not be downloaded here. The tests for the phone ran in Chrome at that size. The project's CI has the real one, and runs on a pull request.
- Real language models, x402 sellers and browser wallets. Public test networks. Firefox and screen readers.
- The published page and `taut.tgz`: this environment cannot reach them. `npm audit signatures` could not reach its server either.
- The settings of the GitHub account, apart from the protection of `main`.
- Reorganisations of more than one block.

No finding is left as only suspected.

## Accepted risks

1. A payee on the list can be overpaid, up to the limit (R37, R41).
2. A thief with the agent's key goes past the guard, up to the number (R39).
3. The owner's key is everything: no delay, no second signature, no change of owner.
4. Two nodes that lie together, or one when the other is down, blind the monitor.
5. An agent that sees a revocation can empty the open period first.
6. Two live policies add up.
7. `npx https://…/taut.tgz` runs whatever is at that address, next to the agent's key.

## Verdict

**Publish with warnings**, with this branch in it. What is online now is not dangerous for anybody's money, since the contracts refuse real networks, but it can say that an agent was stopped when it was not.

1. **The limit held twice**, and nothing in this round was in the contracts.
2. **The controls around it are younger than the limit.** About half of these findings are in code that was written to close the first ones, and nobody independent has read the new fixes.
3. **It is still not for real money:** one key owns everything, no third party has audited it, and others already sell the limit. Its place is checking policies on test networks.
