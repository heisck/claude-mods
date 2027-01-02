import type { Register } from 'claude-code'

// Instead of compacting, the model writes a handoff and the conversation continues from it in the same window.
// If the handoff fails twice, Claude Code's normal compaction runs.
const TIMEOUT_MS = 300_000
const TAIL_CHARS = 40_000
const SECTIONS = ['What the user wants', 'Done', 'Right now', 'Next', 'Heads up', 'Where to look']

const PROMPT = `Stop here and write a handoff. Do not call tools and do not continue the task. Your reply replaces this whole conversation: a fresh model will continue from it alone, in this same window, so it must be able to pick up mid-step without asking the user anything again.

Use exactly these headings:

## What the user wants
The request in clear words, without filler. Include every later change of mind, with the latest decision winning. Keep exact numbers, names, limits, and anything the user forbade, refused or has not approved yet. If there are several requests, list each with its state.

## Done
What is finished, and how it was checked. Give files as full paths. Say what is only believed to work.

## Right now
The exact step in progress: what was just run or edited, what it showed, and anything still running (ids, ports, branches, uncommitted changes).

## Next
The remaining steps, in order.

## Heads up
What would trip up someone new: things that look one way but are really another, approaches that failed and why, choices made and the reason, surprises found.

## Where to look
Files, memory files, docs, links and commands worth opening again, each with a few words on what it holds.

Be specific and complete, but short: facts and conclusions, not a story. Leave out raw logs, command output, tool calls and file contents; quote only the line that matters, such as an exact error. Do not write out real passwords, API keys or login tokens; say where each is kept, or that it is in the full history. Any other code, name or number the user gave is written in full. Add nothing of your own: no rule, step or limit that did not come from the user or the work. Write "None" under a heading with nothing to say.`

// Read with: journalctl -t handoff
async function log($: any, message: string) {
  try {
    const id = String(await $.session.id()).slice(0, 8)
    await $.process.run(['logger', '-t', 'handoff', `[${id}] ${message}`])
  } catch {}
}

const isComplete = (text: string) => SECTIONS.every(s => text.includes(`## ${s}`))

// The model is asked from its last request, so show it what has arrived since.
function newest(messages: readonly any[]): string {
  const since = messages.slice(messages.findLastIndex(m => m.role === 'assistant') + 1)
  const parts = since.flatMap(m => [...(m.toolResults ?? []).map((r: any) => `Tool result: ${r.text}`), ...(m.text ? [`User message: ${m.text}`] : [])])
  return parts.length ? `\n\nThis arrived after your last reply; take it into account:\n${parts.join('\n\n').slice(-TAIL_CHARS)}` : ''
}

async function write($: any, e: any): Promise<string | undefined> {
  const keep = e.instructions ? `\n\nThe user also asked for this handoff to cover: ${e.instructions}` : ''
  for (let attempt = 1; attempt <= 2; attempt++) {
    // No model or effort is named: either could miss the cache and cost a full rewrite of the history.
    const reply = await $.model.complete({ from: {}, timeoutMs: TIMEOUT_MS, prompt: PROMPT + keep + newest(e.messages) })
    const isGood = reply.isAnswered && isComplete(reply.text)
    await log($, `${isGood ? 'written' : `ERROR attempt ${attempt} failed (${reply.isAnswered ? 'sections missing' : reply.reason})`}, ${e.trigger}, ${reply.text?.length ?? 0} chars, tokens ${JSON.stringify(reply.usage)}`)
    if (isGood) return reply.text.trim()
    if (reply.reason === 'aborted') return
  }
}

export const register: Register = on => {
  on('session.compact', async ($, e, next) => {
    // Subagents keep normal compaction.
    if (e.agentId !== undefined) return next(e)
    // Written ahead of time it would miss the newest work, so it is written when it is needed.
    if (e.trigger === 'precompute') return { skip: 'the handoff is written when it is needed' }

    $.ui.toast('Writing a handoff, then carrying on here')
    // Asking fails outright in a session just reopened, before its first reply.
    const handoff = await write($, e).catch(error => void log($, `ERROR ${error}`))
    if (!handoff) {
      await log($, 'falling back to normal compaction')
      return next(e)
    }
    const { transcriptPath } = await $.session.info()
    const text = `The earlier conversation was replaced by this handoff, which you wrote from the full history. If a task was in progress, carry on from "Right now" as if nothing happened; do not redo finished work or ask the user to repeat anything.

${handoff}

If a detail is missing, search the full history with grep (large JSONL file, never read it whole): ${transcriptPath}`

    // A message the user has just sent is not answered yet: keep it as it is.
    const last = e.messages.at(-1)
    const isUnanswered = last?.role === 'user' && !last.toolResults?.length && last.text.trim()
    return { messages: [{ role: 'user', text, toolUses: [] }, ...(isUnanswered ? [last] : [])] }
  }).catch(($, e, next) => next(e))
}
