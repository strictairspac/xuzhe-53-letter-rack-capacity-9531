import { buildLedger, plan, applyRunToLedger } from '../src/domain/analysis.ts'
import { seedRecords } from '../src/domain/records.ts'
import type { Parameters } from '../src/core/types.ts'

const params: Parameters = { clearance: 8, extra: 0, overflow: '按本区归袋', reserve: 10 }
const borrow: Parameters = { clearance: 14, extra: 8, overflow: '允许标记借位', reserve: 12 }

function show(title: string, result: ReturnType<typeof plan>) {
  console.log('\n=== ' + title + ' ===')
  console.log(result.headline, '|', result.summary)
  for (const a of result.allocations) {
    console.log(`  ${a.batchName} 装${a.placed}/${a.quantity} 留${a.held}${a.reconfirm ? ' [待确认]' : ''}`,
      a.placements.map(p => `${p.pocketName}×${p.quantity}${p.foreign ? '(借)' : ''}${p.stable ? '(稳)' : ''}`).join(' '))
  }
  for (const b of result.baselines) {
    console.log(`  ${b.pocketName}: 已占${b.occupied} 起排${b.baselineLeft} 预计扣${b.projectedUse}(借${b.foreignUse}) 余${b.projectedLeft}`)
  }
}

// 接班首份试排（正常晚班）
let ledger = buildLedger(seedRecords)
const run1 = plan(seedRecords, params, { ledger })
show('试排一：正常晚班（不占袋）', run1)
console.log('试排后台账占用不变:', JSON.stringify(Object.fromEntries(Object.entries(ledger).map(([k, v]) => [k, v.occupied]))))

// 签发：台账扣账
ledger = applyRunToLedger(ledger, run1, 'run-1', new Date().toISOString())
console.log('\n签发一后台账:', JSON.stringify(Object.fromEntries(Object.entries(ledger).map(([k, v]) => [k, v.occupied]))))

// 第二份试排从新余量接着排，并参照试排一
const run2 = plan(seedRecords, params, { ledger, reference: run1.allocations })
show('试排二：接续余量 + 对照试排一', run2)

// 允许借位场景
const run3 = plan(seedRecords, borrow, { ledger, reference: run2.allocations })
show('试排三：允许暂借西柜', run3)

// 签发三，验证借位扣在实际装信的袋
const ledger3 = applyRunToLedger(ledger, run3, 'run-3', new Date().toISOString())
console.log('\n签发三后台账（含借位扣账）:', JSON.stringify(Object.fromEntries(Object.entries(ledger3).map(([k, v]) => [k, v.occupied]))))
