import { buildLedger } from '../domain/analysis'
import type { Ledger, State } from './types'

// 由入口（main.ts）注入，避免本模块反向依赖含 Vue 组件树的 workspace 模块。
let prefix = 'xuzhe-53-letter-rack-capacity'
export function configureStorage(storagePrefix: string) {
  prefix = storagePrefix
}
const key = () => prefix + ':workspace:v2'
const legacyKey = () => prefix + ':workspace:v1'

function normalize(data: unknown): State | undefined {
  if (!data || typeof data !== 'object') return
  const raw = data as Partial<State>
  if (!Array.isArray(raw.items) || !Array.isArray(raw.runs) || !Array.isArray(raw.handoffs)) return
  if (!['operator', 'reviewer', 'reader'].includes(raw.role as string)) return
  const role = raw.role as State['role']
  const ledger: Ledger = raw.ledger && typeof raw.ledger === 'object'
    ? raw.ledger as Ledger
    : buildLedger(raw.items)
  return {
    items: raw.items,
    runs: raw.runs.map(run => ({ ...run, phase: run.phase ?? 'trial' })),
    handoffs: raw.handoffs,
    role,
    ledger,
    version: 2,
  }
}

export function readState(): State | undefined {
  try {
    const current = normalize(JSON.parse(localStorage.getItem(key()) ?? 'null'))
    if (current) return current
    // 首次升级：迁移上一版本浏览器状态，台账由插袋“已有占用”接续。
    const legacy = normalize(JSON.parse(localStorage.getItem(legacyKey()) ?? 'null'))
    if (legacy) {
      writeState(legacy)
      localStorage.removeItem(legacyKey())
      return legacy
    }
    return
  } catch {
    return
  }
}

export function writeState(state: State) {
  try {
    localStorage.setItem(key(), JSON.stringify(state))
    return ''
  } catch {
    return '浏览器无法保存本次更改，请释放存储空间后重试，或先导出交接凭证。'
  }
}
