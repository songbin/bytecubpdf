<template>
  <div 
    class="pdf-viewer" 
    ref="viewerRef"
  >
    <div class="pdf-content">
      <img
        v-if="mediaUrl && kind === 'image'"
        :src="mediaUrl"
        :alt="title"
        :style="{ transform: `scale(${scale / 100})`, transformOrigin: 'top left' }"
      />
      <iframe
        v-else-if="mediaUrl && kind === 'pdf'"
        :key="mediaUrl"
        :src="mediaUrl"
        :style="{ transform: `scale(${scale / 100})` }"
      ></iframe>
      <div v-else class="empty">
        <p>文件不存在、已缺失，或不是受控的文档记录。</p>
      </div>
    </div>
  </div>
</template>

<script lang="ts" setup>
defineOptions({
  name: 'PdfViewer'
})

import { computed, ref } from 'vue'
interface Props {
  filePath: string
  /** Only main-process resolved record paths, or trusted legacy storage paths may be shown. */
  kind?: 'pdf' | 'image'
  title?: string
  scale?: number
  /** Optional 1-based page hint appended as #page= for the embedded viewer (T6 spike; graceful when unsupported). */
  page?: number
}

const props = withDefaults(defineProps<Props>(), {
  title: 'PDF 阅读器',
  scale: 100,
  kind: 'pdf',
  page: 0
})
const mediaUrl = computed(() => {
  const value = props.filePath?.trim() ?? ''
  if (!value) return ''
  if (props.kind === 'image') return /^[a-z]:[\\/]/i.test(value) || /^file:\/\//i.test(value) ? value : ''
  if (!/^[a-z]:[\\/]/i.test(value)) return ''
  const normalized = value.replace(/\\/g, '/')
  if (normalized.split('/').some(s => s === '.' || s === '..')) return ''
  const prefix = props.kind === 'image' ? /\.(jpe?g|png)$/i : /\.pdf$/i
  if (!prefix.test(normalized)) return ''
  const encoded = `file:///${normalized.split('/').map((s, i) => i === 0 ? s : encodeURIComponent(s)).join('/')}`
  // 页码片段：内嵌查看器多数支持 #page=N；不支持时仅忽略片段，不影响打开
  return props.kind === 'pdf' && props.page > 0 ? `${encoded}#page=${Math.floor(props.page)}` : encoded
})

const viewerRef = ref<HTMLElement | null>(null)

</script>

<style scoped>
.pdf-viewer {
  position: relative;
  height: 100%;
  display: flex;
  flex-direction: column;
  background: white;
  border-radius: 8px;
  box-shadow: 0 2px 8px rgba(0, 0, 0, 0.1);
  transition: all 0.3s ease;
}

.pdf-viewer.is-maximized {
  position: fixed;
  top: 0;
  left: 0;
  width: 100vw;
  height: 100vh;
  z-index: 9999;
  border-radius: 0;
}

.viewer-header {
  display: flex;
  justify-content: space-between;
  align-items: center;
  /* padding: 12px 16px; */
  border-bottom: 1px solid #e0e0e0;
  background: #fafafa;
}

.viewer-title {
  font-size: 16px;
  font-weight: 500;
  color: #333;
}

.n-button-group {
  margin-left: auto;
}

.pdf-content {
  flex: 1;
  overflow: auto;
  /* padding: 16px; */
}

img {
  display: block;
  max-width: 100%;
  height: auto;
  transition: transform 0.2s;
}
iframe {
  width: 100%;
  height: 100%;
  border: none;
  transform-origin: top left;
  transition: transform 0.2s;
}

.empty {
  display: flex;
  justify-content: center;
  align-items: center;
  height: 100%;
  color: #999;
  font-size: 14px;
}

@media print {
  .viewer-header,
  .n-button-group {
    display: none;
  }
  
  .pdf-content {
    position: absolute;
    top: 0;
    left: 0;
    width: 100%;
    height: 100%;
    padding: 0;
  }
}
</style>