export type InputValue = string | number
export type Field = { key: string; label: string; type: 'number' | 'text' | 'select'; unit?: string; min?: number; max?: number; step?: number; options?: string[] }
export type Item = { id: string; name: string; group: string; values: Record<string, InputValue>; note: string }
export type Scenario = { name: string; description: string; values: Record<string, InputValue> }
export type Tone = 'good' | 'warn' | 'neutral'

/** 格口台账：记录上一班交接后各插袋实际已占用的厚度（含借位放入的信件）。 */
export type LedgerEntry = {
  pocketId: string
  pocketName: string
  zone: string
  /** 袋的物理容量上限（mm）。 */
  capacity: number
  /** 已签发批次实际占用厚度（mm）。 */
  occupied: number
  /** 最近一次扣账来源的交接单号。 */
  updatedByRunId?: string
  updatedAt?: string
}

export type Ledger = Record<string, LedgerEntry>

/** 单个批次在某格口中的一次投放。 */
export type Placement = {
  pocketId: string
  pocketName: string
  zone: string
  /** 本次投放的封数。 */
  quantity: number
  /** 单封厚度（mm）。 */
  each: number
  /** 本次投放实际占用厚度 = quantity × each。 */
  thickness: number
  /** 是否为异区借位投放。 */
  foreign: boolean
  /** 与参照试排相比是否保持了原袋投放（照单装袋）。 */
  stable: boolean
  /** 换袋或由原投放转为留置，需要班长再确认。 */
  reconfirm: boolean
}

/** 一个信件批的配载结论。 */
export type Allocation = {
  batchId: string
  batchName: string
  zone: string
  quantity: number
  /** 实际装入插袋的封数。 */
  placed: number
  /** 未能装袋、转人工留置的封数。 */
  held: number
  /** 整批同袋的批次是否保持了整体投放。 */
  intact: boolean
  split: boolean
  placements: Placement[]
  reconfirm: boolean
}

/** 试排开始时各格口从上一班继承的余厚基线。 */
export type PocketBaseline = {
  pocketId: string
  pocketName: string
  zone: string
  capacity: number
  /** 台账已占用厚度。 */
  occupied: number
  /** 本班参数扣减（留手空间 + 额外占用）。 */
  blocked: number
  /** 试排可用余厚。 */
  baselineLeft: number
  /** 本试排预计再扣厚度。 */
  projectedUse: number
  /** 签发后预计剩余。 */
  projectedLeft: number
  /** 其中异区借位占用的厚度。 */
  foreignUse: number
}

export type Finding = { id: string; title: string; detail: string; value: string; tone: Tone }
export type Metric = { label: string; value: string; detail: string }
export type Mark = { label: string; value: number; limit?: number; group?: string }
export type PlotBlock = { x: number; y: number; width: number; height: number; label?: string; tone?: Tone }
export type PlotPath = { points: [number, number][]; tone?: Tone }
export type PlotLayout = { width: number; height: number; blocks?: PlotBlock[]; paths?: PlotPath[] }
export type Plot = { title: string; unit: string; marks: Mark[]; variant: 'bars' | 'line' | 'range' | 'matrix' | 'stack'; layout?: PlotLayout }
export type Result = {
  headline: string
  summary: string
  metrics: Metric[]
  findings: Finding[]
  plot: Plot
  /** 结构化配载明细，供交接与台账扣账使用。 */
  allocations: Allocation[]
  /** 试排时各格口的余量基线与预计扣厚。 */
  baselines: PocketBaseline[]
}
export type Parameters = Record<string, InputValue>

export type Role = 'operator' | 'reviewer' | 'reader'
/** 试排不占袋；签发后转为已签发，结论同时落入台账。 */
export type RunPhase = 'trial' | 'signed'
export type Snapshot = {
  id: string
  at: string
  scenario: string
  parameters: Parameters
  inputs: string[]
  result: Result
  phase: RunPhase
  /** 本试排对照的上一份试排（用于保住原袋投放）。 */
  referenceRunId?: string
}
export type Handoff = { runId: string; at: string; note: string }
export type State = {
  items: Item[]
  runs: Snapshot[]
  handoffs: Handoff[]
  role: Role
  /** 上一班余量台账，跨班次持久化。 */
  ledger: Ledger
  version: 2
}
