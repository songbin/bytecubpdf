<template>
  <div class="read-main-panel">
    <n-flex justify="space-around" vertical align="center" style="padding-top: 6vh; gap: 0">
      <n-card style="width: 100%; max-width: 720px" :bordered="false" embedded>
        <n-upload :default-upload="false" :multiple="false" accept=".pdf,application/pdf" :show-file-list="false"
          @before-upload="handleBeforeUpload">
          <n-upload-dragger>
            <div style="margin-bottom: 8px"><n-icon size="30" :depth="3"><DocumentAdd /></n-icon></div>
            <n-text style="font-size: 15px">{{ t('reading.upload.drag') }}</n-text>
            <n-p depth="3" style="margin: 6px 0 0; font-size: 12px">{{ t('reading.upload.hint') }}</n-p>
          </n-upload-dragger>
        </n-upload>
        <n-alert v-if="serviceMissing" type="warning" size="small" style="margin-top: 12px">
          {{ t('reading.upload.serviceDisabled') }}
          <n-button text type="primary" size="tiny" @click="goSettings">{{ t('reading.upload.goSettings') }}</n-button>
        </n-alert>
        <n-alert v-if="unsettledTasks.length > 0" type="warning" size="small" style="margin-top: 12px">
          {{ t('reading.list.unsettled') }}
          <n-button text type="warning" size="tiny" :loading="releasing" @click="releaseUnsettled">
            {{ t('reading.list.release') }}
          </n-button>
        </n-alert>
        <!-- 解析进度（进度条 + 当前阶段 + 取消） -->
        <div v-if="parsingTaskId" class="parse-progress">
          <div class="parse-row">
            <n-text strong style="font-size: 13px">{{ parseRowName }}</n-text>
            <n-button text type="error" size="tiny" @click="cancelParse">{{ t('reading.list.cancel') }}</n-button>
          </div>
          <n-progress type="line" :percentage="parseProgress" style="margin-top: 6px" height="8" />
          <n-text depth="3" style="font-size: 12px">{{ parseMessage || t('reading.progress.parsing') }}</n-text>
        </div>
      </n-card>
      <n-card :title="$t('reading.entry.cardTitle')" size="small" style="width: 100%; max-width: 720px; margin-top: 16px" hoverable>
        {{ $t('reading.entry.cardDesc') }}<br />
        {{ $t('reading.entry.cardLine1') }}<br />
        {{ $t('reading.entry.cardLine2') }}
      </n-card>
    </n-flex>
    <HelpFloatButton url="https://www.docfable.com" />
  </div>
</template>

<script lang="ts" setup>
defineOptions({ name: 'ReadMainPanel' })

import { ref, onMounted, onBeforeUnmount } from 'vue'
import { useRouter } from 'vue-router'
import { NButton, NIcon, NUpload, NUploadDragger, NText, NP, NCard, NAlert, NProgress, NFlex, useDialog, useMessage } from 'naive-ui'
import { DocumentAdd } from '@vicons/carbon'
import { useI18n } from 'vue-i18n'
import HelpFloatButton from '@/renderer/components/common/HelpFloatButton.vue'

const { t } = useI18n()
const router = useRouter()
const dialog = useDialog()
const message = useMessage()

const serviceMissing = ref(false)
const parsingTaskId = ref('')
const parseProgress = ref(0)
const parseMessage = ref('')
const parseRowName = ref('')
const parseBusy = ref(false)
const unsettledTasks = ref<Array<{ taskId: string }>>([])
const releasing = ref(false)

let offProgress: (() => void) | null = null
let offCompleted: (() => void) | null = null

const refreshUnsettled = async () => {
  const unsettled = await window.electronAPI?.docUnsettledBizTasks({ biz: 'read' })
  unsettledTasks.value = (unsettled?.ok && unsettled.data ? unsettled.data : [])
    .filter((task: { task_id: string; state: string }) => task.state === 'unknown' || task.state === 'cancelling')
    .map((task: { task_id: string }) => ({ taskId: task.task_id }))
}

const releaseUnsettled = async () => {
  if (unsettledTasks.value.length === 0) return
  releasing.value = true
  try {
    for (const task of unsettledTasks.value) {
      await window.electronAPI?.docReleaseUnsettled({ taskId: task.taskId, biz: 'read', explicitConfirmed: true })
    }
    await refreshUnsettled()
  } catch {
    message.warning(t('errors.common'))
  } finally {
    releasing.value = false
  }
}

const cancelParse = async () => {
  if (!parsingTaskId.value) return
  await window.electronAPI?.docCancelling({ taskId: parsingTaskId.value })
}

const checkService = async () => {
  try {
    const settings = await window.electronAPI?.getDocumentServices()
    serviceMissing.value = !(settings?.mineru?.enabled && settings?.mineru?.hasApiKey)
  } catch {
    serviceMissing.value = false
  }
}

const goSettings = () => {
  void router.push({ path: '/settings', query: { panel: 'document' } }).catch(() => router.push({ name: 'Settings' }))
}

const handleBeforeUpload = async (data: { file: { file?: File | null } }) => {
  const raw = data.file?.file
  if (!raw) return false
  await startUpload(raw)
  return false
}

const startUpload = async (raw: File) => {
  if (parseBusy.value) return
  parseBusy.value = true
  try {
    const filePath = window.electronAPI?.getPathForFile?.(raw) ?? ''
    if (!filePath) { message.error(t('reading.upload.stageFailed')); return }
    if (serviceMissing.value) { message.warning(t('reading.upload.serviceDisabled')); return }
    const staged = await window.electronAPI?.docStage({ filePath, displayName: raw.name, biz: 'read' })
    if (!staged?.ok || !staged.data) { message.error(staged?.error || t('reading.upload.stageFailed')); return }
    const verified = await window.electronAPI?.docVerify({ handle: staged.data.handle, displayName: raw.name, biz: 'read' })
    if (!verified?.ok || !verified.data) { message.error(verified?.error || t('reading.upload.verifyFailed')); return }
    // 同资产重复解析提示（与 PDF 翻译的 confirmDuplicates 同语义）
    const dup = await window.electronAPI?.docDuplicateWarnings({ assetUid: verified.data.asset_uid, biz: 'read' })
    const dupHistories = (dup?.data?.histories ?? []).filter(h => h.biz === 'read')
    if (dupHistories.length > 0) {
      const go = await new Promise<boolean>(resolve => {
        dialog.warning({
          title: t('reading.list.title'),
          content: `${t('reading.dupHint')} ${dupHistories.length} ${t('reading.list.pagesUnit') === '页' ? '条精读解析记录' : 'parse records'}`,
          positiveText: t('reading.dupContinue'),
          negativeText: t('reading.dupCancel'),
          onPositiveClick: () => resolve(true),
          onNegativeClick: () => resolve(false),
          onClose: () => resolve(false),
          onMaskClick: () => resolve(false),
        })
      })
      if (!go) return
    }
    const prepared = await window.electronAPI?.docPrepare({
      handle: staged.data.handle,
      displayName: raw.name,
      biz: 'read',
      snapshot: { parse_service: 'MinerU', parse_version: 'vlm' },
    })
    if (!prepared?.ok || !prepared.data) { message.error(prepared?.error || t('errors.common')); return }
    parseRowName.value = raw.name
    parseProgress.value = 0
    parseMessage.value = t('reading.progress.upload')
    const started = await window.electronAPI?.docReadParse({ taskId: prepared.data.task_id })
    if (!started?.ok) {
      parseBusy.value = false
      message.error(started?.error || t('errors.common'))
      await window.electronAPI?.docFailed({ taskId: prepared.data.task_id, error: started?.error || 'start failed' })
      return
    }
    parsingTaskId.value = prepared.data.task_id
    message.info(t('reading.upload.submitted'))
  } finally {
    if (!parsingTaskId.value) parseBusy.value = false
  }
}

onMounted(async () => {
  await checkService()
  await refreshUnsettled()
  offProgress = window.electronAPI?.onDocReadProgress?.((payload) => {
    if (payload.taskId !== parsingTaskId.value) return
    parseProgress.value = payload.progress
    parseMessage.value = payload.message
  })
  offCompleted = window.electronAPI?.onDocReadCompleted?.(async (payload) => {
    const matched = payload.taskId === parsingTaskId.value || unsettledTasks.value.some(t => t.taskId === payload.taskId)
    if (!matched) return
    if (payload.taskId === parsingTaskId.value) {
      parsingTaskId.value = ''
      parseBusy.value = false
    }
    await refreshUnsettled()
    if (payload.ok && payload.historyId) {
      // 解析完成 → 打开工作台（沿用旧事件名兼容）
      window.dispatchEvent(new CustomEvent('read-open-workbench', { detail: { historyId: payload.historyId } }))
    } else if (payload.cancelled) {
      message.warning(t('reading.list.cancelled'))
    } else {
      message.error(`${t('reading.list.parseFailed')}: ${payload.error ?? ''}`)
    }
  })
})

onBeforeUnmount(() => {
  offProgress?.()
  offCompleted?.()
})
</script>

<style scoped>
.read-main-panel { padding: 8px 16px; }
.parse-progress { margin-top: 16px; padding: 12px; background: #f4f8f5; border: 1px solid #cfe5d6; border-radius: 8px; }
.parse-row { display: flex; align-items: center; justify-content: space-between; }
</style>
