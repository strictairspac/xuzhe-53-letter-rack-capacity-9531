import { fields, seedRecords } from '../domain/records'
import { controls } from '../domain/controls'
import { readState, writeState } from './storage'
import { applyRunToLedger, buildLedger, plan } from '../domain/analysis'
import { validateFields } from './validation'
import type { Item, Parameters, Role, Snapshot, State } from './types'

export function createWorkspace() {
  let current: State = readState()
    ?? { items: structuredClone(seedRecords), runs: [], handoffs: [], role: 'operator', ledger: buildLedger(seedRecords), version: 2 }
  const observers = new Set<() => void>()

  function commit(next: State) {
    const error = writeState(next)
    if (!error) {
      current = next
      for (const refresh of observers) refresh()
    }
    return error
  }

  return {
    state: () => current,
    subscribe(refresh: () => void) {
      observers.add(refresh)
      return () => { observers.delete(refresh) }
    },
    role(role: Role) { return commit({ ...current, role }) },
    save(source: Item) {
      if (current.role !== 'operator') return '当前身份仅可查看原始记录。'
      const item = { ...source, name: source.name.trim(), group: source.group.trim(), values: { ...source.values } }
      if (!item.name || !item.group) return '请填写记录名称和分组。'
      const error = validateFields(fields, item.values)
      if (error) return error
      const items = item.id
        ? current.items.map(existing => existing.id === item.id ? item : existing)
        : [...current.items, { ...item, id: crypto.randomUUID() }]
      // 插袋记录变动后重建台账：新袋按“已有占用”接续，已交接过的袋保留实际余厚。
      const ledger = buildLedger(items, current.ledger)
      return commit({ ...current, items, ledger })
    },
    remove(id: string) {
      if (current.role !== 'operator') return '当前身份仅可查看原始记录。'
      const items = current.items.filter(item => item.id !== id)
      const ledger = buildLedger(items, current.ledger)
      return commit({ ...current, items, ledger })
    },
    /** 试排：从上一班台账余量接着排，对照最近一份试排保住原袋投放；试排不占袋。 */
    run(parameters: Parameters, scenario: string, selected: string[]) {
      if (current.role === 'reader') return '访客仅可查看已有结论。'
      const items = current.items.filter(item => selected.includes(item.id))
      if (!items.length) return '请至少选择一条记录。'
      const error = validateFields(controls, parameters)
      if (error) return error
      try {
        const reference = current.runs[0]
        const run: Snapshot = {
          id: crypto.randomUUID(),
          at: new Date().toISOString(),
          scenario,
          parameters: { ...parameters },
          inputs: items.map(item => item.name + ' · ' + item.id),
          phase: 'trial',
          referenceRunId: reference?.id,
          result: plan(items, parameters, { ledger: current.ledger, reference: reference?.result.allocations }),
        }
        return commit({ ...current, runs: [run, ...current.runs] })
      } catch {
        return '演算未完成，请检查当前输入和参数。'
      }
    },
    /**
     * 签发：一次提交里同时落交接凭证和台账扣账。
     * 按 runId 幂等——中断后重试同一张交接单直接返回原凭证，绝不重复扣账。
     */
    sign(runId: string, note: string) {
      if (current.role !== 'reviewer') return '请切换到复核员后签发。'
      if (!note.trim()) return '请填写交接说明。'
      const existing = current.handoffs.find(handoff => handoff.runId === runId)
      if (existing) return ''
      const target = current.runs.find(run => run.id === runId)
      if (!target) return '这份演算记录已经不存在。'
      const at = new Date().toISOString()
      const handoffs = [{ runId, at, note: note.trim() }, ...current.handoffs]
      const runs = current.runs.map(run => run.id === runId ? { ...run, phase: 'signed' as const } : run)
      const ledger = applyRunToLedger(current.ledger, target.result, runId, at)
      return commit({ ...current, handoffs, runs, ledger })
    },
  }
}

export const workspace = createWorkspace()
