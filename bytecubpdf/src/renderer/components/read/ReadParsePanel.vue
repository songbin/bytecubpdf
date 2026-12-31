<template>
  <div class="read-parse-panel">
    <n-flex justify="end" style="margin-bottom: 12px" :size="8">
      <n-button size="small" tertiary type="info" @click="refresh">
        <template #icon><n-icon><Renew /></n-icon></template>
        {{ t('reading.parse.refresh') }}
      </n-button>
    </n-flex>
    <n-data-table :columns="columns" :data="records" :loading="loading" :max-height="560" :scroll-x="730" :row-key="(r: ParseRecord) => r.taskId" />
    <HelpFloatButton url="https://www.docfable.com" />
  </div>
</template>

<script lang="ts" setup>
defineOptions({ name: 'ReadParsePanel' })

import { h, onMounted, ref } from 'vue'
import { useI18n } from 'vue-i18n'
import { NButton, NDataTable, NFlex, NIcon, NTag, useDialog, useMessage, type DataTableColumns } from 'naive-ui'
import { Renew } from '@vicons/carbon'
import HelpFloatButton from '@/renderer/components/common/HelpFloatButton.vue'

interface ParseRecord {
  taskId: string
  displayName: string
  state: string
  historyId: number
  updatedAt: string
  lastError: string
}

const { t } = useI18n()
const dialog = useDialog()
const message = useMessage()
const records = ref<ParseRecord[]>([])
const loading = ref(false)

const stateTagType = (state: string): 'success' | 'error' | 'warning' | 'info' | 'default' => {
  if (state === 'succeeded') return 'success'
  if (state === 'failed') return 'error'
  if (state === 'cancelled') return 'default'
  if (state === 'unknown' || state === 'cancelling') return 'warning'
  return 'info'
}

const stateLabel = (state: string): string => {
  const map: Record<string, string> = {
    succeeded: t('reading.parse.stateDone'),
    failed: t('reading.parse.stateFailed'),
    cancelled: t('reading.list.cancelled'),
    unknown: t('reading.list.unsettled'),
    cancelling: t('reading.parse.stateCancelling'),
    running: t('reading.parse.stateRunning'),
    prepared: t('reading.parse.statePrepared'),
    adopting: t('reading.parse.stateAdopting'),
  }
  return map[state] ?? state
}

const refresh = async () => {
  loading.value = true
  try {
    const result = await window.electronAPI?.docListReadParseTasks({ limit: 100 })
    if (result?.ok && result.data) records.value = result.data
    else if (result && !result.ok) message.error(result.error || t('errors.common'))
  } finally {
    loading.value = false
  }
}

const openWorkbench = (rec: ParseRecord) => {
  if (rec.historyId > 0) {
    window.dispatchEvent(new CustomEvent('read-open-workbench', { detail: { historyId: rec.historyId } }))
    return
  }
  dialog.warning({
    title: rec.displayName,
    content: rec.lastError || t('reading.list.parseFailed'),
    positiveText: t('reading.list.delete') === '删除' ? '知道了' : 'OK',
  })
}

const confirmDelete = (rec: ParseRecord) => {
  if (rec.historyId <= 0) {
    message.warning(t('reading.parse.deleteTaskOnly'))
    return
  }
  dialog.warning({
    title: t('reading.list.delete'),
    content: t('reading.list.deleteConfirm'),
    positiveText: t('reading.list.delete'),
    negativeText: t('reading.list.delete') === '删除' ? '取消' : 'Cancel',
    onPositiveClick: async () => {
      const result = await window.electronAPI?.docDeleteHistory({ historyId: rec.historyId, removeSource: false })
      if (result?.rowRemoved) {
        message.success(t('reading.list.deleted'))
        await refresh()
      } else if (result?.retryable) {
        message.warning(t('errors.common'))
      }
    },
  })
}

const columns: DataTableColumns<ParseRecord> = [
  {
    title: t('reading.parse.colFile'),
    key: 'displayName',
    width: 170,
    ellipsis: { tooltip: true },
    render: (row) => h('span', { style: 'font-weight: 500;' }, row.displayName),
  },
  {
    title: t('reading.parse.colState'),
    key: 'state',
    width: 90,
    render: (row) => h(NTag, { size: 'small', type: stateTagType(row.state) }, { default: () => stateLabel(row.state) }),
  },
  {
    title: t('reading.parse.colTime'),
    key: 'updatedAt',
    width: 150,
    render: (row) => row.updatedAt.slice(0, 19).replace('T', ' '),
  },
  {
    title: t('reading.parse.colError'),
    key: 'lastError',
    width: 190,
    ellipsis: { tooltip: true },
    render: (row) => row.state === 'failed' ? h('span', { style: 'color: #d03050; font-size: 12px;' }, row.lastError || '—') : '—',
  },
  {
    title: t('reading.parse.colActions'),
    key: 'actions',
    width: 130,
    fixed: 'right',
    render: (row) =>
      h(NFlex, { size: 4 }, {
        default: () => [
          h(NButton, { size: 'tiny', type: 'primary', tertiary: true, disabled: row.historyId <= 0, onClick: () => openWorkbench(row) }, { default: () => t('reading.parse.open') }),
          h(NButton, { size: 'tiny', type: 'error', tertiary: true, disabled: row.historyId <= 0, onClick: () => confirmDelete(row) }, { default: () => t('reading.list.delete') }),
        ],
      }),
  },
]

onMounted(() => { void refresh() })
</script>

<style scoped>
.read-parse-panel { padding: 4px 8px; }
</style>
