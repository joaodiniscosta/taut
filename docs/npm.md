# Taut

Spending limits for AI agents that hold money. You write a policy, Taut works out the most it could ever cost you, and proves it by robbing the account on real contracts. Test networks only.

**[Open the app](https://joaodiniscosta.github.io/taut/)** · [Source](https://github.com/joaodiniscosta/taut) · [Threat model](https://github.com/joaodiniscosta/taut/blob/main/docs/threat-model.md)

## Check a policy

```sh
npx @joaodiniscosta/taut check policy.json --max-loss 5000
npx @joaodiniscosta/taut diff before.json after.json --max-increase 1000
```

It signs the policy on a chain of its own, attacks the agent, robs the account and compares the loss with the one it worked out. It ends with an error when more than `--max-loss` could be lost, so it can stop a pull request. There is [an example of a policy](https://github.com/joaodiniscosta/taut/blob/main/examples/accounts-payable.json) to start from.

## Give an agent a way to pay

An MCP server that pays within a policy, with a chain of its own to try things out:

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

`taut watch` is a monitor that sends alerts to a SIEM and can stop the agent. `taut --help` lists everything, and [Using Taut](https://github.com/joaodiniscosta/taut/blob/main/docs/usage.md) explains it.

Needs Node 22 or later. [AGPL-3.0](https://github.com/joaodiniscosta/taut/blob/main/LICENSE).
