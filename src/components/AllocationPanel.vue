<script setup lang="ts">
import type { Result } from '../core/types'
import { numberLabel } from '../core/workspace'

defineProps<{ result: Result }>()
</script>

<template>
  <section class="panel allocation-panel">
    <h2>配载明细与袋口余量</h2>
    <p class="panel-tip">试排结论不占袋；签发后按“预计扣厚”落到实际装信的袋，借位投放扣在被借的袋上。</p>
    <div class="table-scroll">
      <table aria-label="批次配载明细">
        <thead><tr>
          <th scope="col">信件批</th><th scope="col">目的区</th><th scope="col">投放格口</th>
          <th scope="col">装袋</th><th scope="col">留置</th><th scope="col">状态</th>
        </tr></thead>
        <tbody>
          <tr v-for="allocation in result.allocations" :key="allocation.batchId" :data-reconfirm="allocation.reconfirm">
            <th scope="row">{{ allocation.batchName }}<small v-if="!allocation.split"> · 整批同袋</small></th>
            <td>{{ allocation.zone }}</td>
            <td>
              <span v-for="placement in allocation.placements" :key="placement.pocketId" class="placement-chip"
                :data-foreign="placement.foreign" :data-stable="placement.stable">
                {{ placement.pocketName }} × {{ placement.quantity }}
                <small>{{ numberLabel(placement.thickness) }} mm</small>
              </span>
              <span v-if="!allocation.placements.length" class="muted">未能归袋</span>
            </td>
            <td>{{ allocation.placed }} / {{ allocation.quantity }} 封</td>
            <td>{{ allocation.held }} 封</td>
            <td>
              <StatusPill v-if="allocation.reconfirm" tone="warn">请班长确认</StatusPill>
              <StatusPill v-else-if="allocation.held" tone="warn">转留置</StatusPill>
              <StatusPill v-else tone="good">{{ allocation.split ? '照单装袋' : '整批同行' }}</StatusPill>
            </td>
          </tr>
        </tbody>
      </table>
    </div>
    <h3 class="baseline-title">上一班余量基线（试排不占袋）</h3>
    <div class="table-scroll">
      <table aria-label="格口余量基线">
        <thead><tr>
          <th scope="col">插袋</th><th scope="col">目的区</th><th scope="col">容量</th>
          <th scope="col">台账已占</th><th scope="col">本班留手</th><th scope="col">试排起排余厚</th>
          <th scope="col">预计扣厚</th><th scope="col">其中借位</th><th scope="col">签发后余厚</th>
        </tr></thead>
        <tbody>
          <tr v-for="baseline in result.baselines" :key="baseline.pocketId">
            <th scope="row">{{ baseline.pocketName }}</th>
            <td>{{ baseline.zone }}</td>
            <td>{{ numberLabel(baseline.capacity) }}</td>
            <td>{{ numberLabel(baseline.occupied) }}</td>
            <td>{{ numberLabel(baseline.blocked) }}</td>
            <td>{{ numberLabel(baseline.baselineLeft) }}</td>
            <td>{{ numberLabel(baseline.projectedUse) }}</td>
            <td>{{ numberLabel(baseline.foreignUse) }}</td>
            <td><strong>{{ numberLabel(baseline.projectedLeft) }}</strong></td>
          </tr>
        </tbody>
      </table>
    </div>
  </section>
</template>
