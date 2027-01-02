import { expect, test, mock } from 'claude-code/testing'
import { isReading, trim } from './register'

const LONG = 'start\n' + 'line ok\n'.repeat(1000) + 'TypeError: x is undefined\n' + 'line ok\n'.repeat(1000) + '12 passed, 1 failed'

function world(on: any, result: any, extra: any = {}) {
  const files: Record<string, string> = {}
  mock.clock(on, { now: 1000 })
  on('session.info', () => ({ value: { transcriptPath: extra.noFiles ? '' : '/t/abc.jsonl' } }))
  on('ui.log', () => {
    if (extra.cannotLog) throw new Error('no log')
    return { value: undefined }
  })
  on('fs.write', (_: any, e: any) => {
    if (extra.cannotWrite) throw new Error('disk full')
    files[e.path] = e.data ?? e.content ?? e.text
    return { value: undefined }
  })
  on('tool.call', () => (extra.onRun?.(), { result: { stdout: '', stderr: '', interrupted: false, ...result }, ...extra.ran }))
  return files
}
const bash = ($: any, command: string) => $.tool.call({ tool: 'Bash', command })

test('long output from running something is saved whole and shortened', async ($, on) => {
  const files = world(on, { stdout: LONG })
  const out: any = await bash($, 'npm test')
  const path = Object.keys(files)[0]!
  expect(path).toContain('/t/abc/tool-results/')
  expect(files[path] === LONG).toBe(true)
  expect(out.result.stdout.length).toBeLessThan(6000)
  for (const part of ['start', 'TypeError: x is undefined', '12 passed, 1 failed', path]) expect(out.result.stdout).toContain(part)
})

test('short output is untouched', async ($, on) => {
  const files = world(on, { stdout: 'ok' })
  expect(((await bash($, 'npm test')) as any).result.stdout).toBe('ok')
  expect(Object.keys(files).length).toBe(0)
})

test('reading a file is left whole', async ($, on) => {
  const files = world(on, { stdout: LONG })
  expect(((await bash($, 'cd src && cat app.ts')) as any).result.stdout === LONG).toBe(true)
  expect(Object.keys(files).length).toBe(0)
})

test('a failed command is left as Claude Code gives it', async ($, on) => {
  const files = world(on, { stdout: LONG }, { ran: { isError: true } })
  await bash($, 'npm test')
  expect(Object.keys(files).length).toBe(0)
})

test('a background command is left alone', async ($, on) => {
  const files = world(on, { stdout: LONG, backgroundTaskId: 'b1' })
  await bash($, 'npm test')
  expect(Object.keys(files).length).toBe(0)
})

test('a result Claude Code already saved is left alone', async ($, on) => {
  const files = world(on, { stdout: LONG, persistedOutputPath: '/p' })
  expect(((await bash($, 'npm test')) as any).result.stdout === LONG).toBe(true)
  expect(Object.keys(files).length).toBe(0)
})

test('if it cannot be saved, nothing is hidden', async ($, on) => {
  world(on, { stdout: LONG }, { cannotWrite: true })
  expect(((await bash($, 'npm test')) as any).result.stdout === LONG).toBe(true)
})

test('if the mod itself fails, the command is not run a second time', async ($, on) => {
  let runs = 0
  world(on, { stdout: LONG }, { cannotWrite: true, cannotLog: true, onRun: () => runs++ })
  expect(((await bash($, 'npm test')) as any).result.stdout === LONG).toBe(true)
  expect(runs).toBe(1)
})

test('a session that keeps no files is left alone', async ($, on) => {
  const files = world(on, { stdout: LONG }, { noFiles: true })
  expect(((await bash($, 'npm test')) as any).result.stdout === LONG).toBe(true)
  expect(Object.keys(files).length).toBe(0)
})

test('which commands count as reading', () => {
  for (const c of ['cat a', 'cd x && sed -n 1,90p y', 'npm test 2>&1 | tail -50', 'git -C r diff', 'for f in *; do cat $f; done', 'ls; echo "npm test"', 'cat a; echo "exit $?"', 'if x; then cat a; fi', "python3 - <<'E'\nedit()\nE\nsed -n 1,200p app.ts", "cat > a.py <<'E'\nx\nE\ncat b.ts"]) expect(isReading(c)).toBe(true)
  for (const c of ['npm test', 'cat a | python3 b.py', "python3 - <<'E'\nprint(1)\nE", "cat > t.mjs <<'E'\ncat x\nE\nnode t.mjs", "cat a; python3 - $S <<'E'\nprint(1)\nE", 'cargo build 2>&1', 'cat a; npm run build', 'python3 job.py; echo "EXIT=$?"', 'cd x && npm test 2>&1; true', 'for p in a b; do npm test -w $p; done']) expect(isReading(c)).toBe(false)
})

test('error lines are capped and counted', () => {
  const out = trim('a'.repeat(2000) + '\n' + 'Error: boom\n'.repeat(50) + 'b'.repeat(4000), '/p')
  expect(out).toContain('20 of 50')
})

const submit = async ($: any, on: any, sizes: number[]) => {
  const seen: any[] = []
  let size = 0
  on('session.usage', () => ({ value: { rateLimits: [], context: { tokens: size } } }))
  on('prompt.submit', (_: any, e: any) => { seen.push(e.context?.length ?? 0); return { text: e.text } })
  for (size of sizes) await $.prompt.submit({ text: 'next thing' })
  return seen
}

test('the hint comes at 150k, again after 75k more, and again after a compaction', async ($, on) => {
  expect(await submit($, on, [100_000, 160_000, 180_000, 240_000, 30_000, 155_000])).toEqual([0, 1, 0, 1, 0, 1])
})
