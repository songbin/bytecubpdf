<template>
  <n-modal
    :show="show"
    :mask-closable="false"
    :close-on-esc="true"
    :auto-focus="true"
    :trap-focus="true"
    display-directive="if"
    @update:show="handleVisibility"
  >
    <section class="preview-dialog" role="dialog" aria-modal="true" aria-labelledby="pdf-preview-dialog-title">
      <header class="preview-header">
        <div class="preview-heading">
          <h2 id="pdf-preview-dialog-title">{{ t('pdfts.main.preview.title') }}</h2>
          <p :title="activeDocument?.fileName">{{ activeDocument?.fileName }}</p>
        </div>
        <div class="preview-header-actions">
          <n-button
            quaternary
            size="small"
            :aria-label="windowMaximized ? t('pdfts.main.preview.restore') : t('pdfts.main.preview.maximize')"
            :title="windowMaximized ? t('pdfts.main.preview.restore') : t('pdfts.main.preview.maximize')"
            @click="toggleWindowSize"
          >
            <template #icon>
              <n-icon :size="18"><component :is="windowMaximized ? Minimize : Maximize" /></n-icon>
            </template>
            {{ windowMaximized ? t('pdfts.main.preview.restore') : t('pdfts.main.preview.maximize') }}
          </n-button>
          <n-button
            quaternary
            circle
            :aria-label="t('pdfts.main.preview.close')"
            :title="t('pdfts.main.preview.close')"
            @click="close"
          >
            <template #icon><n-icon :size="22"><CloseOutline /></n-icon></template>
          </n-button>
        </div>
      </header>
      <div v-if="orderedDocuments.length > 1" class="preview-tabs" role="group" :aria-label="t('pdfts.main.preview.versionTabs')">
        <button
          v-for="doc in orderedDocuments"
          :key="doc.kind"
          type="button"
          class="preview-tab"
          :class="{ 'is-active': activeKind === doc.kind }"
          :aria-pressed="activeKind === doc.kind"
          @click="selectKind(doc.kind)"
        >{{ t(`pdfts.main.preview.kinds.${doc.kind}`) }}</button>
      </div>
      <iframe
        v-if="iframeUrl"
        :key="activeKind"
        class="preview-frame"
        :src="iframeUrl"
        :title="activeDocument?.fileName || t('pdfts.main.preview.title')"
      />
      <div v-else class="preview-state">{{ t('pdfts.main.preview.unavailableTitle') }}</div>
    </section>
  </n-modal>
</template>

<script lang="ts" setup>
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { useI18n } from 'vue-i18n'
import { NButton, NIcon, NModal } from 'naive-ui'
import { CloseOutline } from '@vicons/ionicons5'
import { Maximize, Minimize } from '@vicons/carbon'
import type { TranslationDocumentKind, TranslationPdfDocument } from '@/shared/pdfTranslateResult'

defineOptions({ name: 'PdfPreviewModal' })

const props = withDefaults(defineProps<{
  show: boolean
  documents: Array<TranslationPdfDocument | { kind: 'source'; fileName: string }>
  initialKind?: TranslationDocumentKind
}>(), { initialKind: 'mono' })

const emit = defineEmits<{ (event: 'update:show', value: boolean): void }>()
const { t } = useI18n()
const activeKind = ref<TranslationDocumentKind | null>(null)
const orderedDocuments = computed(() => [...props.documents].sort((a, b) => Number(b.kind === 'dual') - Number(a.kind === 'dual')))
const activeDocument = computed(() => orderedDocuments.value.find(doc => doc.kind === activeKind.value) ?? null)
const iframeUrl = ref('')
const windowMaximized = ref(false)
let wasOpen = false

async function syncWindowState() {
  if (!props.show) return
  try {
    windowMaximized.value = (await window.electronAPI?.isWindowMaximized?.()) ?? false
  } catch (error) {
    console.error('读取窗口大小状态失败:', error)
  }
}

async function toggleWindowSize() {
  try {
    const result = await window.electronAPI.maximizeWindow()
    windowMaximized.value = typeof result === 'boolean' ? result : !windowMaximized.value
  } catch (error) {
    console.error('切换窗口大小失败:', error)
  }
}

const close = () => {
  iframeUrl.value = ''
  emit('update:show', false)
}
const handleVisibility = (value: boolean) => {
  if (!value) close()
}

let loadSequence = 0
async function loadPdf() {
  const sequence = ++loadSequence
  iframeUrl.value = ''
  const doc = activeDocument.value
  if (!props.show || !doc) return
  const path = doc.fileName
  // All entries come from main-process bounded resolution (new history or supported legacy storage names).
  // Do not accept URI schemes, origin-relative paths, or synthesize absolute paths from renderer strings.
  if (!/^(?:[A-Za-z]:[\\/]|\\\\[^\\/]+[\\/][^\\/]+[\\/])/.test(path)) return
  const normalized = path.replace(/\\/g, '/')
  if (normalized.split('/').some(segment => segment === '.' || segment === '..')) return
  if (!props.show || sequence !== loadSequence || activeKind.value !== doc.kind || activeDocument.value?.fileName !== path) return
  iframeUrl.value = `file:///${normalized.split('/').map((segment, index) => index === 0 ? segment : encodeURIComponent(segment)).join('/')}`
}

watch([() => props.show, activeKind, () => props.documents.map(doc => `${doc.kind}:${doc.fileName}`).join('\n')], () => {
  if (!props.show) {
    wasOpen = false
    iframeUrl.value = ''
    activeKind.value = null
    return
  }
  if (!wasOpen) {
    wasOpen = true
    const preferred = orderedDocuments.value.some(doc => doc.kind === props.initialKind) ? props.initialKind : orderedDocuments.value[0]?.kind ?? null
    if (activeKind.value !== preferred) {
      activeKind.value = preferred
      return
    }
  }
  if (!orderedDocuments.value.some(doc => doc.kind === activeKind.value)) {
    activeKind.value = orderedDocuments.value[0]?.kind ?? null
    return
  }
  void loadPdf()
}, { immediate: true })

watch(() => props.show, (visible) => {
  if (visible) void syncWindowState()
})

onMounted(() => {
  window.addEventListener('resize', syncWindowState)
  if (props.show) void syncWindowState()
})
onBeforeUnmount(() => {
  window.removeEventListener('resize', syncWindowState)
})

function selectKind(kind: TranslationDocumentKind) {
  if (props.show && kind !== activeKind.value) activeKind.value = kind
}
</script>

<style scoped>
.preview-dialog {
  -webkit-app-region: no-drag;
  width: calc(100vw - 24px);
  height: calc(100vh - 24px);
  margin: 0;
  display: flex;
  flex-direction: column;
  overflow: hidden;
  border-radius: 8px;
  border: 1px solid #d8e1dc;
  background: #fff;
}

.preview-header {
  -webkit-app-region: no-drag;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 16px;
  flex-shrink: 0;
  padding: 10px 16px;
  background: #f8faf9;
  border-bottom: 1px solid #e0e8e3;
}

.preview-heading {
  flex: 1;
  min-width: 0;
}

.preview-header-actions {
  display: flex;
  align-items: center;
  flex-shrink: 0;
  gap: 6px;
  -webkit-app-region: no-drag;
}

.preview-heading h2 {
  margin: 0;
  color: #1d3327;
  font-size: 16px;
  line-height: 24px;
  font-weight: 600;
}

.preview-heading p {
  margin: 2px 0 0;
  color: #62766a;
  font-size: 12px;
  line-height: 18px;
  overflow: hidden;
  white-space: nowrap;
  text-overflow: ellipsis;
  max-width: 100%;
}

.preview-tabs {
  display: flex;
  flex-wrap: wrap;
  gap: 4px;
  padding: 8px 16px 0;
  border-bottom: 1px solid #e0e8e3;
  flex-shrink: 0;
}

.preview-tab {
  border: 0;
  border-bottom: 2px solid transparent;
  padding: 7px 12px 9px;
  background: transparent;
  color: #596d61;
  font-size: 13px;
  line-height: 20px;
  cursor: pointer;
}

.preview-tab.is-active {
  color: #157548;
  border-bottom-color: #18a058;
  font-weight: 600;
}

.preview-tab:focus-visible {
  outline: 2px solid #18a058;
  outline-offset: -2px;
}

.preview-frame {
  display: block;
  flex: 1;
  min-height: 0;
  width: 100%;
  border: 0;
}

.preview-state {
  padding: 24px;
  color: #506458;
  font-size: 13px;
}
</style>
