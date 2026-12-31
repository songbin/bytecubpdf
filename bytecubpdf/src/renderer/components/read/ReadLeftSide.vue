<script lang="ts" setup>
defineOptions({
  name: 'ReadLeftSide'
})

import { useI18n } from 'vue-i18n'
import { NButton, NFlex, NIcon, NTabs, NTabPane } from 'naive-ui'
import { DocumentAdd, RecordingFilled, ScanAlt } from '@vicons/carbon'

const { t } = useI18n()
const emit = defineEmits<{
  (e: 'select', key: string, tab: 'read' | 'parse'): void
}>()

const handleTabChange = (name: string) => {
  // 选项卡切换时保持各自 tab 当前激活项（与 PdfTsLeftSide 同构：仅切换归组的默认项）
  if (name === 'parse') {
    emit('select', 'parseList', 'parse')
  } else {
    emit('select', 'readMain', 'read')
  }
}

const menuItems = [
  { key: 'readMain', label: t('reading.leftside.readMain'), icon: DocumentAdd, tab: 'read' },
  { key: 'readList', label: t('reading.leftside.readList'), icon: RecordingFilled, tab: 'read' },
  { key: 'parseList', label: t('reading.leftside.parseList'), icon: ScanAlt, tab: 'parse' },
]

defineProps({
  activeRead: {
    type: String,
    default: 'readMain'
  },
  activeParse: {
    type: String,
    default: 'parseList'
  }
})
</script>

<template>
  <div style="margin-right: 13px">
    <n-tabs type="segment" animated @update:value="handleTabChange">
      <n-tab-pane name="read" :tab="t('reading.leftside.readTab')">
        <n-flex vertical>
          <n-button
            v-for="item in menuItems.filter(item => item.tab === 'read')"
            :key="item.key"
            style="justify-content: start; padding-left: 12px"
            :type="activeRead === item.key ? 'primary' : 'default'"
            @click="emit('select', item.key, 'read')"
          >
            <template #icon>
              <n-icon>
                <component :is="item.icon" />
              </n-icon>
            </template>
            {{ item.label }}
          </n-button>
        </n-flex>
      </n-tab-pane>
      <n-tab-pane name="parse" :tab="t('reading.leftside.parseTab')">
        <n-flex vertical>
          <n-button
            v-for="item in menuItems.filter(item => item.tab === 'parse')"
            :key="item.key"
            style="justify-content: start; padding-left: 12px"
            :type="activeParse === item.key ? 'primary' : 'default'"
            @click="emit('select', item.key, 'parse')"
          >
            <template #icon>
              <n-icon>
                <component :is="item.icon" />
              </n-icon>
            </template>
            {{ item.label }}
          </n-button>
        </n-flex>
      </n-tab-pane>
    </n-tabs>
  </div>
</template>
