<script setup lang="ts">
import { computed, ref } from 'vue'
import { meta, numberLabel, rowTime } from '../core/workspace'
import { controls, scenarios } from '../domain/controls'
import { useWorkspace, workspace } from '../store'
import FieldInput from '../components/FieldInput.vue'
import ResultPanel from '../components/ResultPanel.vue'
import ScenarioPicker from '../components/ScenarioPicker.vue'
import SectionHead from '../components/SectionHead.vue'

const app = useWorkspace()
const scenarioIndex = ref(0)
const values = ref({ ...scenarios[0].values })
const excluded = ref<string[]>([])
const error = ref('')
const run = computed(() => app.state.runs[0])
const referenceRun = computed(() => app.state.runs.find(row => row.id === run.value?.referenceRunId))
const ledgerTotal = computed(() => Object.values(app.state.ledger).reduce((sum, entry) => sum + Math.max(0, entry.capacity - entry.occupied), 0))
function choose(index: number) {
  scenarioIndex.value = index
  values.value = { ...scenarios[index].values }
  error.value = ''
}
function toggle(id: string) {
  excluded.value = excluded.value.includes(id) ? excluded.value.filter(value => value !== id) : [...excluded.value, id]
}
function submit() {
  const selected = app.state.items.filter(item => !excluded.value.includes(item.id)).map(item => item.id)
  error.value = workspace.run(values.value, scenarios[scenarioIndex.value].name, selected)
}
</script>

<template>
  <main>
    <SectionHead :title="meta.modules[2]" hint="从上一班台账余量接着排；试排不占袋，签发才扣本批封数。" />
    <div class="work-grid">
      <form class="panel" novalidate @submit.prevent="submit">
        <h2>演算方案</h2><ScenarioPicker :active="scenarioIndex" @choose="choose" />
        <div class="form-grid compact">
          <FieldInput v-for="field in controls" :key="field.key" :field="field" :value="values[field.key] ?? ''"
            @change="values[field.key] = $event" />
        </div>
        <div class="ledger-note">
          <span>上一班交接余量：全柜可用 <strong>{{ numberLabel(ledgerTotal) }} mm</strong>（共 {{ Object.keys(app.state.ledger).length }} 个插袋）</span>
          <span v-if="referenceRun">本试排将对照 {{ rowTime(referenceRun.at) }} 的试排，保住原袋可照单装袋的信。</span>
          <span v-else>当前为接班后首份试排，直接按台账余量起排。</span>
          <code>试排只出结论不扣账；签发时按实际装信的袋扣余厚。</code>
        </div>
        <fieldset class="checklist"><legend>输入记录</legend>
          <label v-for="item in app.state.items" :key="item.id"><input type="checkbox" :checked="!excluded.includes(item.id)" @change="toggle(item.id)" />{{ item.name }}</label>
        </fieldset>
        <div class="actions"><AppButton primary type="submit" :disabled="app.state.role === 'reader'">{{ meta.action }}</AppButton>
          <RouterLink v-if="run" class="app-link" to="/handoff">转到{{ meta.modules[3] }}</RouterLink>
        </div>
        <p v-if="error" class="feedback" role="alert">{{ error }}</p>
      </form>
      <ResultPanel v-if="run" :result="run.result" />
      <section v-else class="panel"><h2>等待演算</h2><p>{{ meta.method }}</p></section>
    </div>
  </main>
</template>
