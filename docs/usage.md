# Using Taut

Four ways to use a policy outside the app: an agent that pays over MCP, a check on every change, a command, and a monitor. All of them read the same file.

## The policy file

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

It is strict on purpose. A key that nobody knows, or one that is there twice, is an error and not a surprise. Payees are addresses, or names that end in `.test` to try things out. The app writes and opens these files under **Connect**.

## An agent, over MCP

This gives any MCP client four tools: see the limits, pay, buy from an API, and see what was paid. There is no tool to raise a limit or to approve a payment. It only buys from the hosts you name, for example `--seller api.example.com=0.5`, where 0.5 is the most that one request may cost: a fooled agent could put a secret in any other address. A bill that looks like one already paid, or is far dearer than usual, waits for a yes from you. When one needs your approval, your client asks you in the sandbox. On a public network you approve it in the app, in the tab where you signed.

```json
{
  "mcpServers": {
    "taut": {
      "command": "npx",
      "args": ["-y", "@joaodiniscosta/taut", "mcp", "--policy", "/path/to/policy.json"]
    }
  }
}
```

With a policy file it is a sandbox: the real contracts in a chain of its own, on your computer. To use a public test network, sign the policy in the app with your wallet, save the agent file and use `--agent` instead of `--policy`.

## Every change, with GitHub

The Action signs each policy on the real contracts, attacks the agent, robs the account, and fails when the worst case is above what you allow.

```yaml
- uses: actions/checkout@v4
- uses: joaodiniscosta/taut@main
  with:
    policy: policies/*.json
    max-loss: 5000
    require-guardian: true
```

On a pull request it can also say in a comment what the change would cost, and stop one that adds too much:

> **The worst case goes from €900 to €2,500**, in 30 days.
>
> - 🔺 The limit of `Hosting` goes from €180 a week to €500 a week.
> - 🔺 `Hosting` can now also pay `other.test`.

```yaml
permissions:
  contents: read
  pull-requests: write
# and in the step:
    comment: true
    max-increase: 1000
```

[`action.yml`](../action.yml) has the other rules: the days to count, permissions that pay anyone, how long a policy may last, and a folder for the reports. In a repository that matters, put the hash of a commit in the place of `main`, so that nothing changes under you.

## The command line

The same check and the same comparison, with an exit code:

```sh
alias taut="npx -y @joaodiniscosta/taut"
taut check policy.json --max-loss 5000
taut diff before.json after.json --max-increase 1000
```

## The monitor

It reads the payments from the network, looks for what is not normal, sends each alert to your SIEM as an [OCSF](https://ocsf.io) finding, and can stop the agent by itself. It holds the key of the guardian, so the worst it can do is stop too soon.

```sh
taut key guardian.key          # makes the key and says its address: that is the guardian of the policy
taut watch taut-watch.json --key guardian.key --stop high --state seen.json --webhook https://siem.example/alerts
```

| It looks for                           | By default                                           |            |
| -------------------------------------- | ---------------------------------------------------- | ---------- |
| Permissions used up                    | One is a medium alert, two within an hour a high one | `emptied`  |
| Many payments at once                  | Four of one permission in ten minutes                | `burst`    |
| Somebody new, where anyone can be paid | High from half of the limit                          | `stranger` |
| Much more than usual                   | Three times the median of that payee                 | `unusual`  |
| The same bill twice                    | Within a day                                         | `repeated` |
| Payments out of hours                  | Off, until you give the hours and the time zone      | `hours`    |

It asks two nodes of different people and compares them, so one that hides payments is found out. It also says when it cannot see the network. It is a second line and not the limit: in the example of the app it cuts a robbery of €4,200 to €3,480, because what was open is gone before anybody can react, and a patient thief stays below its rules.

## Pin what you run

`npx @joaodiniscosta/taut` runs the newest release. `npm install --save-exact @joaodiniscosta/taut` writes its hash in your lockfile, and `npx taut` then runs that one. From 1.3.0 on, `npm audit signatures` checks that it was built here, and its page on npm says from which commit.

What is on `main`, before a release, is at <https://joaodiniscosta.github.io/taut/taut.tgz>: `gh attestation verify taut.tgz --repo joaodiniscosta/taut` says from which commit.
