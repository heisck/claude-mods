import type { Register } from 'claude-code'

// Part 1: long output from running things (tests, builds, scripts) is saved whole to a file, and the model sees
// the start, the error lines and the end. Reading files is left alone: there the model asked for that text.
const LIMIT = 8_000 // characters; shorter output is never touched
const HEAD = 1_500
const TAIL = 3_000
const MAX_ERRORS = 20
const ERROR = /\b(error|errors|fail|failed|failure|failures|fatal|panic|exception|traceback|denied)\b|[A-Za-z]+(Error|Exception)\b|✗|✖/i

// Part 2: past this size the model is told, so it can suggest /compact or /clear at a natural break.
const LONG_TOKENS = 150_000
const HINT_EVERY = 75_000

const READS = /^(sudo\s+)?(cat|sed|head|tail|nl|bat|less|grep|egrep|fgrep|rg|awk|jq|cut|sort|uniq|column|ls|tree|wc|find|git(\s+-C\s+\S+)?\s+(diff|show|log|grep|blame|status)|gh\s+pr\s+(diff|view))\b/

// Steps that print next to nothing say nothing about what the output is: `npm test; echo "exit $?"`.
const FILLER = /^(echo|printf|cd|pwd|true|exit|done|fi|esac|sleep|set|export|[A-Za-z_]\w*=\S*$)(\s|$)|^[})]?$/

// The last real step decides what the output is: `npm test | tail -50` and `cd x && cat y` were already chosen by the model.
export function isReading(command: string): boolean {
  const bare = command.replace(/<<-?\s*(['"]?)(\w+)\1([^\n]*)\n[\s\S]*?\n\s*\2(?=\s|$)/g, '$3').replace(/'[^']*'|"(\\.|[^"\\])*"/g, 'Q').replace(/\d?>&\d|&>\s*\S+|\d?>\s*\S+/g, '')
  const steps = bare.split(/&&|\|\||[;|&\n]/).map(s => s.trim().replace(/^((do|then|else|time|[{(])\s+)+/, ''))
  const last = steps.filter(s => s && !FILLER.test(s)).at(-1)
  return last !== undefined && READS.test(last)
}

export function trim(full: string, path: string): string {
  const head = full.slice(0, HEAD)
  const tail = full.slice(-TAIL)
  const middle = full.slice(HEAD, -TAIL)
  const errors = middle.split('\n').filter(line => ERROR.test(line))
  const shown = errors.slice(0, MAX_ERRORS).map(line => line.trim().slice(0, 300))
  const note = `[${middle.length} characters hidden here. Full output: ${path} (search it with grep, or read the lines you need)]`
  const found = shown.length ? `\n[Lines in the hidden part that mention an error, ${shown.length} of ${errors.length}:]\n${shown.join('\n')}\n` : ''
  return `${head}\n${note}${found}\n[End of the output:]\n${tail}`
}

let hintedAt = 0

export const register: Register = on => {
  on('tool.call', { tool: 'Bash' }, async ($, e, next) => {
    const ran: any = await next(e)
    const r = ran.result
    if (ran.deny !== undefined || ran.isError || typeof r?.stdout !== 'string') return ran
    if (r.isImage || r.interrupted || r.backgroundTaskId || r.persistedOutputPath || r.structuredContent) return ran
    const full = r.stderr ? `${r.stdout}\n${r.stderr}` : r.stdout
    if (full.length <= LIMIT || isReading(e.command)) return ran
    try {
      // Beside the files Claude Code saves itself, so it is readable without asking and is cleaned up with the session.
      const { transcriptPath } = await $.session.info()
      if (!transcriptPath) return ran // this session keeps no files, so there is nowhere to put it
      const path = `${transcriptPath.replace(/\.jsonl$/, '')}/tool-results/trimmed-${await $.clock.now()}-${Math.random().toString(36).slice(2, 8)}.txt`
      await $.fs.write(path, full)
      return { result: { ...r, stdout: trim(full, path), stderr: '' }, ...(ran.context ? { context: ran.context } : {}) }
    } catch (error) {
      await $.ui.log(`output left whole: ${error}`)
      return ran
    }
  }).catch(($, e, next) => next(e))

  on('prompt.submit', async ($, e, next) => {
    if (e.command || e.isMeta || e.turnId) return next(e)
    const tokens = (await $.session.usage()).context.tokens ?? 0
    if (tokens < hintedAt) hintedAt = 0 // it was compacted or cleared
    if (tokens < LONG_TOKENS || tokens < hintedAt + HINT_EVERY) return next(e)
    hintedAt = tokens
    const hint = `This conversation is ${Math.round(tokens / 1000)}k tokens long, and every step re-reads all of it. Do what the user asks as usual. Only if their message starts something unrelated to the earlier work, or the piece of work is finished with your reply, end the reply with one short line suggesting /clear (unrelated work) or /compact (same work, next piece). Otherwise say nothing about this.`
    return next({ ...e, context: [...(e.context ?? []), hint] })
  }).catch(($, e, next) => next(e))
}
