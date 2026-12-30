<template>
  <n-modal
    :show="show"
    :mask-closable="false"
    :close-on-esc="true"
    @update:show="handleVisibility"
  >
    <section class="duplicate-dialog" role="dialog" aria-modal="true" aria-labelledby="duplicate-dialog-title">
      <header class="duplicate-header">
        <div class="duplicate-heading">
          <h2 id="duplicate-dialog-title">{{ t('pdfts.history.duplicate.title') }}</h2>
          <p>{{ t('pdfts.history.duplicate.intro') }} {{ rows.length }} 条；查看为只读预览，不会启动新的翻译。</p>
        </div>
        <n-button quaternary circle :aria-label="t('pdfts.history.duplicate.cancel')" :title="t('pdfts.history.duplicate.cancel')" @click="cancel">
          <template #icon><n-icon :size="20"><CloseOutline /></n-icon></template>
        </n-button>
      </header>
      <n-data-table
        class="duplicate-table"
        size="small"
        :columns="columns"
        :data="rows"
        :row-key="rowKey"
        :max-height="320"
        :scroll-x="880"
        virtual-scroll
      />
      <footer class="duplicate-footer">
        <span class="duplicate-note">继续翻译将使用当前页面设置生成新版本，不会覆盖以上记录。</span>
        <n-flex :size="8">
          <n-button :disabled="confirming" @click="cancel">{{ t('pdfts.history.duplicate.cancel') }}</n-button>
          <n-button type="warning" :loading="confirming" @click="confirm">{{ t('pdfts.history.duplicate.confirm') }}</n-button>
        </n-flex>
      </footer>
    </section>
  </n-modal>
</template>

<script lang="ts" setup>
import { computed, h } from 'vue'
import { useI18n } from 'vue-i18n'
import { NButton, NDataTable, NFlex, NIcon, NModal } from 'naive-ui'
import type { TableColumn } from 'naive-ui/es/data-table/src/interface'
import { CloseOutline } from '@vicons/ionicons5'
import { buildDuplicateRows, type DuplicateHistoryRow, type PreviewKind } from './pdfDuplicateHistory'

defineOptions({ name: 'DuplicateHistoryModal' })

const props = withDefaults(defineProps<{
  show: boolean
  histories: readonly unknown[]
  confirming?: boolean
}>(), { confirming: false })

const emit = defineEmits<{
  (event: 'update:show', value: boolean): void
  (event: 'confirm'): void
  (event: 'preview', historyId: number, kind: PreviewKind): void
  (event: 'locate', historyId: number): void
}>()

const { t } = useI18n()
const rows = computed(() => buildDuplicateRows(props.histories))
const rowKey = (row: DuplicateHistoryRow) => String(row.key)

const columns = computed<TableColumn<DuplicateHistoryRow>[]>(() => [
  {
    type: 'expand',
    renderExpand: (row) => h('div', { class: 'settings-detail' }, row.fields.map(field => h('div', { class: 'settings-line', key: field.key }, [
      h('span', { class: 'settings-label' }, field.label),
      h('span', { class: field.absent ? 'settings-value is-absent' : 'settings-value' }, field.value),
    ]))),
  },
  { title: '翻译时间', key: 'timeLabel', width: 150 },
  {
    title: '平台 / 模型',
    key: 'platform',
    width: 190,
    render: (row) => h('div', { class: 'platform-model' }, [
      h('span', { class: 'platform-name', title: row.platform }, row.platform),
      h('span', { class: 'model-name', title: row.model }, row.model),
    ]),
  },
  { title: '引擎', key: 'engine', width: 100 },
  { title: '语言', key: 'languages', width: 130, ellipsis: { tooltip: true } },
  { title: '页数', key: 'pages', width: 60 },
  {
    title: '操作',
    key: 'actions',
    width: 210,
    fixed: 'right',
    render: (row) => h(NFlex, { size: 4 }, () => [
      row.previewKinds.includes('mono') ? h(NButton, {
        size: 'tiny', type: 'primary', secondary: true,
        onClick: () => emit('preview', row.historyId, 'mono'),
      }, () => '查看译文') : null,
      row.previewKinds.includes('dual') ? h(NButton, {
        size: 'tiny', type: 'primary', secondary: true,
        onClick: () => emit('preview', row.historyId, 'dual'),
      }, () => '双语') : null,
      h(NButton, {
        size: 'tiny', type: 'default', text: true,
        onClick: () => emit('locate', row.historyId),
      }, () => '历史记录'),
    ]),
  },
])

const handleVisibility = (value: boolean) => {
  if (!value) emit('update:show', false)
}
const cancel = () => emit('update:show', false)
const confirm = () => emit('confirm')
</script>

<style scoped>
.duplicate-dialog {
  width: min(960px, calc(100vw - 48px));
  display: flex;
  flex-direction: column;
  border-radius: 10px;
  border: 1px solid #e2e8e4;
  background: #fff;
  padding: 16px 18px;
  box-shadow: 0 8px 28px rgba(20, 40, 30, 0.16);
}
.duplicate-header {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: 12px;
  margin-bottom: 10px;
}
.duplicate-heading h2 {
  margin: 0;
  font-size: 16px;
  line-height: 24px;
  color: #1d3327;
  font-weight: 600;
}
.duplicate-heading p {
  margin: 2px 0 0;
  font-size: 12px;
  line-height: 18px;
  color: #62766a;
}
.duplicate-table {
  flex: 0 1 auto;
}
.duplicate-table :deep(.settings-detail) {
  display: flex;
  flex-direction: column;
  gap: 4px;
  padding: 4px 2px;
}
.duplicate-table :deep(.settings-line) {
  display: flex;
  gap: 10px;
  font-size: 12px;
  line-height: 18px;
}
.duplicate-table :deep(.settings-label) {
  color: #62766a;
  flex: 0 0 auto;
}
.duplicate-table :deep(.settings-value) {
  color: #25332b;
}
.duplicate-table :deep(.settings-value.is-absent) {
  color: #9aa8a0;
}
.duplicate-table :deep(.platform-model) {
  display: flex;
  flex-direction: column;
  line-height: 17px;
}
.duplicate-table :deep(.platform-name),
.duplicate-table :deep(.model-name) {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.duplicate-table :deep(.platform-name) {
  color: #25332b;
  font-weight: 500;
}
.duplicate-table :deep(.model-name) {
  color: #62766a;
  font-size: 12px;
}
.duplicate-footer {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  margin-top: 12px;
}
.duplicate-note {
  font-size: 12px;
  line-height: 18px;
  color: #62766a;
}
</style>
