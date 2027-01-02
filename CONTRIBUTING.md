# Contributing

Taut makes one promise: an agent can never cost more than the number it shows. A change that breaks that, or a way to break it that nobody has tried, matters more than any feature.

## What helps most

- **A way past the limits.** That is a vulnerability, so it doesn't go in an issue: see [SECURITY](SECURITY.md).
- **An attack that the eight don't cover.** Open an issue with the message, what the agent did with it and which model it was.
- **A policy that the file can't say.** Tell what the agent does and what it should never do.

## Where things are

| Path                        | What it holds                                                                            |
| --------------------------- | ---------------------------------------------------------------------------------------- |
| `contracts/`                | The account and the limit manager. [How they fit](docs/how-it-works.md)                  |
| `src/chain/`                | The contracts seen from JavaScript: in the page, on a network, and what can be lost      |
| `src/policy/`               | The policy file, and the difference between two of them                                  |
| `src/agents/`               | The agents, the messages from thieves, and the thief that insists                        |
| `src/session.js`            | One policy from the signature to the report. The app and the tools both use it           |
| `src/ui/`, `src/bench/`     | The page, and the bench in three.js                                                      |
| `src/monitor/`, `src/x402/` | The rules of the monitor, and purchases from APIs                                        |
| `cli/`, `action/`           | The command, the MCP server, and the GitHub Action                                       |
| `benchmark/`                | The runs of real models. Changing `cases.js` or the lists starts them all again          |
| `tests/`                    | The app and the tools. `tests/solidity` has the contracts, `tests/browser` the built app |

## Before a pull request

```sh
npm install
npm run lint                      # ESLint and Prettier. npm run format fixes the format
npm test
npm run test:contracts            # attacks, fuzzing and invariants, with Foundry
npm run build
npx playwright install chromium webkit   # once
npm run test:browser
```

And when they apply:

```sh
npm run compile                   # after changing a contract
npm run test:mutants              # breaks the contracts on purpose and checks that the tests notice
npm run prove                     # the proofs, after pip install halmos
npm run build:tools               # the command, the MCP server and the Action, which is kept in the repository
npm run article                   # the article, with its charts drawn from the results
npm run chain                     # a local network for a wallet
npm run benchmark -- llama3.2:3b  # one model against the attacks, with Ollama
npm run benchmark:adaptive -- llama3.2:3b mistral:7b   # an agent, and a thief that insists
```

## Where a change goes

To `dev`, in a pull request. `main` is what people use: the page, and the Action of whoever has `taut@main`.

- **A version**: one pull request from `dev` to `main`, with the new number and the changelog. Merge it with a merge commit, because a squash would make the two branches different. Then comes the release, for npm.
- **An urgent fix**: a pull request to `main`, and then another from `main` to `dev`.

## What happens to a change

| When                                | What runs                                                                                                                                                    |
| ----------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| A pull request, and again on `main` | Lint, unit and integration tests, the contracts, the built page in Chromium and WebKit, and whether the generated files are the ones that their source makes |
| The same, if the contracts changed  | The proofs, and the mutants                                                                                                                                  |
| A pull request                      | Whether it brings a package with a known vulnerability                                                                                                       |
| On `main`, if **Ready** passed      | The page and the command are published, the command is signed, and it is downloaded and tried as anybody else would                                          |
| A release                           | The package goes to npm, only if that commit passed all of this on `main`                                                                                    |
| Every Monday                        | The proofs, the mutants, and the long fuzzing                                                                                                                |

**Ready** is the check that says if all the others passed. To go back to an older version, revert the pull request: the same way takes it out.

## Rules

- A fix comes with a test that failed before it.
- A new rule in the contracts comes with a mistake in `tests/solidity/mutants.js` that the tests notice.
- Nothing that a model says is trusted, and nothing that a payee writes is shown without being escaped.
- Test networks only. A change that makes room for real money won't be merged.

By sending a change you agree that it's published under the same licence as the rest, the [AGPL-3.0](LICENSE).
