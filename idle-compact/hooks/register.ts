import type { Register, Timer } from 'claude-code'

// Compacts a conversation that has sat idle, so it is small again when you come back.
// Change these two numbers to taste.
const IDLE_MINUTES = 30
const MIN_TOKENS = 60_000 // smaller conversations are left alone

async function compact($: any): Promise<boolean> {
  try {
    const { context } = await $.session.usage()
    if ((context.tokens ?? 0) < MIN_TOKENS) return false
    const { skip } = await $.session.compact()
    if (skip) {
      await $.ui.log(`idle-compact: skipped: ${skip}`)
      return false
    }
    await $.ui.log(`idle-compact: compacted after ${IDLE_MINUTES} idle minutes (was ${Math.round(context.tokens / 1000)}k tokens)`)
    return true
  } catch (error) {
    await $.ui.log(`idle-compact: failed: ${error}`)
    return false
  }
}

let timer: Timer | undefined
// Set after a compaction, until the next turn: there is nothing new to compact, and the
// token count stays at its old value until the model answers again.
let isCompacted = false

function disarm() {
  timer?.cancel()
  timer = undefined
}

function arm($: any) {
  disarm()
  timer = $.clock.after(IDLE_MINUTES * 60_000, async () => {
    if (!isCompacted) isCompacted = await compact($)
  })
}

export const register: Register = on => {
  isCompacted = false

  // A load raises no state event, so an already idle session is armed here.
  on('session.start', ($, e, next) => {
    arm($)
    return next(e)
  })
  on('session.state', ($, e, next) => {
    if (e.status === 'idle') arm($)
    else disarm()
    return next(e)
  })
  on('turn.start', ($, e, next) => {
    if (e.agentId === undefined) isCompacted = false
    return next(e)
  })
}
