# claude-mods

Mods for [Claude Code](https://claude.com/claude-code).

| Mod | What it does |
| --- | --- |
| [`idle-compact`](idle-compact) | Compacts a conversation after 30 idle minutes, so it is small when you come back |

## Install

At the prompt of a Claude Code terminal session:

```
/plugin install idle-compact --marketplace heisck/claude-mods
```

Answer `y` to add the marketplace, then choose a scope (the user scope, listed first, loads the mod in every session).

Or from a shell:

```bash
claude plugin install idle-compact --marketplace heisck/claude-mods
```

For the desktop app, install it with the shell command above, then start a new local session in the Code tab: a plugin installed at the user scope is for local sessions. Cloud sessions do not see plugins installed on your computer.

### Uninstall

```bash
claude plugin uninstall idle-compact@claude-mods
```

### Requirements

A Claude Code version that supports mods (function hooks). Tested on 2.1.358.

## idle-compact

A long conversation that you walk away from stays long. This mod waits for the session to sit idle for 30 minutes and then compacts it, the same summarising that `/compact` does.

When it runs, this line appears:

```
idle-compact: compacted after 30 idle minutes (was 120k tokens)
```

How it behaves:

- It counts only idle time. Any work, or a prompt waiting for your answer, stops the timer, and it starts again from zero at the next idle.
- Conversations under 60,000 tokens are left alone.
- It compacts once per idle spell, and not again until there has been a new turn.
- It works only while the session is open.

Worth knowing before you install it:

- Compacting replaces the conversation with a summary, so some detail is lost.
- Writing the summary is a model request, which counts against your usage.

### Change the timing

The two numbers are at the top of [`idle-compact/hooks/register.ts`](idle-compact/hooks/register.ts):

```ts
const IDLE_MINUTES = 30
const MIN_TOKENS = 60_000
```

To run your own edited copy instead of the installed one:

```bash
git clone https://github.com/heisck/claude-mods
claude --plugin-dir claude-mods/idle-compact
```

Uninstall the installed copy first, so the mod is not loaded twice.

## Development

```bash
claude plugin validate idle-compact
claude plugin test idle-compact
```

The tests use a simulated clock, so they do not wait 30 minutes. They are written for the default values above.

## License

[MIT](LICENSE)
