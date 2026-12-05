import type {
  Allocation, Item, Ledger, Parameters, Placement, PocketBaseline, Result,
} from '../core/types'

type Slot = {
  item: Item
  capacity: number
  blocked: number
  /** 试排开始时从上一班台账继承的可用余厚。 */
  startLeft: number
  left: number
  projectedUse: number
  foreignUse: number
}

export function positive(value: unknown) {
  const numeric = Number(value)
  return Number.isFinite(numeric) ? Math.max(0, numeric) : 0
}

const fraction = (value: number) => Number(value.toFixed(1))

/** 由当前登记的插袋初始化台账：已占用厚度取自记录里的“已有占用”。 */
export function buildLedger(items: Item[], previous: Ledger = {}): Ledger {
  const ledger: Ledger = {}
  for (const item of items.filter(entry => entry.values.kind === '插袋')) {
    const earlier = previous[item.id]
    const capacity = positive(item.values.thickness)
    const occupied = earlier
      ? earlier.occupied
      : positive(item.values.occupied)
    ledger[item.id] = {
      pocketId: item.id,
      pocketName: item.name,
      zone: String(item.values.zone ?? ''),
      capacity,
      occupied: Math.min(occupied, capacity),
      updatedByRunId: earlier?.updatedByRunId,
      updatedAt: earlier?.updatedAt,
    }
  }
  return ledger
}

export type PlanningOptions = {
  ledger: Ledger
  /** 参照试排的配载明细，用于保住原来能照单装袋的信；首次试排为空。 */
  reference?: Allocation[]
}

type ReferencePlacement = { pocketId: string; quantity: number }

function referenceMap(reference: Allocation[] | undefined) {
  const map = new Map<string, ReferencePlacement[]>()
  // 遍历全部批次（含整批留置、placements 为空的批次），
  // 这样本次仍留置时也能识别出“与参照一致但需要班长复看”的结论。
  for (const allocation of reference ?? []) {
    map.set(allocation.batchId, allocation.placements.map(placement => ({
      pocketId: placement.pocketId,
      quantity: placement.quantity,
    })))
  }
  return map
}

/**
 * 试排配载：
 * - 以上一班台账余厚为基线，试排本身不写台账；
 * - 优先试投本区，先选单次可放最多封数的格口，再以最少剩厚打破平局；
 * - 参照上一份试排时，原袋仍能照单装袋的投放保持不动；
 * - 整批同袋不可拆开；换袋或转留置的部分标记 reconfirm 交班长确认。
 */
export function plan(items: Item[], parameters: Parameters, options: PlanningOptions): Result {
  const clearance = positive(parameters.clearance)
  const extra = positive(parameters.extra)
  const reserve = positive(parameters.reserve)
  const borrowing = parameters.overflow === '允许标记借位'
  const reference = referenceMap(options.reference)

  const slots: Slot[] = items.filter(item => item.values.kind === '插袋').map(item => {
    const capacity = positive(item.values.thickness)
    const entry = options.ledger[item.id]
    const occupied = entry ? entry.occupied : positive(item.values.occupied)
    const blocked = clearance + extra
    const baselineLeft = Math.max(0, capacity - occupied - blocked)
    return { item, capacity, blocked, startLeft: baselineLeft, left: baselineLeft, projectedUse: 0, foreignUse: 0 }
  })

  const batches = items.filter(item => item.values.kind === '信件批')
    .sort((a, b) => positive(b.values.priority) - positive(a.values.priority) || a.id.localeCompare(b.id))

  const allocations: Allocation[] = []
  let held = 0
  let delivered = 0
  let borrowed = 0
  let reconfirmCount = 0

  for (const item of batches) {
    const quantity = Math.floor(positive(item.values.quantity))
    const each = positive(item.values.thickness)
    const split = item.values.split === '允许拆分'
    const referenced = reference.has(item.id)
    const wanted = reference.get(item.id) ?? []
    let remaining = quantity
    const placements: Placement[] = []
    const usedSlots = new Set<Slot>()

    /** 整组验证参照试排：原袋、原封数在当前余量下仍可行时，整批照单装袋。 */
    function tryReference(): boolean {
      if (!wanted.length || each <= 0) return false
      const trialLeft = new Map<Slot, number>()
      const trial = new Set<Slot>()
      let referencedQuantity = 0
      for (const goal of wanted) {
        const slot = slots.find(candidate => candidate.item.id === goal.pocketId)
        if (!slot || trial.has(slot)) return false
        const foreign = item.values.zone !== slot.item.values.zone
        if (foreign && !borrowing) return false
        if (!split && goal.quantity !== quantity) return false
        const usable = slot.left - (foreign ? reserve : 0)
        if (goal.quantity > Math.floor((usable + 1e-8) / each)) return false
        trialLeft.set(slot, slot.left - goal.quantity * each)
        trial.add(slot)
        referencedQuantity += goal.quantity
      }
      // 参照只覆盖了部分封数时（历史留置），未覆盖部分仍走贪心，本批整体仍需确认。
      if (referencedQuantity > quantity) return false
      for (const [slot, left] of trialLeft) slot.left = Math.max(0, left)
      for (const slot of trial) {
        usedSlots.add(slot)
        const foreign = item.values.zone !== slot.item.values.zone
        const goal = wanted.find(entry => entry.pocketId === slot.item.id)
        if (!goal) continue
        const thickness = goal.quantity * each
        slot.projectedUse += thickness
        if (foreign) slot.foreignUse += thickness
        if (foreign) borrowed += goal.quantity
        placements.push({
          pocketId: slot.item.id,
          pocketName: slot.item.name,
          zone: String(slot.item.values.zone ?? ''),
          quantity: goal.quantity,
          each,
          thickness,
          foreign,
          stable: referencedQuantity === quantity,
          reconfirm: referencedQuantity !== quantity,
        })
        remaining -= goal.quantity
      }
      return referencedQuantity === quantity
    }

    const fullyStable = tryReference()

    const canTake = (slot: Slot) => {
      const foreign = item.values.zone !== slot.item.values.zone
      if (usedSlots.has(slot) || (foreign && !borrowing)) return { take: 0, foreign }
      const usable = slot.left - (foreign ? reserve : 0)
      const take = Math.min(remaining, Math.max(0, Math.floor((usable + 1e-8) / each)))
      if (!take || (!split && take < remaining)) return { take: 0, foreign }
      return { take, foreign }
    }

    // 参照无法整组照排时，回退到本区优先、最多封数、最少剩厚的贪心，并全部标记待确认。
    while (!fullyStable && each > 0 && remaining > 0) {
      type Option = { slot: Slot; foreign: boolean; take: number; residue: number }
      const options: Option[] = []
      for (const slot of slots) {
        const { take, foreign } = canTake(slot)
        if (!take) continue
        const usable = slot.left - (foreign ? reserve : 0)
        options.push({ slot, foreign, take, residue: usable - take * each })
      }
      options.sort((a, b) =>
        Number(a.foreign) - Number(b.foreign)
        || b.take - a.take
        || a.residue - b.residue
        || a.slot.item.id.localeCompare(b.slot.item.id))
      const option = options[0]
      if (!option) break
      const { slot, foreign, take } = option
      const thickness = take * each
      slot.left = Math.max(0, slot.left - thickness)
      slot.projectedUse += thickness
      if (foreign) slot.foreignUse += thickness
      usedSlots.add(slot)
      remaining -= take
      if (foreign) borrowed += take
      placements.push({
        pocketId: slot.item.id,
        pocketName: slot.item.name,
        zone: String(slot.item.values.zone ?? ''),
        quantity: take,
        each,
        thickness,
        foreign,
        stable: false,
        reconfirm: true,
      })
    }

    const placed = quantity - remaining
    // 参照试排里出现过的批次，只要本次没有整组照原袋照单装袋（含参照中本就留置的情形），
    // 都需要班长再确认换袋或转留置的结论。
    const reconfirm = referenced && !fullyStable
    if (reconfirm) reconfirmCount += 1
    held += remaining
    delivered += placed
    allocations.push({
      batchId: item.id,
      batchName: item.name,
      zone: String(item.values.zone ?? ''),
      quantity,
      placed,
      held: remaining,
      intact: split || (remaining === 0 && placements.length === 1),
      split,
      placements,
      reconfirm,
    })
  }

  const findings: Result['findings'] = allocations.map(allocation => ({
    id: allocation.batchId,
    title: allocation.batchName,
    detail: allocation.held
      ? `${describePlacements(allocation)} · ${allocation.held} 封回台复点（转留置）`
      : describePlacements(allocation) || '未能分配格口',
    value: `${allocation.placed}/${allocation.quantity} 封`,
    tone: allocation.reconfirm ? 'warn' : allocation.held ? 'warn' : 'good',
  }))
  for (const slot of slots) {
    const entry = options.ledger[slot.item.id]
    const occupied = entry ? entry.occupied : positive(slot.item.values.occupied)
    if (occupied + slot.blocked > slot.capacity) {
      findings.push({ id: slot.item.id, title: slot.item.name, detail: '上一班余量与本班留手空间已超出格口容量。', value: '暂停投放', tone: 'warn' })
    }
  }

  const baselines: PocketBaseline[] = slots.map(slot => {
    const entry = options.ledger[slot.item.id]
    const occupied = entry ? entry.occupied : positive(slot.item.values.occupied)
    return {
      pocketId: slot.item.id,
      pocketName: slot.item.name,
      zone: String(slot.item.values.zone ?? ''),
      capacity: slot.capacity,
      occupied,
      blocked: slot.blocked,
      baselineLeft: fraction(slot.startLeft),
      projectedUse: fraction(slot.projectedUse),
      projectedLeft: fraction(slot.startLeft - slot.projectedUse),
      foreignUse: fraction(slot.foreignUse),
    }
  })

  return {
    headline: !batches.length ? '待录入信件批次'
      : !slots.length ? '待登记目的区插袋'
        : held ? `${held} 封需留置` : '本班信件均已归袋',
    summary: `试排不占袋：各袋从上一班台账余量起排，扣 ${clearance} mm 留手空间和 ${extra} mm 额外占用。`
      + `${borrowing ? `借位须余 ${reserve} mm，签发时按实际装信的袋扣厚。` : '仅配对目的区插袋。'}`
      + (reconfirmCount ? ` ${reconfirmCount} 批与上一份试排不同，需班长再确认。` : ''),
    metrics: [
      { label: '已归袋', value: `${delivered} 封`, detail: '试排结论，签发后才扣本批封数' },
      { label: '异区借位', value: `${borrowed} 封`, detail: '按实际装信的袋扣余厚并贴原区便签' },
      { label: '待班长确认', value: `${reconfirmCount} 批`, detail: '换袋或转留置的批次' },
      { label: '全柜试排余厚', value: `${fraction(slots.reduce((sum, slot) => sum + (slot.startLeft - slot.projectedUse), 0))} mm`, detail: '上一班余量减去本试排预计扣厚' },
    ],
    findings,
    allocations,
    baselines,
    plot: {
      title: '插袋余量基线与试排预计扣厚', unit: 'mm', variant: 'bars',
      marks: slots.map(slot => ({
        label: slot.item.name,
        value: fraction(slot.startLeft - slot.projectedUse),
        limit: slot.capacity,
        group: String(slot.item.values.zone),
      })),
    },
  }
}

function describePlacements(allocation: Allocation) {
  if (!allocation.placements.length) return '未能分配格口'
  return allocation.placements
    .map(placement => `${placement.pocketName} × ${placement.quantity}${placement.foreign ? '（借位）' : ''}${placement.reconfirm ? '（换袋待确认）' : ''}`)
    .join('、')
}

/**
 * 签发扣账：按实际装信封数把厚度落到对应格口台账。
 * 借位投放同样扣在实际装信的袋上。幂等由调用方按 runId 保证。
 */
export function applyRunToLedger(ledger: Ledger, result: Result, runId: string, at: string): Ledger {
  const next: Ledger = {}
  for (const [id, entry] of Object.entries(ledger)) next[id] = { ...entry }
  for (const placement of result.allocations.flatMap(allocation => allocation.placements)) {
    const entry = next[placement.pocketId] ?? {
      pocketId: placement.pocketId,
      pocketName: placement.pocketName,
      zone: placement.zone,
      capacity: Number.POSITIVE_INFINITY,
      occupied: 0,
    }
    entry.occupied = Math.min(entry.capacity, entry.occupied + placement.thickness)
    entry.updatedByRunId = runId
    entry.updatedAt = at
    next[placement.pocketId] = entry
  }
  return next
}
