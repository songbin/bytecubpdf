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
      <ReadLeftSide
        :active-read="activeReadKey"
        :active-parse="activeParseKey"
        @select="handleSidebarSelect"
      />
    </n-layout-sider>
    <n-layout-content :content-style="showWorkbench ? 'padding:0;height:calc(100vh - 52px);' : 'padding:16px;'">
      <ReadWorkbench v-if="showWorkbench" :key="activeHistoryId" :history-id="activeHistoryId" @close="closeWorkbench" />
      <keep-alive include="ReadMainPanel" v-else>
        <component :is="activeTab === 'read' ? activeReadComponent : activeParseComponent" />
      </keep-alive>
    </n-layout-content>
  </n-layout>
</template>

<script lang="ts" setup>
import { ref, shallowRef, onMounted, onBeforeUnmount, nextTick, type Component } from 'vue'
import type { DefineComponent } from 'vue'
import { NLayout, NLayoutSider, NLayoutContent } from 'naive-ui'
import ReadLeftSide from '@/renderer/components/read/ReadLeftSide.vue'
import ReadMainPanel from '@/renderer/components/read/ReadMainPanel.vue'
import ReadListPanel from '@/renderer/components/read/ReadListPanel.vue'
import ReadParsePanel from '@/renderer/components/read/ReadParsePanel.vue'
import ReadWorkbench from '@/renderer/components/read/ReadWorkbench.vue'

type ViewComponent = DefineComponent<{}, {}, any>

const readComponents: Record<string, Component> = {
  readMain: ReadMainPanel as ViewComponent,
  readList: ReadListPanel as ViewComponent,
}
const parseComponents: Record<string, Component> = {
  parseList: ReadParsePanel as ViewComponent,
}

const activeReadKey = ref<keyof typeof readComponents>('readMain')
const activeParseKey = ref<keyof typeof parseComponents>('parseList')
const activeReadComponent = shallowRef(readComponents[activeReadKey.value])
const activeParseComponent = shallowRef(parseComponents[activeParseKey.value])
const activeTab = ref<'read' | 'parse'>('read')

// 工作台状态：点记录打开时替换主区；关闭回列表
const showWorkbench = ref(false)
const activeHistoryId = ref(0)

const handleSidebarSelect = (key: string, tab: 'read' | 'parse') => {
  activeTab.value = tab
  showWorkbench.value = false
  activeHistoryId.value = 0
  nextTick(() => {
    if (tab === 'read') {
      activeReadKey.value = key as keyof typeof readComponents
      activeReadComponent.value = readComponents[key as keyof typeof readComponents]
    } else {
      activeParseKey.value = key as keyof typeof parseComponents
      activeParseComponent.value = parseComponents[key as keyof typeof parseComponents]
    }
  })
}

const closeWorkbench = () => {
  showWorkbench.value = false
  activeHistoryId.value = 0
}

const openWorkbenchHandler = (event: Event) => {
  const detail = (event as CustomEvent<{ historyId: number }>).detail
  if (!detail?.historyId) return
  showWorkbench.value = true
  activeHistoryId.value = detail.historyId
}

onMounted(() => {
  window.addEventListener('read-open-workbench', openWorkbenchHandler)
  // 兼容旧入口（ReadMainPanel 解析完成自动打开）
  window.addEventListener('read-parse-opened', openWorkbenchHandler)
})
onBeforeUnmount(() => {
  window.removeEventListener('read-open-workbench', openWorkbenchHandler)
  window.removeEventListener('read-parse-opened', openWorkbenchHandler)
})
</script>

<style scoped>
.n-layout-sider { height: 100%; }
</style>
