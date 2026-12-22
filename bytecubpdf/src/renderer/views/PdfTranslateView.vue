<template>
  <n-layout has-sider>
    <n-layout-sider
      collapse-mode="width"
      :collapsed-width="1"
      :width="200"
      :show-collapsed-content=false
      show-trigger
      bordered
    >
      <PdfTsLeftSide 
        :active-function="activeFunctionKey"
        :active-settings="activeSettingsKey"
        @select="handleSidebarSelect"
      />
    </n-layout-sider>
    <n-layout-content>
      <keep-alive include="PdfTsMain,OcrRec">
        <component :is="activeTab === 'function' ? activeFunctionComponent : activeSettingsComponent" />
      </keep-alive>
       
      <DlTranslateResourceModal 
        :filesToDownload= filesToDownload
       />
    </n-layout-content>
  </n-layout>
</template>

<script lang="ts" setup>
import { ref, shallowRef,type Component,nextTick,onMounted,watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import type { DefineComponent } from 'vue'
import { NLayout, NLayoutSider, NLayoutContent,NIcon } from 'naive-ui'
import PdfTsLeftSide from '@/renderer/components/pdftranslate/PdfTsLeftSide.vue' 
import PdfTsMain from '@/renderer/components/pdftranslate/PdfTsMain.vue'
import TermsManager from '@/renderer/components/pdftranslate/TermsManager.vue'
import TranslateHistory from '@/renderer/components/pdftranslate/TranslateHistory.vue'
import OcrRec from '@/renderer/components/pdftranslate/ocr/OcrRec.vue'
import OcrHistory from '@/renderer/components/pdftranslate/ocr/OcrHistory.vue'
// 导入组件DownloadComponent
import DlTranslateResourceModal from '@/renderer/components/download/DlTranslateResourceModal.vue'
import { FileDownloadItem,DownloadProgress } from '@/shared/constants/dfconstants';
// 定义组件映射
type ViewComponent = DefineComponent<{}, {}, any>
const filesToDownload = ref<FileDownloadItem[]>([])
const functionComponents: Record<string, Component> = {
  main: PdfTsMain as ViewComponent,
  history: TranslateHistory as ViewComponent,
  ocrrec: OcrRec as ViewComponent,
  ocrhistory: OcrHistory as ViewComponent
}
const settingsComponents = {
  terms: TermsManager as ViewComponent
}
const activeFunctionKey = ref<keyof typeof functionComponents>('main')
const activeSettingsKey = ref<keyof typeof settingsComponents>('terms')
const activeFunctionComponent = shallowRef(functionComponents[activeFunctionKey.value])
const activeSettingsComponent = shallowRef(settingsComponents[activeSettingsKey.value])
const activeTab = ref<'function' | 'settings'>('function')
const route = useRoute()
const router = useRouter()

const syncPanelFromRoute = () => {
  const panel = route.query.panel
  if (typeof panel !== 'string') return
  if (panel === 'history' && (activeTab.value !== 'function' || activeFunctionKey.value !== 'history')) {
    activeTab.value = 'function'
    activeFunctionKey.value = 'history'
    activeFunctionComponent.value = functionComponents.history
  }
}
watch(() => route.query.panel, syncPanelFromRoute, { immediate: true })

const handleSidebarSelect = (key: string, type: 'function' | 'settings') => {
  activeTab.value = type // 新增这行来切换当前激活的标签页
  if (type === 'function' && key === 'history' && route.query.panel === 'history') {
    // History is recreated on each visit, so remove only the already-consumed locator.
    void router.replace({ name: 'PdfTranslate' })
  } else if (typeof route.query.panel === 'string' && (type !== 'function' || key !== 'history')) {
    void router.replace({ name: 'PdfTranslate' })
  }
// 切换组件；返回主页面或再次进入历史时重新创建对应视图。
nextTick(() => {
    if (type === 'function' && key !== 'history' && activeFunctionKey.value === key && activeFunctionComponent.value === functionComponents[key]) return
    if (type === 'function') {
      activeFunctionKey.value = key as keyof typeof functionComponents
      activeFunctionComponent.value = functionComponents[key as keyof typeof functionComponents]
    } else {
      activeSettingsKey.value = key as keyof typeof settingsComponents
      activeSettingsComponent.value = settingsComponents[key as keyof typeof settingsComponents]
    }
  })
}

onMounted( async () => {
  // 初始化时加载主界面
    filesToDownload.value = await (window as any).window.electronAPI.verifyFileDownloads();
})
</script>

<style scoped>
/* 基础样式 */
.n-layout-sider {
  height: 100%;
}
.n-layout-content {
  padding: 24px;
}
</style>
