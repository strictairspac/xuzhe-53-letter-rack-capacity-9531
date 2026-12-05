import type { Handoff, Ledger, Snapshot } from './types'
import { meta } from './workspace'

export function exportHandoff(run: Snapshot, handoff?: Handoff, ledger?: Ledger) {
  const payload = {
    workspace: meta.title,
    run: {
      id: run.id,
      at: run.at,
      phase: run.phase,
      scenario: run.scenario,
      referenceRunId: run.referenceRunId ?? null,
      parameters: run.parameters,
      inputs: run.inputs,
      allocations: run.result.allocations,
      baselines: run.result.baselines,
    },
    handoff: handoff ?? null,
    ledger: ledger ?? null,
  }
  const text = JSON.stringify(payload, null, 2)
  const url = URL.createObjectURL(new Blob([text], { type: 'application/json;charset=utf-8' }))
  const anchor = Object.assign(document.createElement('a'), {
    href: url,
    download: meta.slug + '-' + run.id.slice(0, 8) + '.json',
  })
  document.body.append(anchor)
  anchor.click()
  anchor.remove()
  setTimeout(() => URL.revokeObjectURL(url), 1000)
}
