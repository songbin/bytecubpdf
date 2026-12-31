<template>
  <div class="read-reader">
    <n-tabs v-model:value="tab" type="line" size="small" style="height: 100%">
      <n-tab-pane name="draft" :tab="t('reading.reader.tabDraft')" style="height: 100%; padding: 0;">
        <div ref="draftRef" class="draft-scroll" @mouseup="handleMouseUp">
          <n-empty v-if="!loading && blocks.length === 0" :description="t('reading.reader.noDraft')" style="margin-top: 80px" />
          <n-spin v-if="loading" style="margin-top: 120px" />
          <template v-for="block in blocks" :key="block.index">
            <div :id="`blk-${block.index}`" class="paper-block" :class="{ 'flash': flashIndex === block.index }"
              :data-page="block.page">
              <span class="page-badge" :title="`${t('reading.reader.pageBadge', { n: block.page + 1 })}`">
                {{ block.page + 1 }}
              </span>
              <div class="block-body">
                <template v-if="block.kind === 'text' || block.kind === 'other'">
                  <!-- 管线渲染：行内 $$/\(\) 公式、粗体、内嵌 HTML 表格；块外壳保留锚点 -->
                  <div class="block-text" v-html="renderedHtml[block.index] || ''"></div>
                </template>
                <template v-else-if="block.kind === 'equation'">
                  <div class="block-equation" v-html="renderedHtml[block.index] || ''"></div>
                </template>
                <template v-else-if="block.kind === 'image'">
                  <img v-if="block.imgPath" class="block-img" :src="assetBase + block.imgPath" loading="lazy" alt="" />
                  <p v-for="cap in block.captions" :key="cap" class="block-caption">{{ cap }}</p>
                </template>
                <template v-else-if="block.kind === 'table'">
                  <img v-if="block.imgPath" class="block-img" :src="assetBase + block.imgPath" loading="lazy" alt="" />
                  <div v-else-if="block.html" class="block-table" v-html="block.html"></div>
                  <p v-for="cap in block.captions" :key="cap" class="block-caption">{{ cap }}</p>
                </template>
                <template v-else>
                  <p class="block-text">{{ block.text }}</p>
                </template>
              </div>
            </div>
          </template>
          <div v-if="toolbar.visible" class="sel-toolbar" :style="{ left: `${toolbar.x}px`, top: `${toolbar.y}px` }">
            <n-button size="tiny" quaternary type="primary" @click="ask('explain')">{{ t('reading.reader.explain') }}</n-button>
            <n-button size="tiny" quaternary type="primary" @click="ask('translate')">{{ t('reading.reader.translate') }}</n-button>
            <n-button size="tiny" quaternary type="primary" @click="ask('role')">{{ t('reading.reader.role') }}</n-button>
            <n-button size="tiny" quaternary type="primary" @click="ask('example')">{{ t('reading.reader.example') }}</n-button>
          </div>
        </div>
      </n-tab-pane>
      <n-tab-pane name="source" :tab="t('reading.reader.tabSource')" style="height: 100%; padding: 0;">
        <div class="source-wrap">
          <PdfViewer :file-path="sourcePath" kind="pdf" :page="sourcePage" style="width: 100%; height: 100%" />
          <n-empty v-if="!sourcePath" :description="t('reading.reader.noDraft')" style="margin-top: 80px" />
        </div>
      </n-tab-pane>
      <n-tab-pane name="compare" :tab="t('reading.reader.tabCompare')" style="height: 100%; padding: 0;">
        <div class="draft-scroll">
          <template v-for="block in blocks" :key="`c-${block.index}`">
            <div :id="`cmp-${block.index}`" class="paper-block compare-block" :data-page="block.page">
              <span class="page-badge">{{ block.page + 1 }}</span>
              <div class="block-body">
                <p class="block-text">{{ block.text || block.captions.join(' ') }}</p>
                <div class="compare-row">
                  <n-button size="tiny" tertiary type="primary" :loading="translating[block.index]"
                    @click="translateBlock(block)">
                    {{ t('reading.reader.translateBtn') }}
                  </n-button>
                  <span v-if="translations[block.index]" class="translation">{{ translations[block.index] }}</span>
                </div>
              </div>
            </div>
          </template>
        </div>
      </n-tab-pane>
    </n-tabs>
  </div>
</template>

<script lang="ts" setup>
defineOptions({ name: 'ReadReader' })

import { ref, reactive, nextTick, watch } from 'vue'
import { NTabs, NTabPane, NButton, NEmpty, NSpin, useMessage } from 'naive-ui'
import 'katex/dist/katex.min.css'
import { useI18n } from 'vue-i18n'
import PdfViewer from '@/renderer/components/pdftranslate/PdfViewer.vue'
import { renderBlockText, renderEquationTex, warmupPaperMarkdown } from '@/renderer/utils/paperMarkdown'

export interface PaperBlock {
  index: number
  page: number
  kind: 'text' | 'equation' | 'image' | 'table' | 'other'
  text: string
  tex: string
  imgPath: string
  html: string
  captions: string[]
}

const props = defineProps<{
  blocks: PaperBlock[]
  assetBase: string
  loading: boolean
  sourcePath: string
  translateText: (text: string) => Promise<string>
}>()

const { t } = useI18n()
const message = useMessage()

const tab = ref<'draft' | 'source' | 'compare'>('draft')
const draftRef = ref<HTMLElement | null>(null)
const flashIndex = ref(-1)
const sourcePage = ref(0)
const translations = reactive<Record<number, string>>({})
const translating = reactive<Record<number, boolean>>({})
const toolbar = reactive({ visible: false, x: 0, y: 0, text: '' })

// ===== 管线渲染的块 HTML（text/equation 块按 index 缓存） =====
const renderedHtml = reactive<Record<number, string>>({})

const renderBlocks = async () => {
  const tasks: Array<Promise<void>> = []
  for (const block of props.blocks) {
    if (block.kind === 'text' || block.kind === 'other') {
      tasks.push(renderBlockText(block.text, props.assetBase).then(html => { renderedHtml[block.index] = html }))
    } else if (block.kind === 'equation') {
      const tex = (block.tex || block.text || '').trim()
      tasks.push(renderEquationTex(tex).then(html => { renderedHtml[block.index] = html }))
    }
  }
  await Promise.all(tasks)
}

watch(() => [props.blocks, props.assetBase] as const, () => {
  void renderBlocks()
}, { immediate: true })

// 预热 katex/管线（首帧不阻塞，块渲染时通常已就绪）
warmupPaperMarkdown()

const scrollToPage = async (displayPage: number) => {
  sourcePage.value = displayPage
  tab.value = 'draft'
  const target = props.blocks.find(b => b.page === displayPage - 1)
  if (!target) return
  await nextTick()
  const el = document.getElementById(`blk-${target.index}`)
  el?.scrollIntoView({ behavior: 'smooth', block: 'start' })
  flashIndex.value = target.index
  setTimeout(() => { flashIndex.value = -1 }, 1600)
}

const handleMouseUp = (event: MouseEvent) => {
  const selection = window.getSelection()?.toString().trim() ?? ''
  if (!selection || selection.length < 2) {
    toolbar.visible = false
    return
  }
  const rect = (event.target as HTMLElement)?.getBoundingClientRect?.()
  const container = draftRef.value?.getBoundingClientRect()
  if (!rect || !container) return
  toolbar.x = Math.max(0, rect.left - container.left)
  toolbar.y = Math.max(0, rect.top - container.top + rect.height + 4)
  toolbar.text = selection
  toolbar.visible = true
}

const ask = (mode: 'explain' | 'translate' | 'role' | 'example') => {
  const text = toolbar.text
  toolbar.visible = false
  if (!text) return
  window.dispatchEvent(new CustomEvent('read-assistant-ask', { detail: { text, mode } }))
}

const translateBlock = async (block: PaperBlock) => {
  const text = block.text || block.captions.join(' ')
  if (!text || translating[block.index]) return
  translating[block.index] = true
  try {
    translations[block.index] = await props.translateText(text)
  } catch (error) {
    message.error(error instanceof Error ? error.message : t('errors.common'))
  } finally {
    translating[block.index] = false
  }
}

defineExpose({ scrollToPage })
</script>

<style scoped>
.read-reader { height: 100%; background: #fff; }
.read-reader :deep(.n-tabs-pane-wrapper), .read-reader :deep(.n-tab-pane) { height: 100%; }
.draft-scroll { height: 100%; overflow-y: auto; padding: 16px 20px 80px; position: relative; }
.paper-block { position: relative; padding: 6px 8px 6px 34px; border-radius: 6px; margin-bottom: 4px; }
.paper-block:hover { background: #f7faf8; }
.paper-block.flash { background: #fdf3d8; transition: background 0.4s; }
.page-badge { position: absolute; left: 2px; top: 8px; font-size: 10px; color: #98a2a8; background: #f1f4f2; border-radius: 4px; padding: 1px 5px; }
.block-text { margin: 0; white-space: pre-wrap; line-height: 1.75; font-size: 14px; color: #2a2f33; }
.block-caption { margin: 4px 0 0; font-size: 12px; color: #6b767d; }
.block-img { max-width: 100%; display: block; margin: 6px auto; }
.block-table :deep(table) { border-collapse: collapse; max-width: 100%; }
.block-table :deep(td), .block-table :deep(th) { border: 1px solid #d7dee2; padding: 4px 8px; font-size: 12px; }
.block-equation { overflow-x: auto; }
.sel-toolbar { position: absolute; display: flex; gap: 2px; background: #fff; border: 1px solid #d9e2dc; border-radius: 6px; box-shadow: 0 2px 10px rgba(0,0,0,.12); padding: 2px; z-index: 30; }
.source-wrap { height: 100%; }
.compare-block { border-bottom: 1px dashed #e3e9e5; padding-bottom: 10px; }
.compare-row { display: flex; align-items: flex-start; gap: 8px; margin-top: 6px; }
.translation { font-size: 13px; color: #35604a; line-height: 1.7; white-space: pre-wrap; }
</style>
