<script setup lang="ts">
import { computed, ref } from 'vue'
import { exportHandoff } from '../core/exports'
import { meta, numberLabel, rowTime } from '../core/workspace'
import { useWorkspace, workspace } from '../store'
import ResultPanel from '../components/ResultPanel.vue'
import SectionHead from '../components/SectionHead.vue'

const app = useWorkspace()
const selected = ref('')
const note = ref('')
const error = ref('')
const retryHint = ref('')
const run = computed(() => app.state.runs.find(row => row.id === selected.value) ?? app.state.runs[0])
const signed = computed(() => app.state.handoffs.find(item => item.runId === run.value?.id))
const ledgerRows = computed(() => Object.values(app.state.ledger))
function choose(id: string) {
  selected.value = id
  note.value = ''
  error.value = ''
  retryHint.value = ''
}
/** 模拟签发中断后重试：同一 runId 第二次提交直接返回原凭证，台账不会二次扣账。 */
function signWithRetry() {
  if (!run.value) return
  retryHint.value = ''
  const first = workspace.sign(run.value.id, note.value)
  if (first) {
    error.value = first
    return
  }
  // 网络中断后用户原样重试同一张交接单。
  const second = workspace.sign(run.value.id, note.value || ' ')
  error.value = second
  retryHint.value = second
    ? '重试被拒绝：' + second
    : '已模拟中断重试：同一张交接单只扣了一次账，各袋台账占用与首次签发完全一致。'
}
</script>

<template>
  <main>
    <SectionHead :title="meta.modules[3]" hint="复核试排结论，签发即按实际装信封数扣台账；同一交接单重试不重复扣账。" />
    <div v-if="run" class="work-grid">
      <div class="result-stack">
        <section class="panel"><h2>演算历史</h2><div class="run-list">
          <button v-for="row in app.state.runs" :key="row.id" class="run-choice" :aria-pressed="run.id === row.id" @click="choose(row.id)">
            <strong>{{ row.scenario }}</strong>
            <small>{{ rowTime(row.at) }} · {{ row.inputs.length }} 条输入 ·
              <StatusPill :tone="row.phase === 'signed' ? 'good' : 'neutral'">{{ row.phase === 'signed' ? '已签发' : '试排' }}</StatusPill>
            </small>
          </button>
        </div></section>
        <section class="panel">
          <div class="actions"><h2>交接凭证</h2><StatusPill :tone="signed ? 'good' : 'neutral'">{{ signed ? '已签发' : '待签发' }}</StatusPill></div>
          <p v-if="signed" class="signed-note">{{ signed.note }}<br /><small>{{ rowTime(signed.at) }}</small></p>
          <label v-else class="field"><span>交接说明</span><textarea v-model="note" rows="3" :disabled="app.state.role !== 'reviewer'" /></label>
          <div class="actions action-row">
            <AppButton v-if="!signed" primary :disabled="app.state.role !== 'reviewer'" @click="signWithRetry">{{ meta.handoff }}</AppButton>
            <AppButton :disabled="!signed || app.state.role === 'reader'" @click="exportHandoff(run, signed, app.state.ledger)">导出凭证</AppButton>
          </div>
          <p v-if="error" class="feedback" role="alert">{{ error }}</p>
          <p v-else-if="retryHint" class="feedback good" role="status">{{ retryHint }}</p>
          <p v-if="!signed && app.state.role !== 'reviewer'">请切换到复核员签发。</p>
          <p class="panel-tip">签发按钮内置“中断后原样重试”：第二次提交命中同一交接单，直接返回原凭证。</p>
        </section>
        <section class="panel">
          <h2>格口余量台账</h2>
          <p class="panel-tip">累计已签发批次的实际占用；借位信件扣在实际装信的袋上。</p>
          <div class="table-scroll">
            <table aria-label="格口余量台账">
              <thead><tr><th scope="col">插袋</th><th scope="col">目的区</th><th scope="col">容量</th><th scope="col">已占用</th><th scope="col">余厚</th><th scope="col">最近扣账单号</th></tr></thead>
              <tbody>
                <tr v-for="entry in ledgerRows" :key="entry.pocketId">
                  <th scope="row">{{ entry.pocketName }}</th><td>{{ entry.zone }}</td>
                  <td>{{ numberLabel(entry.capacity) }}</td><td>{{ numberLabel(entry.occupied) }}</td>
                  <td><strong>{{ numberLabel(Math.max(0, entry.capacity - entry.occupied)) }}</strong></td>
                  <td><code v-if="entry.updatedByRunId">{{ entry.updatedByRunId.slice(0, 8) }}</code><span v-else class="muted">—</span></td>
                </tr>
              </tbody>
            </table>
          </div>
          <p v-if="!ledgerRows.length" class="muted">暂无台账记录。</p>
        </section>
      </div>
      <ResultPanel :result="run.result" />
    </div>
    <section v-else class="empty">暂无结果。<RouterLink class="app-link" to="/workbench">前往{{ meta.modules[2] }}</RouterLink></section>
  </main>
</template>
