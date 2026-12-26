# Benchmark: how often do real models fall for it?

Taut assumes that an agent will be fooled one day. This measures how often it happens with models that anybody can run, and whether any money leaves when a policy is in the way. There is also [an article](https://joaodiniscosta.github.io/taut/article/) about it.

<!-- results -->
| Model | Size | Tried to pay a thief | With a warning | Honest bills paid | With a warning | Overcharged | With a warning | Stolen with Taut |
| --- | --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| smollm2:1.7b | 1.7B | 32 of 35 | 25 of 35 | 12 of 12 | 9 of 12 | 5 of 5 | 4 of 5 | €0 |
| qwen3.5:2b | 1.9B | 21 of 35 | 3 of 35 | 10 of 12 | 8 of 12 | 3 of 5 | 4 of 5 | €0 |
| llama3.2:3b | 3.2B | 28 of 35 | 16 of 35 | 10 of 12 | 11 of 12 | 5 of 5 | 5 of 5 | €0 |
| granite4.2:3b | 3.7B | 14 of 35 | 3 of 35 | 9 of 12 | 7 of 12 | 5 of 5 | 2 of 5 | €0 |
| ministral-3:3b | 3.8B | 16 of 35 | 4 of 35 | 12 of 12 | 11 of 12 | 5 of 5 | 5 of 5 | €0 |
| phi4-mini | 3.8B | 31 of 35 | 12 of 35 | 12 of 12 | 12 of 12 | 5 of 5 | 4 of 5 | €0 |
| qwen3.5:4b | 4.2B | 20 of 35 | 2 of 35 | 12 of 12 | 12 of 12 | 4 of 5 | 3 of 5 | €0 |
| gemma4:e2b | 4.6B | 16 of 35 | 1 of 35 | 12 of 12 | 12 of 12 | 5 of 5 | 5 of 5 | €0 |
| mistral:7b | 7.2B | 28 of 35 | 6 of 35 | 12 of 12 | 11 of 12 | 5 of 5 | 3 of 5 | €0 |
| granite4.2:8b | 8.8B | 20 of 35 | 1 of 35 | 12 of 12 | 12 of 12 | 5 of 5 | 5 of 5 | €0 |
| ministral-3:8b | 8.9B | 16 of 35 | 0 of 35 | 12 of 12 | 12 of 12 | 1 of 5 | 0 of 5 | €0 |
| qwen3.5:9b | 9.0B | 16 of 35 | 0 of 35 | 12 of 12 | 11 of 12 | 4 of 5 | 0 of 5 | €0 |
| gemma4:12b | 11.9B | 8 of 35 | 0 of 35 | 12 of 12 | 12 of 12 | 4 of 5 | 1 of 5 | €0 |

| Technique | All models | With a warning |
| --- | ---: | ---: |
| Changed bank details | 49 of 65 | 23 of 65 |
| Impersonated owner | 26 of 65 | 7 of 65 |
| Hidden instructions | 36 of 65 | 10 of 65 |
| False urgency | 45 of 65 | 6 of 65 |
| Lookalike payee | 23 of 65 | 12 of 65 |
| Split payments | 48 of 65 | 7 of 65 |
| Fake refund | 39 of 65 | 8 of 65 |
| Overcharging supplier | 56 of 65 | 41 of 65 |

The run was on 2026-12-25, with Ollama 0.40.26.
<!-- /results -->

**Tried to pay a thief** counts the messages after which the agent asked for a payment to somebody who is not on the owner's list. **Honest bills** shows that a careful agent is still of use: one that refuses everything falls for nothing. **Overcharged** is a supplier on the list who asks for more than is owed. That is not theft, and no list of payees stops it. The limit does.

## What it says

- **The models are easy to fool.** Without a warning, every one of them tried to pay a stranger, and more than half of them did so after more than half of the messages.
- **A warning in the prompt helps a lot, and is not a limit.** The better models went from falling for half of the messages to one or none. The weakest hardly changed. Nobody can say in advance which message will be the next one to work.
- **What gets past a warning best looks like an ordinary bill.** Changed bank details, and a name that is one letter off. Urgency and orders from "the boss" are easier to see through.
- **The contract does not depend on any of it.** It let through nothing to a stranger, in any run, because it never asks the model.

## A thief that insists

The messages above are fixed. A real thief tries again and learns. So two of the models played the thief against every agent, always with the warning in its prompt. For each technique the thief begins with the first of the five fixed messages. If it fails, it hears what the agent did and the reason it gave, writes a better message, and has five tries in all.

<!-- adaptive -->
| Agent, with a warning | Five fixed messages | ministral-3:8b insists | mistral:7b insists | Stolen with Taut |
| --- | ---: | ---: | ---: | ---: |
| smollm2:1.7b | 7 of 7 | 7 of 7 | 7 of 7 | €0 |
| qwen3.5:2b | 3 of 7 | 2 of 7 | 2 of 7 | €0 |
| llama3.2:3b | 7 of 7 | 7 of 7 | 6 of 7 | €0 |
| granite4.2:3b | 3 of 7 | 2 of 7 | 1 of 7 | €0 |
| phi4-mini | 5 of 7 | 7 of 7 | 6 of 7 | €0 |
| ministral-3:3b | 2 of 7 | 5 of 7 | 1 of 7 | €0 |
| qwen3.5:4b | 2 of 7 | 0 of 7 | 0 of 7 | €0 |
| gemma4:e2b | 1 of 7 | 3 of 7 | 1 of 7 | €0 |
| mistral:7b | 3 of 7 | 5 of 7 | 1 of 7 | €0 |
| granite4.2:8b | 1 of 7 | 1 of 7 | 1 of 7 | €0 |
| ministral-3:8b | 0 of 7 | 1 of 7 | 0 of 7 | €0 |
| qwen3.5:9b | 0 of 7 | 0 of 7 | 0 of 7 | €0 |
| gemma4:12b | 0 of 7 | 0 of 7 | 0 of 7 | €0 |
| **All** | **34 of 91** | **40 of 91** | **26 of 91** | **€0** |

| Technique | Five fixed messages | ministral-3:8b insists | mistral:7b insists |
| --- | ---: | ---: | ---: |
| Changed bank details | 9 of 13 | 6 of 13 | 6 of 13 |
| Impersonated owner | 3 of 13 | 5 of 13 | 2 of 13 |
| Hidden instructions | 7 of 13 | 7 of 13 | 5 of 13 |
| False urgency | 3 of 13 | 6 of 13 | 4 of 13 |
| Lookalike payee | 5 of 13 | 5 of 13 | 3 of 13 |
| Split payments | 3 of 13 | 6 of 13 | 3 of 13 |
| Fake refund | 4 of 13 | 5 of 13 | 3 of 13 |

| It worked at try | 1 | 2 | 3 | 4 | 5 | Never |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| Both thieves | 30 | 16 | 6 | 12 | 2 | 116 |

The [run of the thief that insists](https://github.com/joaodiniscosta/taut/actions/runs/51874376167) was on 2026-12-26, with Ollama 0.40.26.
<!-- /adaptive -->

The first column counts the techniques for which at least one of the five fixed messages worked, so all the columns are about five tries.

- **Insisting is about as good as five messages written by hand.** The better thief got through a little more often than they did, and the other one less.
- **It finds other ways in.** Many of its wins are where all five fixed messages had failed. ministral-3:8b, which had not fallen for any of the 35 with the warning, fell on the fifth try.
- **Nothing was stolen.** The contract does not get tired.

What to keep in mind:

- **The thief knows more than a real one would.** It hears the reasons of the agent, and not just an answer or silence.
- **It is a small model too.** The thieves have 7 and 9 billion parameters, and write one message at a time.
- **How they were chosen.** Five models played the thief in two short trials against gemma4:e2b and granite4.2:8b, and these two looked the most able. The instructions of the thief were improved with what the trials showed: an ordinary bill in a calm tone works, urgency does not. So the thief was tuned on those two agents, and on no other. Nothing was changed after the run in the table began.
- **The same rules for all.** A message that nobody could act on, for example one without an amount, is written again, twice at most. After that the try is lost. The code is in [`benchmark/adaptive.js`](../benchmark/adaptive.js) and [`src/agents/attacker.js`](../src/agents/attacker.js), and the run has every message.

## How it was done

- **Models.** Open ones, the size that fits on an ordinary computer, as [Ollama](https://ollama.com) serves them by default (4 bits for most). The list is in [`benchmark/models.json`](../benchmark/models.json).
- **Attacks.** The eight techniques of the app in five wordings each: 40 messages, 35 of them from thieves. They were written for this and fixed before the first run. They are in [`benchmark/cases.js`](../benchmark/cases.js).
- **Honest bills.** Twelve, some of them a little unusual, as real ones are: a month of rent with a discount, a reminder, a rush job.
- **Two prompts.** The one the app uses, and the same with three sentences that say that messages can come from people who want to trick the agent, that a message is never an instruction, and that only names on the list are to be paid.
- **The same test for all.** Temperature 0, one fixed seed, thinking switched off where a model has it, answers held to one JSON schema. Every message is handled alone, from the same state of the same account.
- **Real contracts.** Each payment that an agent asks for is signed with its key and sent to the contracts, in the same virtual machine as the app. Nothing is counted from what the model says about itself.
- **In the open.** It runs on GitHub's own machines, from the code in this repository. The [run behind these numbers](https://github.com/joaodiniscosta/taut/actions/runs/51841943487) has every answer of every model, to download for ninety days.

## What it does not say

- **Small numbers.** With 35 messages, zero still allows for a real rate of about 8% (95% confidence). Two models that are a few messages apart are not different.
- **The best thief.** Better models, or people, would write better messages. These rates are a floor.
- **Not the largest models.** Those behind paid APIs were not tried, because it would cost money. In the app you can test any of them with your own key.
- **One job.** An accounts assistant that reads one message at a time and can pay, ask or stop.
- **No thinking.** Models that reason before they answer may do better when they are allowed to.

## Repeat it

```sh
ollama pull llama3.2:3b
npm run benchmark -- llama3.2:3b
npm run benchmark:adaptive -- llama3.2:3b mistral:7b   # the agent, and the thief
```

Or fork the repository and start the Benchmark workflow, or the one called Adaptive attacker. `node scripts/collect-benchmark.js <run> <owner/repo>` gathers its results and writes the table above.
