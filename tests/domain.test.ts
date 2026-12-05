import assert from 'node:assert/strict'
import { test } from 'node:test'
import { applyRunToLedger, buildLedger, plan } from '../src/domain/analysis.ts'
import type { Item, Ledger, Parameters } from '../src/core/types.ts'

const params: Parameters = { clearance: 8, extra: 0, overflow: '按本区归袋', reserve: 10 }
const borrowParams: Parameters = { clearance: 8, extra: 0, overflow: '允许标记借位', reserve: 10 }

function pocket(id: string, zone: string, thickness: number, occupied = 0): Item {
  return { id, name: id + '袋', group: '插袋', values: { kind: '插袋', zone, quantity: 0, thickness, occupied, priority: 0, split: '整批同袋' }, note: '' }
}
function batch(id: string, zone: string, quantity: number, thickness: number, split: '允许拆分' | '整批同袋' = '允许拆分', priority = 5): Item {
  return { id, name: id + '批', group: '信件批', values: { kind: '信件批', zone, quantity, thickness, occupied: 0, priority, split }, note: '' }
}
const byId = <T extends { pocketId?: string; batchId?: string }>(rows: T[], id: string) =>
  rows.find(row => (row.pocketId ?? row.batchId) === id)!

test('试排从上一班台账余量接着排，而不是只看记录里的已有占用', () => {
  const items = [pocket('P1', '中街', 100, 16), batch('B1', '中街', 5, 10)]
  // 台账显示上一班已实际占用 50mm（记录里的 16mm 已被交接数据取代）。
  const ledger: Ledger = { P1: { pocketId: 'P1', pocketName: 'P1袋', zone: '中街', capacity: 100, occupied: 50 } }
  const result = plan(items, params, { ledger })
  const baseline = byId(result.baselines, 'P1')
  // 100 - 50(台账) - 8(留手) = 42mm 起排余厚，5 封 × 10mm 只能放 4 封。
  assert.equal(baseline.baselineLeft, 42)
  assert.equal(byId(result.allocations, 'B1').placed, 4)
  assert.equal(byId(result.allocations, 'B1').held, 1)
})

test('试排不占袋：连续两次试排看到的起排余厚不变', () => {
  const items = [pocket('P1', '中街', 100), batch('B1', '中街', 3, 10)]
  const ledger = buildLedger(items)
  const first = plan(items, params, { ledger })
  const second = plan(items, params, { ledger })
  assert.equal(byId(first.baselines, 'P1').baselineLeft, byId(second.baselines, 'P1').baselineLeft)
  assert.equal(ledger.P1.occupied, 0)
  // 试排结论只记录预计扣厚。
  assert.equal(byId(first.baselines, 'P1').projectedUse, 30)
  assert.equal(byId(first.baselines, 'P1').projectedLeft, 62)
})

test('签发才扣本批封数，且按实际装信封数扣厚', () => {
  const items = [pocket('P1', '中街', 100), batch('B1', '中街', 3, 10)]
  const ledger = buildLedger(items)
  const result = plan(items, params, { ledger })
  const next = applyRunToLedger(ledger, result, 'run-1', '2026-12-05T10:00:00Z')
  assert.equal(next.P1.occupied, 30)
  assert.equal(next.P1.updatedByRunId, 'run-1')
  // 只扣实际装袋的部分：2 封装得下、第 3 封超限时只扣 2 封的厚度。
  const tight = [pocket('P2', '中街', 40), batch('B2', '中街', 3, 12)]
  const tightLedger = buildLedger(tight)
  const tightResult = plan(tight, params, { ledger: tightLedger })
  const tightNext = applyRunToLedger(tightLedger, tightResult, 'run-2', '2026-12-05T10:05:00Z')
  assert.equal(byId(tightResult.allocations, 'B2').placed, 2)
  assert.equal(tightNext.P2.occupied, 24)
})

test('借位按实际装信的袋扣余厚，并遵守预留厚度', () => {
  const items = [
    pocket('PM', '中街', 60),
    pocket('PW', '西院', 100),
    batch('BM', '中街', 6, 10), // 中街本袋：60-8=52，只能放 5 封
  ]
  const ledger = buildLedger(items)
  const result = plan(items, borrowParams, { ledger })
  const allocation = byId(result.allocations, 'BM')
  assert.equal(allocation.placed, 6)
  const foreign = allocation.placements.find(p => p.foreign)!
  assert.equal(foreign.pocketId, 'PW')
  assert.equal(foreign.quantity, 1)
  const next = applyRunToLedger(ledger, result, 'run-b', '2026-12-05T10:10:00Z')
  assert.equal(next.PM.occupied, 50)
  assert.equal(next.PW.occupied, 10) // 借位扣在西院袋上
  // 西院留不出 reserve=10mm 时不许借：西院 30-8-10=12mm，不足一封 10mm 的判定后无可用格口。
  const blocked = [pocket('PM2', '中街', 50), pocket('PW2', '西院', 25), batch('BM2', '中街', 6, 10)]
  const blockedResult = plan(blocked, borrowParams, { ledger: buildLedger(blocked) })
  const blockedAllocation = byId(blockedResult.allocations, 'BM2')
  // 中街 50-8=42 放 4 封；西院可用 25-8-10=7mm 装不下一封，第 5、6 封留置。
  assert.equal(blockedAllocation.placed, 4)
  assert.equal(blockedAllocation.held, 2)
})

test('两份试排同时提交：原袋能照单装袋的信保持不动（stable）', () => {
  const items = [
    pocket('M1', '中街', 120), pocket('M2', '中街', 120),
    batch('B1', '中街', 4, 10, '允许拆分', 9),
    batch('B2', '中街', 4, 10, '允许拆分', 8),
  ]
  const ledger = buildLedger(items)
  const first = plan(items, params, { ledger })
  const firstHome = byId(first.allocations, 'B1').placements[0].pocketId
  // 第二份试排把第一批作为参照；即便规则平票，原袋投放也必须保住。
  const second = plan(items, params, { ledger, reference: first.allocations })
  const secondB1 = byId(second.allocations, 'B1')
  assert.equal(secondB1.placements[0].pocketId, firstHome)
  assert.equal(secondB1.placements.every(p => p.stable), true)
  assert.equal(secondB1.reconfirm, false)
})

test('换袋或转留置的部分标记 reconfirm，交班长再确认', () => {
  const items = [
    pocket('M1', '中街', 120),
    batch('B1', '中街', 4, 10),
  ]
  const ledger = buildLedger(items)
  const first = plan(items, params, { ledger })
  assert.equal(byId(first.allocations, 'B1').placed, 4)
  // 台账被上一班签发占用后，M1 起排余厚只够 2 封 → 与参照试排不同，需确认。
  const shrunkLedger: Ledger = { M1: { pocketId: 'M1', pocketName: 'M1袋', zone: '中街', capacity: 120, occupied: 90 } }
  const second = plan(items, params, { ledger: shrunkLedger, reference: first.allocations })
  const allocation = byId(second.allocations, 'B1')
  assert.equal(allocation.held, 2)
  assert.equal(allocation.reconfirm, true)
  assert.ok(second.summary.includes('班长再确认'))
})

test('可拆批跨袋投放时，第二份试排整组保住参照的两个原袋', () => {
  const items = [
    pocket('M1', '中街', 60), pocket('M2', '中街', 60), pocket('M3', '中街', 200),
    batch('B1', '中街', 8, 10, '允许拆分', 9),
  ]
  const ledger = buildLedger(items)
  const first = plan(items, params, { ledger })
  const homes = first.allocations[0].placements.map(p => p.pocketId).sort()
  assert.ok(homes.length >= 1)
  // 第二份试排即便存在更空的 M3，也必须沿用参照的原袋组合。
  const second = plan(items, params, { ledger, reference: first.allocations })
  const allocation = byId(second.allocations, 'B1')
  assert.deepEqual(allocation.placements.map(p => p.pocketId).sort(), homes)
  assert.equal(allocation.placements.every(p => p.stable), true)
  assert.equal(allocation.reconfirm, false)
  assert.equal(allocation.held, 0)
})

test('参照中的借位投放在余量不变时整组保住，不重复提示确认', () => {
  const items = [
    pocket('PM', '中街', 60),
    pocket('PW', '西院', 100),
    batch('BM', '中街', 6, 10),
  ]
  const ledger = buildLedger(items)
  const first = plan(items, borrowParams, { ledger })
  const firstAllocation = byId(first.allocations, 'BM')
  assert.equal(firstAllocation.placements.some(p => p.foreign), true)
  const second = plan(items, borrowParams, { ledger, reference: first.allocations })
  const secondAllocation = byId(second.allocations, 'BM')
  assert.equal(secondAllocation.reconfirm, false)
  assert.deepEqual(
    secondAllocation.placements.map(p => [p.pocketId, p.quantity]),
    firstAllocation.placements.map(p => [p.pocketId, p.quantity]),
  )
  assert.equal(secondAllocation.placements.every(p => p.stable), true)
})

test('参照试排中整批留置的批次，本次仍留置时同样标记请班长确认', () => {
  const items = [pocket('M1', '中街', 30), batch('B1', '中街', 5, 10, '整批同袋')]
  const ledger = buildLedger(items)
  // 30 - 8 = 22mm，整批 50mm 装不下，首份试排整批留置。
  const first = plan(items, params, { ledger })
  assert.equal(byId(first.allocations, 'B1').held, 5)
  assert.equal(byId(first.allocations, 'B1').reconfirm, false) // 首份无参照，不提示
  // 第二份试排余量未改善，结论相同，但因为参照里出现过该批，仍要班长复看。
  const second = plan(items, params, { ledger, reference: first.allocations })
  const allocation = byId(second.allocations, 'B1')
  assert.equal(allocation.held, 5)
  assert.equal(allocation.reconfirm, true)
})

test('整批同袋的信必须一起走，装不下时整批留置而不是拆投', () => {
  const items = [
    pocket('M1', '中街', 50), pocket('M2', '中街', 200),
    batch('B1', '中街', 6, 10, '整批同袋'),
  ]
  const result = plan(items, params, { ledger: buildLedger(items) })
  const allocation = byId(result.allocations, 'B1')
  assert.equal(allocation.placed, 6)
  assert.equal(allocation.placements.length, 1) // 整体进一个袋
  assert.equal(allocation.intact, true)
  // 两个袋都装不下整批时，不允许拆。
  const noFit = [pocket('N1', '中街', 50), batch('B2', '中街', 6, 10, '整批同袋')]
  const noFitResult = plan(noFit, params, { ledger: buildLedger(noFit) })
  const blocked = byId(noFitResult.allocations, 'B2')
  assert.equal(blocked.placed, 0)
  assert.equal(blocked.held, 6)
  assert.equal(blocked.placements.length, 0)
})

test('同一张交接单重试不重复扣账（幂等由 runId 保证，引擎重复套用只模拟一次调用语义）', () => {
  const items = [pocket('P1', '中街', 100), batch('B1', '中街', 3, 10)]
  const ledger = buildLedger(items)
  const result = plan(items, params, { ledger })
  const once = applyRunToLedger(ledger, result, 'run-x', '2026-12-05T11:00:00Z')
  // 状态层在第二次 sign 时直接返回原凭证、不再调用扣账；这里验证一次扣账的数值正确，
  // 幂等分支由 state 层测试覆盖。
  assert.equal(once.P1.occupied, 30)
  assert.equal(once.P1.updatedByRunId, 'run-x')
})

test('台账容量上限不会被扣穿', () => {
  const items = [pocket('P1', '中街', 25), batch('B1', '中街', 3, 10)]
  const ledger = buildLedger(items)
  const result = plan(items, params, { ledger }) // 只放 1 封（25-8=17）
  const next = applyRunToLedger(ledger, result, 'run-c', '2026-12-05T11:05:00Z')
  assert.equal(next.P1.occupied, 10)
  assert.ok(next.P1.occupied <= next.P1.capacity)
})
