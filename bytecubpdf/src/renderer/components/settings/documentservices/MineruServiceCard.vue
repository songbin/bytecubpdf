<script setup lang="ts">
defineOptions({
  name: 'MineruServiceCard',
})

import { computed, onMounted, reactive, ref } from 'vue'
import { useI18n } from 'vue-i18n'
import { NButton, NIcon, NInput, NSpin, NSwitch, useMessage } from 'naive-ui'
import {
  AlertCircleOutline,
  DocumentTextOutline,
  KeyOutline,
  LinkOutline,
  OpenOutline,
  RefreshOutline,
} from '@vicons/ionicons5'
import {
  getDocumentServicesSettings,
  saveDocumentServiceSettings,
} from '@/renderer/service/documentServices'
import {
  DEFAULT_MINERU_BASE_URL,
  MAX_DOCUMENT_SERVICE_TOKEN_LENGTH,
  isOfficialMineruBaseUrl,
  normalizeMineruBaseUrl,
  type MineruServiceSettings,
  type SaveMineruSettingsInput,
} from '@/shared/documentServices'

const { t } = useI18n()
const message = useMessage()
const MINERU_GUIDE_URL = 'https://docfable.com/docs/usage/settingsmentor/mineru.html'

const loading = ref(true)
const loadFailed = ref(false)
const saving = ref(false)
const saved = ref<MineruServiceSettings>({
  enabled: true,
  baseUrl: DEFAULT_MINERU_BASE_URL,
  hasApiKey: false,
})
const form = reactive({
  enabled: true,
  baseUrl: DEFAULT_MINERU_BASE_URL,
  apiKey: '',
})
const clearApiKey = ref(false)
const baseUrlError = ref('')
const apiKeyError = ref('')

const hasUnsavedChanges = computed(() => {
  if (loading.value || loadFailed.value) return false
  const currentBaseUrl = normalizeMineruBaseUrl(form.baseUrl) ?? form.baseUrl.trim()
  return (
    form.enabled !== saved.value.enabled ||
    currentBaseUrl !== saved.value.baseUrl ||
    form.apiKey.trim().length > 0 ||
    clearApiKey.value
  )
})

const tokenPlaceholder = computed(() => {
  if (clearApiKey.value && !form.apiKey.trim()) {
    return t('settings.documentServices.mineru.apiKey.clearedPlaceholder')
  }
  if (saved.value.hasApiKey) {
    return t('settings.documentServices.mineru.apiKey.savedPlaceholder')
  }
  return t('settings.documentServices.mineru.apiKey.placeholder')
})

const tokenHelper = computed(() => {
  if (clearApiKey.value && !form.apiKey.trim()) {
    return t('settings.documentServices.mineru.apiKey.clearHelper')
  }
  return t('settings.documentServices.mineru.apiKey.helper')
})

function applySnapshot(snapshot: MineruServiceSettings) {
  saved.value = { ...snapshot }
  form.enabled = snapshot.enabled
  form.baseUrl = snapshot.baseUrl
  form.apiKey = ''
  clearApiKey.value = false
  baseUrlError.value = ''
  apiKeyError.value = ''
}

async function loadSettings() {
  loading.value = true
  loadFailed.value = false
  try {
    const settings = await getDocumentServicesSettings()
    applySnapshot(settings.mineru)
  } catch (error) {
    loadFailed.value = true
    console.error('Failed to load MinerU settings:', error instanceof Error ? error.message : 'unknown error')
  } finally {
    loading.value = false
  }
}

function resetBaseUrl() {
  form.baseUrl = DEFAULT_MINERU_BASE_URL
  baseUrlError.value = ''
}

function handleApiKeyInput(value: string) {
  form.apiKey = value
  apiKeyError.value = ''
  if (value.trim()) clearApiKey.value = false
}

function clearSavedApiKey() {
  clearApiKey.value = true
  form.apiKey = ''
  apiKeyError.value = ''
}

async function openMineruGuide() {
  try {
    const openExternal = window.electronAPI?.openExternal
    if (typeof openExternal !== 'function') {
      throw new Error('open_external_unavailable')
    }
    const opened = await openExternal(MINERU_GUIDE_URL)
    if (opened === false) throw new Error('open_external_failed')
  } catch (error) {
    console.error('Failed to open MinerU guide:', error instanceof Error ? error.message : 'unknown error')
    message.error(t('settings.documentServices.mineru.messages.openGuideError'))
  }
}

function validateForm(): SaveMineruSettingsInput | null {
  baseUrlError.value = ''
  apiKeyError.value = ''

  const baseUrl = normalizeMineruBaseUrl(form.baseUrl)
  if (!baseUrl) {
    baseUrlError.value = t('settings.documentServices.mineru.baseUrl.invalid')
    return null
  }

  const nextToken = form.apiKey.trim()
  if (nextToken.length > MAX_DOCUMENT_SERVICE_TOKEN_LENGTH) {
    apiKeyError.value = t('settings.documentServices.mineru.apiKey.tooLong')
    return null
  }

  const willHaveApiKey =
    nextToken.length > 0 || (!clearApiKey.value && saved.value.hasApiKey)
  if (form.enabled && isOfficialMineruBaseUrl(baseUrl) && !willHaveApiKey) {
    apiKeyError.value = t('settings.documentServices.mineru.apiKey.required')
    return null
  }

  return {
    enabled: form.enabled,
    baseUrl,
    ...(nextToken ? { apiKey: nextToken } : {}),
    ...(clearApiKey.value ? { clearApiKey: true } : {}),
  }
}

async function handleSave() {
  if (saving.value || loading.value || loadFailed.value) return
  const payload = validateForm()
  if (!payload) return

  saving.value = true
  try {
    const settings = await saveDocumentServiceSettings('mineru', payload)
    applySnapshot(settings.mineru)
    message.success(t('settings.documentServices.mineru.messages.saveSuccess'))
  } catch (error) {
    console.error('Failed to save MinerU settings:', error instanceof Error ? error.message : 'unknown error')
    message.error(t('settings.documentServices.mineru.messages.saveError'))
  } finally {
    saving.value = false
  }
}

onMounted(loadSettings)
</script>

<template>
  <article class="service-card" :class="{ 'is-enabled': saved.enabled }">
    <header class="service-header">
      <div class="service-identity">
        <div class="service-icon" aria-hidden="true">
          <n-icon :size="25">
            <DocumentTextOutline />
          </n-icon>
        </div>
        <div class="service-copy">
          <div class="service-name-row">
            <h2>{{ t('settings.documentServices.mineru.name') }}</h2>
            <span class="category-chip">{{ t('settings.documentServices.mineru.category') }}</span>
          </div>
          <p>{{ t('settings.documentServices.mineru.description') }}</p>
        </div>
      </div>

      <div v-if="!loading && !loadFailed" class="status-pill" :class="{ enabled: saved.enabled }">
        <span class="status-dot" aria-hidden="true"></span>
        {{ saved.enabled
          ? t('settings.documentServices.status.enabled')
          : t('settings.documentServices.status.disabled') }}
      </div>
    </header>

    <div v-if="loadFailed" class="load-error">
      <div class="load-error-text">
        <n-icon :size="19"><AlertCircleOutline /></n-icon>
        <span>{{ t('settings.documentServices.loadError') }}</span>
      </div>
      <n-button secondary size="small" :loading="loading" @click="loadSettings">
        {{ t('settings.documentServices.retry') }}
      </n-button>
    </div>

    <template v-else>
      <n-spin :show="loading">
        <div class="service-body">
          <div class="enable-row">
            <div>
              <div class="field-label">{{ t('settings.documentServices.mineru.enable.label') }}</div>
              <p class="field-help">{{ t('settings.documentServices.mineru.enable.description') }}</p>
            </div>
            <n-switch
              v-model:value="form.enabled"
              :disabled="loading || saving"
              aria-label="Enable MinerU"
            />
          </div>

          <div class="divider"></div>

          <div class="field">
            <label class="field-label" for="mineru-base-url">
              {{ t('settings.documentServices.mineru.baseUrl.label') }}
            </label>
            <n-input
              id="mineru-base-url"
              v-model:value="form.baseUrl"
              :placeholder="t('settings.documentServices.mineru.baseUrl.placeholder')"
              :status="baseUrlError ? 'error' : undefined"
              :disabled="loading || saving"
              clearable
              @update:value="baseUrlError = ''"
            >
              <template #prefix>
                <n-icon :size="17"><LinkOutline /></n-icon>
              </template>
              <template #suffix>
                <n-button
                  v-if="form.baseUrl.trim() !== DEFAULT_MINERU_BASE_URL"
                  text
                  size="tiny"
                  type="primary"
                  :disabled="loading || saving"
                  @click="resetBaseUrl"
                >
                  <template #icon>
                    <n-icon><RefreshOutline /></n-icon>
                  </template>
                  {{ t('settings.documentServices.mineru.baseUrl.reset') }}
                </n-button>
              </template>
            </n-input>
            <p v-if="baseUrlError" class="field-error">{{ baseUrlError }}</p>
            <p v-else class="field-help">{{ t('settings.documentServices.mineru.baseUrl.helper') }}</p>
          </div>

          <div class="field">
            <div class="field-label-row">
              <label class="field-label" for="mineru-api-token">
                {{ t('settings.documentServices.mineru.apiKey.label') }}
              </label>
              <span v-if="saved.hasApiKey && !clearApiKey" class="saved-key-badge">
                {{ t('settings.documentServices.mineru.apiKey.saved') }}
              </span>
            </div>
            <n-input
              id="mineru-api-token"
              :value="form.apiKey"
              type="password"
              show-password-on="click"
              :placeholder="tokenPlaceholder"
              :status="apiKeyError ? 'error' : undefined"
              :disabled="loading || saving"
              :input-props="{ autocomplete: 'off', spellcheck: 'false' }"
              @update:value="handleApiKeyInput"
            >
              <template #prefix>
                <n-icon :size="17"><KeyOutline /></n-icon>
              </template>
              <template #suffix>
                <n-button
                  v-if="saved.hasApiKey && !clearApiKey"
                  text
                  size="tiny"
                  :disabled="loading || saving"
                  @click="clearSavedApiKey"
                >
                  {{ t('settings.documentServices.mineru.apiKey.clear') }}
                </n-button>
              </template>
            </n-input>
            <p v-if="apiKeyError" class="field-error">{{ apiKeyError }}</p>
            <p v-else class="field-help">{{ tokenHelper }}</p>
            <div class="guide-row">
              <span class="guide-hint">{{ t('settings.documentServices.mineru.apiKey.guideHint') }}</span>
              <n-button
                text
                text-color="#2563eb"
                size="tiny"
                class="guide-link"
                @click="openMineruGuide"
              >
                <template #icon>
                  <n-icon><OpenOutline /></n-icon>
                </template>
                {{ t('settings.documentServices.mineru.apiKey.guide') }}
              </n-button>
            </div>
          </div>
        </div>

        <footer class="service-footer">
          <div class="unsaved-hint" :class="{ visible: hasUnsavedChanges }">
            <span class="unsaved-dot" aria-hidden="true"></span>
            {{ t('settings.documentServices.status.unsaved') }}
          </div>
          <n-button
            type="primary"
            :loading="saving"
            :disabled="loading || saving || !hasUnsavedChanges"
            @click="handleSave"
          >
            {{ t('settings.documentServices.mineru.actions.save') }}
          </n-button>
        </footer>
      </n-spin>
    </template>
  </article>
</template>

<style scoped>
.service-card {
  overflow: hidden;
  border: 1px solid #e5e9f0;
  border-radius: 14px;
  background: #fff;
  box-shadow: 0 8px 26px rgba(20, 33, 54, 0.05);
  transition: border-color 0.2s ease, box-shadow 0.2s ease;
}

.service-card.is-enabled {
  border-color: rgba(24, 160, 88, 0.3);
  box-shadow: 0 10px 28px rgba(24, 160, 88, 0.07);
}

.service-header {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: 20px;
  padding: 22px 24px 20px;
  background: linear-gradient(180deg, #fbfcfd 0%, #fff 100%);
}

.service-identity {
  display: flex;
  align-items: flex-start;
  gap: 14px;
  min-width: 0;
}

.service-icon {
  display: flex;
  flex: 0 0 auto;
  align-items: center;
  justify-content: center;
  width: 46px;
  height: 46px;
  border: 1px solid #d9eee3;
  border-radius: 12px;
  background: linear-gradient(135deg, #e7f6ee 0%, #f5fbf8 100%);
  color: #168a53;
}

.service-copy {
  min-width: 0;
}

.service-name-row {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 8px;
  min-height: 24px;
}

.service-name-row h2 {
  color: #1b2533;
  font-size: 17px;
  font-weight: 600;
  line-height: 1.4;
}

.category-chip {
  padding: 1px 8px;
  border-radius: 999px;
  background: #f0f2f5;
  color: #667085;
  font-size: 11px;
  line-height: 20px;
}

.service-copy p {
  margin-top: 4px;
  color: #768193;
  font-size: 13px;
  line-height: 1.6;
}

.status-pill {
  display: inline-flex;
  flex: 0 0 auto;
  align-items: center;
  gap: 6px;
  margin-top: 2px;
  padding: 4px 10px;
  border: 1px solid #e7eaf0;
  border-radius: 999px;
  background: #f7f8fa;
  color: #7a8494;
  font-size: 12px;
  line-height: 18px;
  white-space: nowrap;
}

.status-pill .status-dot {
  width: 6px;
  height: 6px;
  border-radius: 50%;
  background: #b3bac6;
}

.status-pill.enabled {
  border-color: #ccebd9;
  background: #f0faf4;
  color: #168a53;
}

.status-pill.enabled .status-dot {
  background: #18a058;
  box-shadow: 0 0 0 3px rgba(24, 160, 88, 0.12);
}

.load-error {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 16px;
  margin: 0 24px 22px;
  padding: 14px 16px;
  border: 1px solid #f3d6d6;
  border-radius: 10px;
  background: #fff8f8;
}

.load-error-text {
  display: flex;
  align-items: center;
  gap: 8px;
  color: #b44b4b;
  font-size: 13px;
}

.service-body {
  padding: 0 24px;
}

.enable-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 24px;
  padding: 2px 0 18px;
}

.divider {
  height: 1px;
  margin-bottom: 20px;
  background: #f0f2f5;
}

.field + .field {
  margin-top: 18px;
}

.field-label-row {
  display: flex;
  align-items: center;
  gap: 8px;
  margin-bottom: 6px;
}

.field-label {
  display: block;
  color: #344054;
  font-size: 13px;
  font-weight: 500;
  line-height: 1.5;
}

.field-label-row .field-label {
  margin-bottom: 0;
}

.field-help {
  margin-top: 5px;
  color: #8a94a6;
  font-size: 12px;
  line-height: 1.55;
}

.enable-row .field-help {
  margin-top: 4px;
}

.field-error {
  margin-top: 5px;
  color: #d03050;
  font-size: 12px;
  line-height: 1.55;
}

.guide-row {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 2px 4px;
  margin-top: 7px;
  line-height: 1.6;
}

.guide-hint {
  color: #8a94a6;
  font-size: 12px;
}

.guide-link {
  padding: 0;
  font-size: 12px;
  font-weight: 500;
  text-decoration: underline;
  text-underline-offset: 2px;
}

.field > .field-label {
  margin-bottom: 6px;
}

.field :deep(.n-input) {
  --n-border-radius: 8px;
}

.field :deep(.n-input-wrapper) {
  padding-left: 10px;
  padding-right: 10px;
}

.field :deep(.n-input__prefix) {
  color: #98a2b3;
}

.saved-key-badge {
  padding: 0 7px;
  border-radius: 999px;
  background: #edf8f2;
  color: #168a53;
  font-size: 11px;
  line-height: 19px;
}

.service-footer {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 16px;
  margin-top: 24px;
  padding: 15px 24px;
  border-top: 1px solid #f0f2f5;
  background: #fbfcfd;
}

.unsaved-hint {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  color: #9a6b17;
  font-size: 12px;
  opacity: 0;
  transition: opacity 0.18s ease;
}

.unsaved-hint.visible {
  opacity: 1;
}

.unsaved-dot {
  width: 6px;
  height: 6px;
  border-radius: 50%;
  background: #e6a23c;
}

@media (max-width: 620px) {
  .service-header {
    flex-direction: column;
    gap: 12px;
  }
}
</style>
