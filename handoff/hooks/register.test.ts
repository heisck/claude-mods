import { expect, test } from 'claude-code/testing'

const GOOD = ['What the user wants', 'Done', 'Right now', 'Next', 'Heads up', 'Where to look'].map(s => `## ${s}\nx`).join('\n')
const answer = (text: string) => ({ isAnswered: true, text, usage: {} })

function world(on: any, replies: any[]) {
  const calls: string[] = []
  const prompts: any[] = []
  on('session.id', () => ({ value: 'abcdefgh-test' }))
  on('session.info', () => ({ value: { transcriptPath: '/t/full.jsonl' } }))
  on('process.run', () => ({ value: { exitCode: 0, stdout: '', stderr: '' } }))
  on('ui.toast', () => ({ value: undefined }))
  on('model.complete', (_: any, e: any) => {
    calls.push('ask')
    prompts.push(e)
    return { value: replies.shift() }
  })
  on('session.compact', () => {
    calls.push('core')
    return { messages: [{ role: 'user', text: 'core summary', toolUses: [] }] }
  })
  return { calls, prompts }
}
const user = (text: string, extra = {}) => ({ role: 'user', text, toolUses: [], ...extra })
const reply = { role: 'assistant', text: 'working', toolUses: [] }
const compact = ($: any, e: any = {}) => $.session.compact({ trigger: 'auto', messages: [user('build it'), reply], ...e })

test('the handoff replaces the conversation and points to the full history', async ($, on) => {
  const { calls } = world(on, [answer(GOOD)])
  const result: any = await compact($)
  expect(calls).toEqual(['ask'])
  expect(result.messages.length).toBe(1)
  expect(result.messages[0].text).toContain('## Right now')
  expect(result.messages[0].text).toContain('/t/full.jsonl')
})

test('a message not answered yet is kept word for word', async ($, on) => {
  world(on, [answer(GOOD)])
  const result: any = await compact($, { messages: [user('build it'), reply, user('and make it blue')] })
  expect(result.messages.length).toBe(2)
  expect(result.messages[1].text).toBe('and make it blue')
})

test('mid-task, the newest tool result is shown to the writer and not kept', async ($, on) => {
  const { prompts } = world(on, [answer(GOOD)])
  const result: any = await compact($, { messages: [user('build it'), reply, user('', { toolResults: [{ tool_use_id: 'a', text: '42 tests passed', isError: false }] })] })
  expect(prompts[0].prompt).toContain('42 tests passed')
  expect(result.messages.length).toBe(1)
})

test('an incomplete handoff is tried once more', async ($, on) => {
  const { calls } = world(on, [answer('Sure, continuing.'), answer(GOOD)])
  const result: any = await compact($)
  expect(calls).toEqual(['ask', 'ask'])
  expect(result.messages[0].text).toContain('## Next')
})

test('two failures fall back to normal compaction', async ($, on) => {
  const failed = { isAnswered: false, reason: 'api-error', status: 529, error: 'overloaded', usage: {} }
  const { calls } = world(on, [failed, failed])
  const result: any = await compact($)
  expect(calls).toEqual(['ask', 'ask', 'core'])
  expect(result.messages[0].text).toBe('core summary')
})

test('a timeout falls back at once', async ($, on) => {
  const { calls } = world(on, [{ isAnswered: false, reason: 'aborted', usage: {} }])
  await compact($)
  expect(calls).toEqual(['ask', 'core'])
})

test('a crash falls back to normal compaction', async ($, on) => {
  const { calls } = world(on, [undefined])
  const result: any = await compact($)
  expect(calls).toEqual(['ask', 'core'])
  expect(result.messages[0].text).toBe('core summary')
})

test('what the user types after /compact reaches the writer', async ($, on) => {
  const { prompts } = world(on, [answer(GOOD)])
  await compact($, { trigger: 'manual', instructions: 'the login bug' })
  expect(prompts[0].prompt).toContain('the login bug')
})

test('nothing is written ahead of time', async ($, on) => {
  const { calls } = world(on, [])
  const result: any = await compact($, { trigger: 'precompute' })
  expect(calls).toEqual([])
  expect(result.skip).toBeTruthy()
})

test('subagents are left alone', async ($, on) => {
  const { calls } = world(on, [])
  await compact($, { agentId: 'a1' })
  expect(calls).toEqual(['core'])
})
