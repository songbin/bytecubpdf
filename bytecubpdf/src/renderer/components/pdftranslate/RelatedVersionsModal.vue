<template>
  <n-modal
    :show="show"
    :mask-closable="false"
    :close-on-esc="true"
    @update:show="handleVisibility"
  >
    <section class="versions-dialog" role="dialog" aria-modal="true" aria-labelledby="versions-dialog-title">
      <header class="versions-header">
        <div class="versions-heading">
          <h2 id="versions-dialog-title">同原件翻译记录</h2>
          <p :title="anchor?.displayName">
            {{ anchor?.displayName || '' }} · 共 {{ rows.length }} 条{{ resolved ? '' : '（其它记录无法按内容核实，未列入）' }}
          </p>
        </div>
        <n-button quaternary circle aria-label="关闭" title="关闭" @click="cancel">
          <template #icon><n-icon :size="20"><CloseOutline /></n-icon></template>
        </n-button>
      </header>
      <n-spin :show="loading">
        <div v-if="error" class="versions-state is-error">
          <span>读取失败: {{ error }}</span>
          <n-button size="small" text type="warning" @click="load">重试</n-button>
        </div>
        <div v-else-if="!loading && rows.length === 0" class="versions-state">未找到可核实的翻译记录</div>
        <n-data-table
          v-else
          class="versions-table"
          size="small"
          :columns="columns"
          :data="rows"
          :row-key="rowKey"
          :row-class-name="rowClassName"
          :max-height="380"
          :scroll-x="940"
          virtual-scroll
        />
      </n-spin>
      <footer class="versions-footer">
        <span class="versions-note">预览与对比为只读操作，不会启动新的翻译；「定位此行」回到列表并高亮对应记录。</span>
        <n-flex :size="8">
          <n-button @click="cancel">关闭</n-button>
        </n-flex>
      </footer>
    </section>
  </n-modal>
</template>

<script lang="ts" setup>
import { computed, h, ref, watch } from 'vue'
import { NButton, NDataTable, NFlex, NIcon, NModal, NSpin, NTag } from 'naive-ui'
import type { TableColumn } from 'naive-ui/es/data-table/src/interface'
import { CloseOutline } from '@vicons/ionicons5'
import { buildRelatedRows, type RelatedHistoryRow } from './pdfDuplicateHistory'

defineOptions({ name: 'RelatedVersionsModal' })

const props = defineProps<{
  show: boolean
  /** 打开面板所点击的记录：决定按哪条历史反查同原件，并标记“当前”。 */
  anchor: { historyId: number; displayName: string } | null
}>()

const emit = defineEmits<{
  (event: 'update:show', value: boolean): void
  (event: 'preview', historyId: number, kind: 'mono' | 'dual'): void
  (event: 'compare', historyId: number): void
  (event: 'locate', historyId: number): void
}>()

const loading = ref(false)
const error = ref('')
const records = ref<readonly unknown[]>([])
const resolved = ref(true)
const rows = computed(() => buildRelatedRows(records.value, props.anchor?.historyId ?? null))
const rowKey = (row: RelatedHistoryRow) => String(row.key)
const rowClassName = (row: RelatedHistoryRow) => row.isCurrent ? 'is-current-version' : ''

const columns = computed<TableColumn<RelatedHistoryRow>[]>(() => [
  {
    title: '翻译时间',
    key: 'timeLabel',
    width: 190,
    render: (row) => h('span', { class: 'version-time' }, [
      row.timeLabel,
      row.isCurrent ? h(NTag, { size: 'tiny', type: 'success', bordered: true }, () => '当前') : null,
    ].filter(Boolean)),
  },
  { title: '引擎', key: 'engine', width: 100 },
  {
    title: '平台 / 模型',
    key: 'platform',
    width: 190,
    render: (row) => h('div', { class: 'version-platform' }, [
      h('span', { class: 'version-platform-name', title: row.platform }, row.platform),
      h('span', { class: 'version-model-name', title: row.model }, row.model),
    ]),
  },
  { title: '语言', key: 'languages', width: 130, ellipsis: { tooltip: true } },
  { title: '页数', key: 'pages', width: 60 },
  {
    title: '查看与操作',
    key: 'actions',
    width: 260,
    fixed: 'right',
    render: (row) => h(NFlex, { size: 4 }, () => [
      row.previewKinds.includes('mono') ? h(NButton, {
        size: 'tiny', type: 'primary', secondary: true,
        onClick: () => emit('preview', row.historyId, 'mono'),
      }, () => '译文') : null,
      row.previewKinds.includes('dual') ? h(NButton, {
        size: 'tiny', type: 'primary', secondary: true,
        onClick: () => emit('preview', row.historyId, 'dual'),
      }, () => '双语') : null,
      h(NButton, {
        size: 'tiny', type: 'warning', text: true,
        onClick: () => emit('compare', row.historyId),
      }, () => '对比'),
      h(NButton, {
        size: 'tiny', text: true,
        onClick: () => emit('locate', row.historyId),
      }, () => '定位此行'),
    ].filter(Boolean)),
  },
])

const load = async () => {
  const anchorId = props.anchor?.historyId
  if (anchorId == null) return
  loading.value = true
  error.value = ''
  try {
    const result = await window.electronAPI?.docRelatedHistories({ historyId: anchorId }).catch(() => undefined)
    if (!result?.ok || !result.data) throw new Error(result?.error || '无法读取同原件翻译记录')
    records.value = result.data.histories
    resolved.value = result.data.resolved
  } catch (err) {
    error.value = err instanceof Error ? err.message : String(err)
  } finally {
    loading.value = false
  }
}

watch(() => [props.show, props.anchor?.historyId] as const, ([show, anchorId]) => {
  if (show && anchorId != null) void load()
}, { immediate: true })

const handleVisibility = (value: boolean) => {
  if (!value) emit('update:show', false)
}
const cancel = () => emit('update:show', false)
</script>

<style scoped>
.versions-dialog {
  width: min(1000px, calc(100vw - 48px));
  display: flex;
  flex-direction: column;
  border-radius: 10px;
  border: 1px solid #e2e8e4;
  background: #fff;
  padding: 16px 18px;
  box-shadow: 0 8px 28px rgba(20, 40, 30, 0.16);
}
.versions-header {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: 12px;
  margin-bottom: 10px;
}
.versions-heading h2 {
  margin: 0;
  font-size: 16px;
  line-height: 24px;
  color: #1d3327;
  font-weight: 600;
}
.versions-heading p {
  margin: 2px 0 0;
  font-size: 12px;
  line-height: 18px;
  color: #62766a;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  max-width: 820px;
}
.versions-table {
  flex: 0 1 auto;
}
.versions-table :deep(.is-current-version > td) {
  background-color: #edf8f1;
}
.versions-table :deep(.version-time) {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  white-space: nowrap;
}
.versions-table :deep(.version-platform) {
  display: flex;
  flex-direction: column;
  line-height: 17px;
}
.versions-table :deep(.version-platform-name),
.versions-table :deep(.version-model-name) {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.versions-table :deep(.version-platform-name) {
  color: #25332b;
  font-weight: 500;
}
.versions-table :deep(.version-model-name) {
  color: #62766a;
  font-size: 12px;
}
.versions-state {
  padding: 18px;
  font-size: 13px;
  color: #62766a;
  display: flex;
  align-items: center;
  gap: 10px;
}
.versions-state.is-error {
  color: #d03050;
}
.versions-footer {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  margin-top: 12px;
}
.versions-note {
  font-size: 12px;
  line-height: 18px;
  color: #62766a;
}
</style>
