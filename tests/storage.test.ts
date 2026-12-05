import assert from 'node:assert/strict'
import { test, beforeEach } from 'node:test'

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

const { readState } = await import('../src/core/storage.ts')
const { seedRecords } = await import('../src/domain/records.ts')

beforeEach(() => { store.clear() })

test('v1 旧状态自动迁移为 v2，并按插袋已有占用补建台账', () => {
  const legacy = {
    items: seedRecords,
    runs: [],
    handoffs: [],
    role: 'operator',
  }
  store.set('xuzhe-53-letter-rack-capacity:workspace:v1', JSON.stringify(legacy))
  const migrated = readState()
  assert.ok(migrated)
  assert.equal(migrated!.version, 2)
  const pocketCount = seedRecords.filter(item => item.values.kind === '插袋').length
  assert.equal(Object.keys(migrated!.ledger).length, pocketCount)
  // 台账占用取自旧记录的“已有占用”。
  const east = migrated!.ledger['PK-E1']
  assert.equal(east.occupied, 16)
  assert.equal(east.capacity, 100)
  // 旧试排默认补成 trial 阶段。
  assert.equal(store.has('xuzhe-53-letter-rack-capacity:workspace:v1'), false)
  assert.ok(store.has('xuzhe-53-letter-rack-capacity:workspace:v2'))
})

test('损坏的存储返回 undefined，由工作区回退到种子数据', () => {
  store.set('xuzhe-53-letter-rack-capacity:workspace:v2', '{not-json')
  assert.equal(readState(), undefined)
})
