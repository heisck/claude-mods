import { expect, mock, test } from 'claude-code/testing'

const MINUTE = 60_000

function world(on: any, tokens: number) {
  const clock = mock.clock(on)
  const calls: string[] = []
  on('session.usage', () => ({ value: { startedAt: 0, context: { tokens, window: 1_000_000 }, rateLimits: [] } }))
  on('session.state', (_: any, e: any) => ({ status: e.status }))
  on('turn.start', (_: any, e: any) => ({ turnId: e.turnId }))
  on('ui.log', () => ({ value: undefined }))
  on('session.compact', () => {
    calls.push('compact')
    return { messages: [{ role: 'user', text: 'x', toolUses: [] }] }
  })
  return { clock, calls }
}
const state = ($: any, status: string) => $.session.state({ status })

test('compacts after 30 idle minutes, not before', async ($, on) => {
  const { clock, calls } = world(on, 200_000)
  await state($, 'idle')
  await clock.advance(29 * MINUTE)
  expect(calls).toEqual([])
  await clock.advance(MINUTE)
  expect(calls).toEqual(['compact'])
})

test('work in between restarts the wait', async ($, on) => {
  const { clock, calls } = world(on, 200_000)
  await state($, 'idle')
  await clock.advance(20 * MINUTE)
  await state($, 'busy')
  await clock.advance(60 * MINUTE)
  expect(calls).toEqual([])
  await state($, 'idle')
  await clock.advance(30 * MINUTE)
  expect(calls).toEqual(['compact'])
})

test('once per idle spell, again only after a new turn', async ($, on) => {
  const { clock, calls } = world(on, 200_000)
  await state($, 'idle')
  await clock.advance(30 * MINUTE)
  await state($, 'idle')
  await clock.advance(30 * MINUTE)
  expect(calls).toEqual(['compact'])
  await $.turn.start({ text: 'hi', turnId: 't1' })
  await state($, 'idle')
  await clock.advance(30 * MINUTE)
  expect(calls).toEqual(['compact', 'compact'])
})

test('a small conversation is left alone', async ($, on) => {
  const { clock, calls } = world(on, 20_000)
  await state($, 'idle')
  await clock.advance(30 * MINUTE)
  expect(calls).toEqual([])
})
