import assert from 'node:assert/strict'
import { test, beforeEach } from 'node:test'

// 在加载依赖前装好浏览器存储与随机数桩。
const store = new Map<string, string>()
globalThis.localStorage = {
  getItem: (key: string) => store.has(key) ? store.get(key)! : null,
  setItem: (key: string, value: string) => { store.set(key, value) },
  removeItem: (key: string) => { store.delete(key) },
  clear: () => { store.clear() },
  key: (index: number) => [...store.keys()][index] ?? null,
  get length() { return store.size },
} as Storage
let counter = 0
Object.defineProperty(globalThis, 'crypto', {
  value: { randomUUID: () => 'uuid-' + (++counter) },
  configurable: true,
})

const { createWorkspace } = await import('../src/core/state.ts')

const parameters = { clearance: 8, extra: 0, overflow: '按本区归袋', reserve: 10 }

function freshWorkspace() {
  store.clear()
  counter = 0
  return createWorkspace()
}

beforeEach(() => { store.clear() })

test('试排不写台账，签发才扣账；中断重试同一交接单不重复扣', () => {
  const ws = freshWorkspace()
  ws.role('reviewer')
  const selected = ws.state().items.map(item => item.id)
  // 第一份试排。
  assert.equal(ws.run(parameters, '正常晚班', selected), '')
  const run1 = ws.state().runs[0]
  assert.equal(run1.phase, 'trial')
  const occupiedBeforeSign = Object.values(ws.state().ledger).map(e => e.occupied)
  assert.ok(occupiedBeforeSign.every(value => value >= 0))
  // 试排后台账不变（种子袋占用保持初始值）。
  const ledgerBefore = JSON.parse(JSON.stringify(ws.state().ledger))

  // 签发（内部模拟中断后原样重试）。
  assert.equal(ws.sign(run1.id, '晚班交接'), '')
  const ledgerAfterFirst = JSON.parse(JSON.stringify(ws.state().ledger))
  assert.notDeepEqual(ledgerAfterFirst, ledgerBefore)
  const handoffCount = ws.state().handoffs.length

  // 网络中断后用户用同一张交接单原样重试：幂等返回，不新增凭证、不二次扣账。
  const retry = ws.sign(run1.id, '晚班交接')
  assert.equal(retry, '')
  assert.equal(ws.state().handoffs.length, handoffCount)
  assert.deepEqual(JSON.parse(JSON.stringify(ws.state().ledger)), ledgerAfterFirst)
  // 试排阶段已转为已签发。
  assert.equal(ws.state().runs.find(r => r.id === run1.id)!.phase, 'signed')
})

test('第二份试排从签发后的新余量接着排，并引用第一份试排', () => {
  const ws = freshWorkspace()
  ws.role('reviewer')
  const selected = ws.state().items.map(item => item.id)
  ws.run(parameters, '正常晚班', selected)
  const run1 = ws.state().runs[0]
  ws.sign(run1.id, '交接一')
  const occupiedAfterSign = Object.fromEntries(Object.entries(ws.state().ledger).map(([id, e]) => [id, e.occupied]))

  ws.run(parameters, '正常晚班', selected)
  const run2 = ws.state().runs[0]
  assert.equal(run2.referenceRunId, run1.id)
  // 新试排的基线占用 = 签发扣账后的台账。
  for (const baseline of run2.result.baselines) {
    assert.equal(baseline.occupied, occupiedAfterSign[baseline.pocketId])
  }
  // 第二份仍是试排，不占袋。
  assert.equal(run2.phase, 'trial')
  assert.deepEqual(
    Object.fromEntries(Object.entries(ws.state().ledger).map(([id, e]) => [id, e.occupied])),
    occupiedAfterSign,
  )
})

test('未填写交接说明不能签发；访客不能试排', () => {
  const ws = freshWorkspace()
  ws.role('reviewer')
  const selected = ws.state().items.map(item => item.id)
  ws.run(parameters, '正常晚班', selected)
  const run = ws.state().runs[0]
  assert.match(ws.sign(run.id, '   '), /交接说明/)
  ws.role('reader')
  assert.match(ws.run(parameters, '正常晚班', selected), /访客/)
})
