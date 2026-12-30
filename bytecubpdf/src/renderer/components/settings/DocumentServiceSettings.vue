<script setup lang="ts">
defineOptions({
  name: 'DocumentServiceSettings',
})

import { useI18n } from 'vue-i18n'
import { DOCUMENT_SERVICE_REGISTRY } from '@/renderer/components/settings/documentservices/registry'

const { t } = useI18n()
</script>

<template>
  <div class="document-services-page">
    <header class="page-header">
      <h1>{{ t('settings.documentServices.title') }}</h1>
      <p>{{ t('settings.documentServices.description') }}</p>
    </header>

    <div class="service-list">
      <component
        :is="entry.component"
        v-for="entry in DOCUMENT_SERVICE_REGISTRY"
        :key="entry.id"
      />
    </div>
  </div>
</template>

<style scoped>
.document-services-page {
  min-height: 100%;
  padding: 24px 28px 40px;
  background:
    radial-gradient(circle at 92% 0%, rgba(24, 160, 88, 0.06), transparent 34%),
    #fff;
}

.page-header {
  max-width: 860px;
  margin-bottom: 22px;
}

.page-header h1 {
  color: #18212f;
  font-size: 22px;
  font-weight: 600;
  line-height: 1.4;
  letter-spacing: 0.01em;
}

.page-header p {
  margin-top: 6px;
  color: #7a8494;
  font-size: 13px;
  line-height: 1.6;
}

.service-list {
  display: flex;
  flex-direction: column;
  gap: 20px;
  max-width: 860px;
}
</style>
