# claude-mods

Mods for [Claude Code](https://claude.com/claude-code).

| Mod | What it does |
| --- | --- |
| [`idle-compact`](idle-compact) | Compacts a conversation after 30 idle minutes, so it is small when you come back |
| [`handoff`](handoff) | Replaces compaction with a handoff the same model writes, then carries on in the same window |
| [`trim-output`](trim-output) | Hides the middle of long command output and keeps the full text in a file the model can search |

## Install

At the prompt of a Claude Code terminal session:

```
/plugin install idle-compact --marketplace heisck/claude-mods
/plugin install handoff --marketplace heisck/claude-mods
/plugin install trim-output --marketplace heisck/claude-mods
```

Install any of them. Answer `y` to add the marketplace, then choose a scope (the user scope, listed first, loads the mod in every session).

Or from a shell:

```bash
claude plugin install idle-compact --marketplace heisck/claude-mods
claude plugin install handoff --marketplace heisck/claude-mods
claude plugin install trim-output --marketplace heisck/claude-mods
```

For the desktop app, install it with the shell command above, then start a new local session in the Code tab: a plugin installed at the user scope is for local sessions. Cloud sessions do not see plugins installed on your computer.

### Uninstall

```bash
claude plugin uninstall idle-compact@claude-mods
claude plugin uninstall handoff@claude-mods
claude plugin uninstall trim-output@claude-mods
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

## handoff

Claude Code's compaction keeps a summary plus the last few messages, which are often raw tool output. This mod has the same model write a handoff instead, then the conversation carries on from it in the same window. There is nothing to copy or paste.

The handoff has six parts: what the user wants (without filler), what is done, what is happening right now, what comes next, heads-ups (things that look one way but are another, and what already failed), and where to look. It ends with the path of the full history, so the model can search for a missing detail.

How it behaves:

- It runs wherever the main conversation would be compacted: automatically at your auto-compact window, on `/compact`, and when `idle-compact` runs. It does not change when that happens.
- In the middle of a task, the model carries on with the task afterwards.
- A message you have just sent is kept word for word.
- Text after `/compact` is passed on, such as `/compact keep the login bug details`.
- If the handoff fails or comes back incomplete, it is tried once more, and then normal compaction runs.
- Subagents keep normal compaction.

Worth knowing before you install it:

- A handoff can still miss a detail, like any summary.
- Writing it is a model request, which counts against your usage. It reads the conversation from the prompt cache. In one test, a 99k-token Opus 5.6 conversation came back at about 20k tokens, and the handoff took 26 seconds.
- It is written at the moment it is needed, not ahead of time, so there is a short pause.
- In a session you have just reopened, before its first reply, normal compaction runs instead.

On Linux, `journalctl -t handoff` shows each handoff, its size and any failure.

## trim-output

Everything a command prints stays in the conversation and is read again at every step. When a test run, a build or a script prints more than 8,000 characters, this mod saves the whole output to a file and shows the model:

- the first 1,500 characters
- up to 20 lines from the hidden part that mention an error
- the last 3,000 characters
- the path of the full output, to search or read when more is needed

What it leaves alone:

- Commands whose last step reads or filters, such as `cat`, `sed`, `grep`, `git diff` or `npm test | tail -50`. There the model chose that text.
- Failed commands, background commands, and output that Claude Code has already saved to a file itself.
- Everything, if the file cannot be written.

It also helps you keep conversations short. Past 150,000 tokens, and again every 75,000, it tells the model the size of the conversation, so the model can suggest `/clear` when you change subject or `/compact` when a piece of work is done. It never runs either one.

Worth knowing before you install it:

- It shortens what you see in the transcript too.
- The saving depends on your work. Over 3,300 real outputs of 8,000 to 31,000 characters, it hid about 2% of the text, because most of them came from reading files.
- The files sit next to the session's transcript, in its `tool-results` folder.

The sizes are at the top of [`trim-output/hooks/register.ts`](trim-output/hooks/register.ts).

## Development

```bash
claude plugin validate idle-compact
claude plugin test idle-compact
claude plugin validate handoff
claude plugin test handoff
claude plugin validate trim-output
claude plugin test trim-output
```

The `idle-compact` tests use a simulated clock, so they do not wait 30 minutes. They are written for the default values above.

## License

[MIT](LICENSE)
