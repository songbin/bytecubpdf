<template>
  <div class="workbench">
    <!-- 左：论文地图 -->
    <div class="map-pane">
      <div class="map-title" :title="displayName">{{ displayName || '…' }}</div>
      <div class="map-section">
        <div class="section-label">{{ t('reading.map.goalTitle') }}</div>
        <n-radio-group :value="goal" size="small" @update:value="updateGoal">
          <n-radio v-for="(g, i) in goals" :key="i" :value="g">{{ g }}</n-radio>
        </n-radio-group>
      </div>
      <div class="map-section">
        <n-steps size="small" vertical :current="progressStep" :status="progressStep >= 4 ? 'finish' : 'process'"
          style="--n-step-header-font-size: 12px" clickable @update:value="updateStep">
          <n-step v-for="(s, i) in steps" :key="i" :title="s" />
        </n-steps>
      </div>
      <div class="map-section">
        <div class="section-label">{{ t('reading.map.pagesTitle') }}</div>
        <div class="page-links">
          <n-button v-for="p in pageList" :key="p" size="tiny" quaternary @click="jumpToPage(p)">
            {{ t('reading.reader.pageBadge', { n: p }) }}
          </n-button>
        </div>
      </div>
      <div class="map-footer">
        <n-button size="small" block @click="showCard = true">
          <template #icon><n-icon><BookOutline /></n-icon></template>
          {{ t('reading.map.cardBtn') }}
        </n-button>
        <n-button size="tiny" quaternary block style="margin-top: 6px" @click="emit('close')">
          ‹ {{ t('reading.list.title') }}
        </n-button>
      </div>
    </div>

    <!-- 中：底稿/原文/对照 -->
    <div class="center-pane">
      <div class="model-bar">
        <n-select v-model:value="platformId" size="tiny" :options="platformOptions" style="width: 160px"
          :placeholder="t('pdfts.main.tsform.platformPlaceholder')" filterable @update:value="onPlatformChange" />
        <n-select v-model:value="modelId" size="tiny" :options="modelOptions" style="width: 180px"
          :placeholder="t('pdfts.main.tsform.modelPlaceholder')" filterable />
        <n-tag size="small" :bordered="false" type="info">{{ parseService }} · {{ totalPages }} {{ t('reading.list.pagesUnit') }}</n-tag>
      </div>
      <ReadReader ref="readerRef" :blocks="blocks" :asset-base="assetBase" :loading="loading"
        :source-path="sourcePath" :translate-text="translateText" style="flex: 1; min-height: 0" />
    </div>

    <!-- 右：精读助教 -->
    <div class="assistant-pane">
      <ReadAssistant ref="assistantRef" :platform-id="platformId" :model-id="modelId" :total-pages="totalPages"
        :build-context="buildContext" @cite="handleCite" style="height: 100%" />
    </div>

    <!-- 精读卡 -->
    <n-modal v-model:show="showCard" preset="card" style="width: 560px" :title="t('reading.card.title')">
      <n-form label-placement="top" size="small">
        <n-form-item v-for="field in cardFields" :key="field.key" :label="field.label">
          <n-input v-model:value="card[field.key]" type="textarea" :autosize="{ minRows: 2, maxRows: 6 }" />
        </n-form-item>
      </n-form>
      <template #footer>
        <n-flex justify="end">
          <n-button size="small" @click="exportCard">{{ t('reading.card.export') }}</n-button>
          <n-button size="small" type="primary" :loading="savingCard" @click="saveCard">{{ t('reading.card.save') }}</n-button>
        </n-flex>
      </template>
    </n-modal>
  </div>
</template>

<script lang="ts" setup>
defineOptions({ name: 'ReadWorkbench' })

import { ref, computed, watch, onMounted, onBeforeUnmount, reactive } from 'vue'
import { NButton, NIcon, NRadio, NRadioGroup, NSteps, NStep, NSelect, NTag, NModal, NForm, NFormItem, NInput, NFlex, useMessage } from 'naive-ui'
import { BookOutline } from '@vicons/ionicons5'
import { useI18n } from 'vue-i18n'
import ReadReader, { type PaperBlock } from './ReadReader.vue'
import ReadAssistant from './ReadAssistant.vue'
import { LlmModelManager } from '@/renderer/service/manager/LlmModelManager'
import { ChatService } from '@/renderer/service/chat/ChatService'

const props = defineProps<{ historyId: number }>()
const emit = defineEmits<{ (e: 'close'): void }>()

const { t, tm } = useI18n()
const message = useMessage()
const llmManager = new LlmModelManager()
const chatService = new ChatService()

const goals = computed(() => tm('reading.goals') as unknown as string[])
const steps = computed(() => tm('reading.map.steps') as unknown as string[])
const cardFields = computed(() => (['question', 'method', 'evidence', 'limitation', 'relation', 'notes'] as const).map(key => ({
  key, label: t(`reading.card.fields.${key}`),
})))

const displayName = ref('')
const blocks = ref<PaperBlock[]>([])
const assetBase = ref('')
const sourcePath = ref('')
const loading = ref(true)
const totalPages = ref(0)
const parseService = ref('MinerU')
const goal = ref('')
const progressStep = ref(1)
const currentFocusPage = ref(1)
const showCard = ref(false)
const savingCard = ref(false)
const card = reactive<Record<string, string>>({ question: '', method: '', evidence: '', limitation: '', relation: '', notes: '' })

const readerRef = ref<InstanceType<typeof ReadReader> | null>(null)
const assistantRef = ref<InstanceType<typeof ReadAssistant> | null>(null)

// 模型选择（沿用翻译/聊天的平台-模型管理）
const platformOptions = ref<Array<{ value: string; label: string }>>([])
const modelOptions = ref<Array<{ value: string; label: string }>>([])
const platformId = ref('')
const modelId = ref('')
const MODEL_STORAGE_KEY = 'readAssistModel'

const loadModelSelection = async () => {
  const platforms = await llmManager.getPlatforms()
  platformOptions.value = platforms.map((p: { id: string; name: string }) => ({ value: p.id, label: p.name }))
  const saved = localStorage.getItem(MODEL_STORAGE_KEY)
  if (saved) {
    const [pid, mid] = saved.split('|')
    if (pid && platformOptions.value.some(p => p.value === pid)) {
      platformId.value = pid
      await onPlatformChange(pid)
      if (mid && modelOptions.value.some(m => m.value === mid)) modelId.value = mid
    }
  }
}

const onPlatformChange = async (pid: string) => {
  const models = await llmManager.getModelsByPlatform(pid)
  modelOptions.value = models.map((m: { id: string; name: string }) => ({ value: m.id, label: m.name }))
  modelId.value = modelOptions.value[0]?.value ?? ''
  if (platformId.value && modelId.value) {
    localStorage.setItem(MODEL_STORAGE_KEY, `${platformId.value}|${modelId.value}`)
  }
}

const persistModel = () => {
  if (platformId.value && modelId.value) {
    localStorage.setItem(MODEL_STORAGE_KEY, `${platformId.value}|${modelId.value}`)
  }
}
watch([platformId, modelId], persistModel)

const translateText = async (text: string): Promise<string> => {
  if (!platformId.value || !modelId.value) {
    message.warning(t('reading.reader.selectFirst'))
    throw new Error(t('reading.reader.selectFirst'))
  }
  const result = await chatService.call(platformId.value, modelId.value, 0.3, 2048, [
    '你是论文翻译助手，只翻译，不解释，不添加内容，保留公式与数字原样：',
    `"""${text}"""`,
  ].join('\n'))
  return result?.getContent?.() ?? ''
}

const buildContext = (): string => {
  const pageBlocks = blocks.value.filter(b => b.page === currentFocusPage.value - 1)
  const pool = pageBlocks.length > 0 ? pageBlocks : blocks.value.slice(0, 30)
  const parts: string[] = []
  let size = 0
  for (const b of pool) {
    const text = (b.text || b.captions.join(' ') || (b.kind === 'table' ? '[表格]' : b.kind === 'image' ? '[图片]' : '')).trim()
    if (!text) continue
    const chunk = `【p.${b.page + 1}】${text}`
    if (size + chunk.length > 6000) break
    parts.push(chunk)
    size += chunk.length
  }
  return `论文标题：${displayName.value}\n当前页：p.${currentFocusPage.value}\n\n论文片段：\n${parts.join('\n')}`
}

const handleCite = (page: number) => {
  currentFocusPage.value = page
  void readerRef.value?.scrollToPage(page)
}

const jumpToPage = (page: number) => handleCite(page)

const loadAll = async () => {
  loading.value = true
  try {
    const [content, progress, source] = await Promise.all([
      window.electronAPI?.docReadContent({ historyId: props.historyId }),
      window.electronAPI?.docGetReadProgress({ historyId: props.historyId }),
      window.electronAPI?.docReadRecord({ historyId: props.historyId, kind: 'source' }),
    ])
    if (content?.ok && content.data) {
      displayName.value = content.data.displayName
      assetBase.value = content.data.assetBase
      const rawBlocks = content.data.blocks as Array<Record<string, unknown>>
      const normalized: PaperBlock[] = []
      rawBlocks.forEach((item, idx) => {
        const type = String(item.type ?? 'other')
        const kind: PaperBlock['kind'] = type === 'equation' ? 'equation'
          : type === 'image' ? 'image'
          : type === 'table' ? 'table'
          : type === 'text' ? 'text'
          : 'other'
        const text = Array.isArray(item.text) ? item.text.join('\n') : String(item.text ?? '')
        normalized.push({
          index: idx,
          page: Math.max(0, Number(item.page_idx ?? 0)),
          kind,
          text,
          tex: String(item.tex ?? ''),
          imgPath: String(item.img_path ?? ''),
          html: String(item.table_body ?? ''),
          captions: Array.isArray(item.table_caption ?? item.img_caption)
            ? (item.table_caption ?? item.img_caption).map((c: unknown) => String(c))
            : [],
        })
      })
      blocks.value = normalized
      totalPages.value = normalized.reduce((max, b) => Math.max(max, b.page + 1), 0)
    } else if (content && !content.ok) {
      message.error(content.error || t('errors.common'))
    }
    if (source?.path) sourcePath.value = source.path
    if (progress?.ok && progress.data) {
      goal.value = progress.data.goal
      progressStep.value = Math.min(4, Math.max(1, progress.data.progress_step))
      try {
        const cardJson = JSON.parse(progress.data.reading_card || '{}')
        for (const key of Object.keys(card)) card[key] = String(cardJson[key] ?? '')
      } catch { /* 空卡 */ }
    }
  } finally {
    loading.value = false
  }
}

const updateGoal = async (value: string) => {
  goal.value = value
  await window.electronAPI?.docUpdateReadProgress({ historyId: props.historyId, patch: { goal: value } })
}

const updateStep = async (step: number) => {
  progressStep.value = step
  await window.electronAPI?.docUpdateReadProgress({ historyId: props.historyId, patch: { progressStep: step } })
}

const saveCard = async () => {
  savingCard.value = true
  try {
    await window.electronAPI?.docUpdateReadProgress({
      historyId: props.historyId,
      patch: { readingCard: { ...card }, progressStep: Math.max(progressStep.value, 4) },
    })
    progressStep.value = Math.max(progressStep.value, 4)
    message.success(t('reading.card.saved'))
  } finally {
    savingCard.value = false
  }
}

const exportCard = async () => {
  const result = await window.electronAPI?.docExportReadCard({ historyId: props.historyId })
  if (result?.ok && result.canceled) return
  if (result?.ok) message.success(t('reading.card.exported'))
  else message.error(result?.error || t('reading.card.exportFailed'))
}

const handleNeedModel = () => {
  message.warning(t('reading.assistant.needModel'))
}
const readNeedModelHandler = handleNeedModel

const domAskHandler = (event: Event) => {
  const detail = (event as CustomEvent<{ text: string; mode?: string }>).detail
  if (!detail?.text) return
  // 把划词上下文页纳入助教上下文，再交给助教组件提问
  void assistantRef.value?.ask('', detail.text, detail.mode)
}

onMounted(async () => {
  await loadAll()
  await loadModelSelection()
  window.addEventListener('read-assistant-ask', domAskHandler)
  window.addEventListener('read-assistant-need-model', readNeedModelHandler)
})

onBeforeUnmount(() => {
  window.removeEventListener('read-assistant-ask', domAskHandler)
  window.removeEventListener('read-assistant-need-model', readNeedModelHandler)
})
</script>

<style scoped>
.workbench { display: flex; height: calc(100vh - 52px); background: #f5f7f6; }
.map-pane { width: 230px; flex-shrink: 0; background: #fff; border-right: 1px solid #e5eae7; padding: 14px 12px; display: flex; flex-direction: column; overflow-y: auto; }
.map-title { font-size: 14px; font-weight: 600; color: #24312a; margin-bottom: 12px; word-break: break-all; }
.map-section { margin-bottom: 14px; }
.section-label { font-size: 12px; color: #7a8580; margin-bottom: 6px; }
.page-links { display: flex; flex-wrap: wrap; gap: 4px; max-height: 180px; overflow-y: auto; }
.map-footer { margin-top: auto; }
.center-pane { flex: 1; min-width: 0; display: flex; flex-direction: column; }
.model-bar { display: flex; align-items: center; gap: 8px; padding: 8px 12px; background: #fff; border-bottom: 1px solid #e5eae7; }
.assistant-pane { width: 340px; flex-shrink: 0; }
</style>
