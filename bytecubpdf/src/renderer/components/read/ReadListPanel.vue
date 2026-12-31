<template>
  <div class="read-list-panel">
    <n-flex justify="end" style="margin-bottom: 12px" :size="8">
      <n-button size="small" tertiary type="info" @click="refresh">
        <template #icon><n-icon><Renew /></n-icon></template>
        {{ t('reading.parse.refresh') }}
      </n-button>
    </n-flex>
    <n-data-table :columns="columns" :data="rows" :loading="loading" :max-height="560" :scroll-x="720"
      :row-key="(r: ReadRow) => r.id" :row-props="rowProps" />
    <n-empty v-if="!loading && rows.length === 0" :description="t('reading.list.empty')" style="margin-top: 80px" />
    <HelpFloatButton url="https://www.docfable.com" />
  </div>
</template>

<script lang="ts" setup>
defineOptions({ name: 'ReadListPanel' })

import { h, onMounted, onBeforeUnmount, ref } from 'vue'
import { useI18n } from 'vue-i18n'
import { NButton, NDataTable, NEmpty, NFlex, NIcon, NTag, useDialog, useMessage, type DataTableColumns } from 'naive-ui'
import { Renew } from '@vicons/carbon'
import HelpFloatButton from '@/renderer/components/common/HelpFloatButton.vue'

interface ReadRow {
  id: number
  sourceFile: string
  totalPages: number
  timeConsumed: number
  createdAt: string
  platformName: string
  modelName: string
  targetFile: string
  goal: string
  progress_step: number
  readUpdatedAt: string
}

const { t } = useI18n()
const dialog = useDialog()
const message = useMessage()
const rows = ref<ReadRow[]>([])
const loading = ref(false)

const stepLabel = (step: number): string => {
  return t(`reading.map.steps[${Math.max(0, Math.min(3, step - 1))}]`)
}

const refresh = async () => {
  loading.value = true
  try {
    const result = await window.electronAPI?.docListReadHistories({ page: 1, pageSize: 100 })
    if (result?.ok && result.data) rows.value = result.data.rows
    else if (result && !result.ok) message.error(result.error || t('errors.common'))
  } finally {
    loading.value = false
  }
}

const openRow = (row: ReadRow) => {
  window.dispatchEvent(new CustomEvent('read-open-workbench', { detail: { historyId: row.id } }))
}

const confirmDelete = (row: ReadRow) => {
  dialog.warning({
    title: t('reading.list.delete'),
    content: t('reading.list.deleteConfirm'),
    positiveText: t('reading.list.delete'),
    negativeText: t('reading.list.delete') === '删除' ? '取消' : 'Cancel',
    onPositiveClick: async () => {
      const result = await window.electronAPI?.docDeleteHistory({ historyId: row.id, removeSource: false })
      if (result?.rowRemoved) {
        message.success(t('reading.list.deleted'))
        await refresh()
      } else if (result?.retryable) {
        message.warning(t('errors.common'))
      }
    },
  })
}

const columns: DataTableColumns<ReadRow> = [
  {
    title: t('reading.parse.colFile'),
    key: 'sourceFile',
    width: 190,
    ellipsis: { tooltip: true },
    render: (row) => h('span', { style: 'font-weight: 500; cursor: pointer;' , onClick: () => openRow(row) }, row.sourceFile),
  },
  {
    title: t('reading.list.pagesUnit'),
    key: 'totalPages',
    width: 56,
    render: (row) => String(row.totalPages || 0),
  },
  {
    title: t('reading.list.goalPrefix'),
    key: 'goal',
    width: 100,
    ellipsis: { tooltip: true },
    render: (row) => row.goal || '—',
  },
  {
    title: t('reading.parse.colState'),
    key: 'progress_step',
    width: 90,
    render: (row) => h(NTag, { size: 'small', type: (row.progress_step || 1) >= 4 ? 'success' : 'info' }, { default: () => stepLabel(row.progress_step || 1) }),
  },
  {
    title: t('reading.list.colUpdatedAt'),
    key: 'readUpdatedAt',
    width: 150,
    render: (row) => String(row.readUpdatedAt || '').slice(0, 19).replace('T', ' ') || '—',
  },
  {
    title: t('reading.parse.colActions'),
    key: 'actions',
    width: 134,
    fixed: 'right',
    render: (row) =>
      h(NFlex, { size: 4 }, {
        default: () => [
          h(NButton, { size: 'tiny', type: 'primary', tertiary: true, onClick: () => openRow(row) }, { default: () => t('reading.list.resume') }),
          h(NButton, { size: 'tiny', type: 'error', tertiary: true, onClick: () => confirmDelete(row) }, { default: () => t('reading.list.delete') }),
        ],
      }),
  },
]

const rowProps = (row: ReadRow) => ({
  style: 'cursor: pointer;',
  onClick: () => openRow(row),
})

// 多窗口/工作台删除联动：记录删除时刷新
const deletedHandler = () => { void refresh() }

onMounted(() => {
  void refresh()
  window.addEventListener('doc-deleted-refresh', deletedHandler)
})
onBeforeUnmount(() => {
  window.removeEventListener('doc-deleted-refresh', deletedHandler)
})
</script>

<style scoped>
.read-list-panel { padding: 4px 8px; }
</style>
