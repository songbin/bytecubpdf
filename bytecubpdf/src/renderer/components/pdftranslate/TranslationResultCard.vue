<template>
  <section v-if="result" class="translation-result" aria-labelledby="translation-result-title">
    <div class="result-heading">
      <span class="result-check" aria-hidden="true">
        <n-icon :size="22"><CheckmarkCircle /></n-icon>
      </span>
      <div class="result-heading-copy">
        <h3 id="translation-result-title" role="status">
          {{ dual ? t('pdfts.main.results.generatedTwo') : t('pdfts.main.results.generatedOne') }}
        </h3>
        <p>{{ dual ? t('pdfts.main.results.readyTwo') : t('pdfts.main.results.readyOne') }}</p>
      </div>
      <span v-if="totalSeconds > 0" class="result-elapsed">
        {{ t('pdfts.main.results.elapsedBefore') }} {{ Math.round(totalSeconds) }} {{ t('pdfts.main.results.elapsedAfter') }}
      </span>
    </div>

    <div class="result-primary-actions" role="group" :aria-label="t('pdfts.main.results.previewActions')">
      <n-button v-if="dual" type="primary" @click="emit('preview', 'dual')">
        <template #icon><n-icon><DocumentTextOutline /></n-icon></template>
        {{ t('pdfts.main.results.previewDual') }}
      </n-button>
      <n-button :type="dual ? 'default' : 'primary'" :secondary="dual" @click="emit('preview', 'mono')">
        <template #icon><n-icon><DocumentTextOutline /></n-icon></template>
        {{ t('pdfts.main.results.previewMono') }}
      </n-button>
    </div>

    <div class="result-artifacts">
      <div v-if="dual" class="artifact-row" data-artifact="dual">
        <span class="artifact-kind">{{ t('pdfts.main.preview.kinds.dual') }}</span>
        <span class="artifact-description">
          {{ t('pdfts.main.results.dualDescription') }}
          <span class="artifact-filename" :title="dual.fileName">{{ dual.fileName }}</span>
        </span>
      </div>
      <div class="artifact-row" data-artifact="mono">
        <span class="artifact-kind">{{ t('pdfts.main.preview.kinds.mono') }}</span>
        <span class="artifact-description">
          {{ t('pdfts.main.results.monoDescription') }}
          <span class="artifact-filename" :title="result.mono.fileName">{{ result.mono.fileName }}</span>
        </span>
      </div>
      <p v-if="result.dualMissing" class="result-warning">
        <n-icon :size="16"><AlertCircleOutline /></n-icon>
        {{ t('pdfts.main.results.dualMissing') }}
      </p>
    </div>

    <div class="result-history">
      <template v-if="historySave === 'saving'">
        <n-spin :size="14" />
        <span>{{ t('pdfts.main.results.historySaving') }}</span>
      </template>
      <template v-else-if="historySave === 'saved'">
        <span class="history-status-copy">
          <n-icon :size="16"><CheckmarkCircleOutline /></n-icon>
          <span>{{ t('pdfts.main.results.historySavedHint') }}</span>
        </span>
        <n-button text type="primary" @click="emit('history')">
          {{ t('pdfts.main.results.viewHistory') }}
        </n-button>
      </template>
      <template v-else-if="historySave === 'failed'">
        <span class="history-status-copy is-warning">
          <n-icon :size="16"><AlertCircleOutline /></n-icon>
          <span>{{ t('pdfts.main.results.historySaveFailed') }}</span>
        </span>
        <n-button text type="warning" @click="emit('retry-save')">
          {{ t('pdfts.main.results.retrySave') }}
        </n-button>
      </template>
    </div>
  </section>
</template>

<script lang="ts" setup>
import { computed } from 'vue'
import { useI18n } from 'vue-i18n'
import { NButton, NIcon, NSpin } from 'naive-ui'
import { AlertCircleOutline, CheckmarkCircleOutline, DocumentTextOutline } from '@vicons/ionicons5'
import { CheckmarkCircle } from '@vicons/ionicons5'
import type { HistorySaveState, TranslationOutput } from '@/shared/pdfTranslateResult'

defineOptions({ name: 'TranslationResultCard' })

const props = withDefaults(defineProps<{
  result: TranslationOutput | null
  historySave: HistorySaveState
  totalSeconds?: number
}>(), { totalSeconds: 0 })

const emit = defineEmits<{
  (event: 'preview', kind: 'mono' | 'dual'): void
  (event: 'history'): void
  (event: 'retry-save'): void
}>()

const { t } = useI18n()
const dual = computed(() => props.result?.dual ?? null)
</script>

<style scoped>
.translation-result {
  width: 100%;
  box-sizing: border-box;
  border: 1px solid #b7dfc5;
  border-radius: 10px;
  background: #f5fbf7;
  padding: 14px 16px;
  color: #25332b;
  display: flex;
  flex-direction: column;
  gap: 10px;
}

.result-heading {
  display: flex;
  align-items: flex-start;
  gap: 9px;
  text-align: left;
}

.result-check {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 28px;
  height: 28px;
  flex: 0 0 28px;
  border-radius: 50%;
  color: #18a058;
  background: #dff3e7;
}

.result-heading-copy {
  min-width: 0;
  flex: 1;
}

.result-heading-copy h3 {
  margin: 0;
  font-size: 16px;
  line-height: 24px;
  font-weight: 600;
  color: #183c2a;
}

.result-heading-copy p {
  margin: 1px 0 0;
  font-size: 13px;
  line-height: 20px;
  color: #53675b;
}

.result-elapsed {
  flex-shrink: 0;
  padding-top: 3px;
  color: #63786c;
  font-size: 12px;
  line-height: 20px;
  white-space: nowrap;
}

.result-primary-actions {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
  padding-left: 37px;
}

.result-primary-actions :deep(.n-button) {
  font-weight: 500;
}

.result-artifacts {
  display: flex;
  flex-direction: column;
  gap: 6px;
  margin-left: 37px;
  padding: 9px 11px;
  border-radius: 6px;
  background: rgba(255, 255, 255, 0.78);
  border: 1px solid #e2efe6;
  text-align: left;
}

.artifact-row {
  display: flex;
  align-items: baseline;
  gap: 8px;
  min-width: 0;
  font-size: 12px;
  line-height: 18px;
}

.artifact-kind {
  flex-shrink: 0;
  font-weight: 600;
  color: #24533d;
}

.artifact-description {
  min-width: 0;
  flex: 1;
  color: #52665a;
}

.artifact-filename {
  display: inline-block;
  margin-left: 5px;
  max-width: 100%;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  vertical-align: bottom;
  color: #708276;
  font-size: 11px;
}

.result-warning {
  margin: 2px 0 0;
  display: flex;
  align-items: center;
  gap: 5px;
  font-size: 12px;
  line-height: 19px;
  color: #9b6510;
}

.result-history {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 8px;
  margin-left: 37px;
  min-height: 25px;
  color: #5b7162;
  font-size: 12px;
  line-height: 20px;
  text-align: left;
}

.history-status-copy {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  color: #486655;
}

.history-status-copy.is-warning {
  color: #9b6510;
}

.result-history :deep(.n-button) {
  padding-left: 4px;
  padding-right: 4px;
}

@media (prefers-reduced-motion: reduce) {
  * {
    scroll-behavior: auto;
  }
}
</style>
