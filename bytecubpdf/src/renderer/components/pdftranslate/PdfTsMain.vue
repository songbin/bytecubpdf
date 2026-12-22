<template>
  <div>
    <n-upload action="http://localhost:8089/pdf/import" :multiple="false" :file-list="store.fileList"
      :data="uploadData" :disabled="isLoading" accept=".pdf,application/pdf" class="upload-area"
      @before-upload="beforeUpload" @finish="handleUploadFinish" @remove="handleRemoveFile" @update:file-list="handleFileChange">
      <n-upload-dragger class="upload-dragger">
        <div style="margin-bottom: 6px">
          <n-icon size="24" :depth="3">
            <CloudUpload />
          </n-icon>
        </div>
        <n-text style="font-size: 14px">
          {{ t('pdfts.main.uploadPdf.introHow') }}
        </n-text>
        <n-p depth="3" style="margin: 4px 0 0 0; font-size: 12px">
          {{ t('pdfts.main.uploadPdf.carefull') }}
        </n-p>
      </n-upload-dragger>
    </n-upload>
    <n-form ref="formRef" label-placement="left" :label-width="90">
      <n-flex vertical :style="{ gap: '8px' }">
        <n-flex class="form-section">
          <n-form-item :label="t('pdfts.main.tsform.sourceLang')" :show-feedback="false" :style="{ marginBottom: 0 }">
            <n-select v-model:value="formData.sourceLang" :options="languages"
              :placeholder="t('pdfts.main.tsform.sourceLangPlaceholder')" filterable size="small" />
          </n-form-item>
          <n-form-item :label="t('pdfts.main.tsform.targetLang')" :show-feedback="false" :style="{ marginBottom: 0 }">
            <n-select v-model:value="formData.targetLang" :options="languages"
              :placeholder="t('pdfts.main.tsform.targetLangPlaceholder')" filterable size="small" />
          </n-form-item>
        </n-flex>
        <n-flex class="form-section" >
          <n-form-item :label="t('pdfts.main.tsform.platform')" :show-feedback="false" :style="{ marginBottom: 0 }">
            <n-select v-model:value="formData.platformId" :options="platforms"
              :placeholder="t('pdfts.main.tsform.platformPlaceholder')" filterable @update:value="handlePlatformChange"
              size="small" />
          </n-form-item>
          <n-form-item :label="t('pdfts.main.tsform.model')" :show-feedback="false" :style="{ marginBottom: 0 }">
            <n-select v-model:value="formData.modelId" :options="models"
              :placeholder="t('pdfts.main.tsform.modelPlaceholder')" filterable size="small" />
          </n-form-item>
           <n-form-item label="模型助手" :show-feedback="false" :style="{ marginBottom: 0 }">
            <n-select v-model:value="formData.assistantId" :options="assistantList"
              placeholder="请选择助手" filterable size="small" />
          </n-form-item>
        </n-flex>
        <n-flex class="form-section" vertical size="small" >
          <n-flex>
            <n-form-item :label="t('pdfts.main.tsform.engine')" :show-feedback="false" :style="{ marginBottom: 0 }">
              <n-tooltip trigger="hover">
                <template #trigger>
                  <n-icon size="large">
                    <HelpCircle />
                  </n-icon>
                </template>
                推荐使用BabelDOC,如果遇到问题切换引擎尝试
              </n-tooltip>
              <n-select v-model:value="formData.engine" :options="translateEngines"
                :placeholder="t('pdfts.main.tsform.enginePlaceholder')" filterable @update:value="handleEngineChange"
                size="small" />
            </n-form-item>
            <n-form-item :label="t('pdfts.main.tsform.thread')" :show-feedback="false" :style="{ marginBottom: 0 }">
              <n-input-number v-model:value="formData.threadCount" style="width: 160px"
                :placeholder="t('pdfts.main.tsform.threadPlaceholder')" size="small" />
            </n-form-item>
            <n-form-item label="启用术语" :show-feedback="false" :style="{ marginBottom: 0 }">
              <n-switch v-model:value="formData.enableTerms" @update:value="handleTermsSwitchChange" size="small" />
            </n-form-item>
          </n-flex>
          <n-flex  v-if="formData.engine === 'babeldoc'"
            style="background-color: #f5f5ff; border-radius: 8px;">
          
          </n-flex>
          <n-flex 
            style="background-color: #f5f5ff; border-radius: 8px;">
           
            <n-form-item label="双语对照" :show-feedback="false" :style="{ marginBottom: 0 }">
              <n-tooltip trigger="hover">
                <template #trigger>
                  <n-icon size="large">
                    <HelpCircle />
                  </n-icon>
                </template>
                启用后将额外生成双语对照pdf
              </n-tooltip>
              <n-switch v-model:value="formData.enableDual" size="small" />
            </n-form-item>
            <n-form-item label="扫描检测" :show-feedback="false" :style="{ marginBottom: 0 }">
              <n-tooltip trigger="hover">
                <template #trigger>
                  <n-icon size="large">
                    <HelpCircle />
                  </n-icon>
                </template>
                当前无法翻译扫描版pdf,开启后可以简单判断下当前是不是扫描版pdf
              </n-tooltip>
              <n-switch v-model:value="formData.verifyScanned" size="small" />
            </n-form-item>
            <n-form-item  v-if="formData.engine === 'babeldoc'" label="消除重影" :show-feedback="false" :style="{ marginBottom: 0 }">
              <n-tooltip trigger="hover">
                <template #trigger>
                  <n-icon size="large">
                    <HelpCircle />
                  </n-icon>
                </template>
                如果翻译后的文档有重影，可以开启这个试一试
              </n-tooltip>
              <n-switch v-model:value="formData.enableOCR" size="small" />
            </n-form-item>
            <n-form-item  v-if="formData.engine === 'babeldoc'" label="翻译表格" :show-feedback="false" :style="{ marginBottom: 0 }">
              <n-tooltip trigger="hover">
                <template #trigger>
                  <n-icon size="large">
                    <HelpCircle />
                  </n-icon>
                </template>
                翻译表格文本（实验性）
              </n-tooltip>
              <n-switch v-model:value="formData.enableTable" size="small" />
            </n-form-item>
            <n-form-item  v-if="formData.engine === 'babeldoc'" label="禁用富文本" :show-feedback="false" :style="{ marginBottom: 0 }">
              <n-tooltip trigger="hover">
                <template #trigger>
                  <n-icon size="large">
                    <HelpCircle />
                  </n-icon>
                </template>
                是否禁用富文本翻译（可能有助于提高某些 PDF 的兼容性）
              </n-tooltip>
              <n-switch v-model:value="formData.disableRichText" size="small" />
            </n-form-item>
            <n-form-item  v-if="formData.engine === 'babeldoc'" label="优化体积" :show-feedback="false" :style="{ marginBottom: 0 }">
              <n-tooltip trigger="hover">
                <template #trigger>
                  <n-icon size="large">
                    <HelpCircle />
                  </n-icon>
                </template>
                开启后生成PDF生成速度快，文件体积大幅缩小，较低概率会出现字体问题
              </n-tooltip>
              <n-switch v-model:value="formData.enableClean" size="small" />
            </n-form-item>

          </n-flex>
        </n-flex>
        <n-flex justify="end">
          <n-text :type="backendReady ? 'success' : 'warning'" size="small">
            <n-icon v-if="!backendReady" :depth="1">
              <svg viewBox="0 0 24 24" width="14" height="14">
                <path fill="currentColor"
                  d="M12 2C6.48 2 2 6.48 2 12s4.48 10 10 10 10-4.48 10-10S17.52 2 12 2zm1 15h-2v-2h2v2zm0-4h-2V7h2v6z" />
              </svg>
            </n-icon>
            <n-icon v-else color="#19be6b">
              <CheckmarkCircle />
            </n-icon>
            <!-- {{ backendReady ? '服务已就绪' : '服务启动中...' }} -->

            {{ backendReady ? `服务已就绪` : `服务启动中...（${formatDuration(duration)}）` }}

          </n-text>
          
          <n-button v-if="errors.length > 0" attr-type="button" size="small" type="error" @click="showErrorDialog = true">
            <template #icon>
              <n-icon>
                <AlertCircle />
              </n-icon>
            </template>
            错误 ({{ errors.length }})
          </n-button>
          <n-button attr-type="button" size="small" type="success" @click="handleTranslate" :disabled="isLoading">
            {{ t('pdfts.main.tsform.buttons.translate') }}
          </n-button>
           <n-button attr-type="button" size="small" type="info" @click="toChatPdf"  >
           和PDF对话
          </n-button>
          <n-button attr-type="button" size="small" type="error" @click="handleAbort" :disabled="!isLoading">
            {{ t('pdfts.main.tsform.buttons.stop') }}
          </n-button>
        </n-flex>
        <TranslationResultCard
          :result="resultView.result"
          :history-save="resultView.historySave"
          :total-seconds="completedSeconds"
          @preview="openPreview"
          @history="goToTranslationHistory"
          @retry-save="retryHistorySave"
        />
        <n-flex v-if="statusMessage && !resultView.result" justify="center">
          <div class="status-message" :class="statusClass">
            <span>{{ statusMessage }}</span>
            <n-progress v-if="statusClass === 'processing'" type="line" :percentage="progressPercentage" indicator-placement="inside"
              :status="statusClass === 'error' ? 'error' : 'default'" :processing="statusClass === 'processing'" />
          </div>
        </n-flex>
        <n-alert v-if="resultView.notice" type="warning" :show-icon="true" :bordered="false">
          {{ resultView.notice }}
        </n-alert>

        <!-- 新增日志显示区域 -->
        <n-flex justify="center">
          <div class="log-container">
            <n-infinite-scroll style="height: 100px">
              <n-log ref="logRef" :log="pluginLogs.join('\n')" />
            </n-infinite-scroll>
          </div>
        </n-flex>

      </n-flex>
    </n-form>

   
     
      <HelpFloatButton url="https://www.docfable.com/docs/usage/translatementor/translatepdf.html" />
      <PdfPreviewModal
        v-model:show="previewVisible"
        :documents="resultView.result?.documents ?? []"
        :initial-kind="previewKind"
      />
      <DlTranslateResourceModal 
        :filesToDownload= filesToDownload
       />

      <n-modal v-model:show="showErrorDialog">
        <n-card
          style="width: 600px; max-height: 500px;"
          :bordered="false"
          size="huge"
          role="dialog"
          aria-modal="true"
          closable
          @close="showErrorDialog = false"
        >
          <template #header>
            翻译错误详情 - 共 {{ errors.length }} 条错误
          </template>
          <n-scrollbar style="max-height: 400px;">
            <div v-if="errors.length > 0">
              <n-list hoverable clickable>
                <n-list-item v-for="(error, index) in errors" :key="index">
                  <n-text type="error">{{ index + 1 }}. {{ error }}</n-text>
                </n-list-item>
              </n-list>
            </div>
            <n-empty v-else description="暂无错误信息" />
          </n-scrollbar>
        </n-card>
      </n-modal>
  </div>
</template>

<script lang="ts" setup>
defineOptions({
  name: 'PdfTsMain'
})
import { useRouter } from 'vue-router';
import TranslationResultCard from './TranslationResultCard.vue';
import PdfPreviewModal from './PdfPreviewModal.vue';
import { usePdfTranslationResult } from '@/renderer/service/translate/PdfTranslationResult';
import type { TranslationHistoryRecord } from '@/shared/pdfTranslateResult';
import HelpFloatButton from '@/renderer/components/common/HelpFloatButton.vue'
import {
  NTooltip,
  NSwitch,
  NLog,
  NInfiniteScroll,
  useDialog,
  useMessage,
  NUpload,
  NInputNumber,
  NUploadDragger,
  NFlex,
  NText,
  NIcon,
  NP,
  NForm,
  NFormItem,
  NButton,
  NSelect,
  NProgress,
  NModal,
  NCard,
  NList,
  NListItem,
  NSpace,
  NScrollbar,
  NEmpty,
  NAlert,
} from 'naive-ui';
import type { UploadFileInfo } from 'naive-ui';
import { CloudUpload } from '@vicons/carbon';
import { useI18n } from 'vue-i18n';
import { CheckmarkCircle, HelpCircle, AlertCircle } from '@vicons/ionicons5';
import axios from 'axios';
import { ref, onMounted, watch, nextTick } from 'vue';
import { LlmModelManager } from '@/renderer/service/manager/LlmModelManager';
import PdfTsIndexDb from '@/renderer/service/indexdb/PdfTsIndexDb';
import { fetchEventSource } from '@microsoft/fetch-event-source';
import { translateTermManager } from '@/renderer/service/manager/TranslateTermManager';
import { usePdfTranslateStore } from '@/renderer/stores/modules/PdfTranslateStore'
import { termsService } from '@/renderer/service/translate/TermsService';
import { TranslateHistoryManager } from '@/renderer/service/manager/TranslateHistoryManager';
// 导入组件DownloadComponent
import DlTranslateResourceModal from '@/renderer/components/download/DlTranslateResourceModal.vue'
import { FileDownloadItem,DownloadProgress } from '@/shared/constants/dfconstants';
import { storeToRefs } from 'pinia'
import {assistantService} from '@/renderer/service/AssistantService'
import {AssistantOption} from '@/renderer/model/assistant/AssistantOption'
import {Assistant} from '@/renderer/model/assistant/AssistantDb'
const historyManager = new TranslateHistoryManager();
const filesToDownload = ref<FileDownloadItem[]>([])
const { t } = useI18n();
const router = useRouter();
const previewVisible = ref(false);
const previewKind = ref<'mono' | 'dual'>('mono');
const completedSeconds = ref(0);
const resultSession = usePdfTranslationResult({
  createHistory: (record: TranslationHistoryRecord) => historyManager.createHistory(record),
});
const { view: resultView } = resultSession;
const dialog = useDialog();
const llmManager = new LlmModelManager();
const pdfTsIndexDb = new PdfTsIndexDb();
const message = useMessage();
const uploadData = ref<Record<string, any>>({});
const showErrorDialog = ref(false);
import { UPLOAD_BIZ } from '@/renderer/constants/appconfig'
//是否在翻译前先进行扫描版检测
const verifyScanned = ref(false)
const assistantList = ref<AssistantOption[]>([])
// 数据绑定
const formData = ref({
  sourceLang: '',
  targetLang: '',
  platformId: '',
  modelId: '',
  assistantId: '',
  engine: 'babeldoc',
  threadCount: 32,
  enableTerms: false, // 新增术语开关字段
  maxPages: 0, // 新增每页最大页数字段
  enableOCR: false,  // 新增OCR识别字段
  disableRichText: false,  // 新增禁用富文字段
  enableTable: true,  // 新增表格翻译字段
  enableDual: true,  // 新增双语对照字段
  verifyScanned:true,//是否开启扫描版检测
  enableClean: true,  // 新增skip_clean字段

});
const store = usePdfTranslateStore()
const {
  statusClass,
  progressPercentage,
  statusMessage,
  isLoading,
  progressVisible,
  errorMessage,
  abortController,
  startTime,
  startCheckTime,
  currentTaskId,
  errors
} = storeToRefs(store)

// 平台和模型数据
const platforms = ref<Array<{ value: string; label: string }>>([]);
const models = ref<Array<{ value: string; label: string }>>([]);
import { backendReady, startCheckingBackendStatus, duration, formatDuration } from '@/renderer/service/backendStatus';
const loadAssistantList = async () => {
  const assistants = await assistantService.getAllAssistants()
  assistantList.value = assistants.map((assistant: Assistant): AssistantOption => {
    return {
      label: assistant.name,
      value: assistant.id.toString(),
    };
  });
}
// 初始化平台数据
onMounted(async () => {
  try {
    // 初始化日志监听
    initLogListener();
    console.log('加载配置开始'); // 添加日志
    const cacheDir = await (window as any).window.electronAPI?.getCacheDirPath();
    uploadData.value = { cache_dir: cacheDir , biz: UPLOAD_BIZ.ocr};
    await pdfTsIndexDb;
    const config = await pdfTsIndexDb.getConfig();
  if (config) {
        formData.value = {
          sourceLang: config.sourceLang || '',
          targetLang: config.targetLang || '',
          platformId: config.platformId || '',
          assistantId: config.assistantId || '',
          modelId: config.modelId || '',
          engine: config.engine || '',
          threadCount: config.threadCount || 4,
          enableTerms: config.enableTerms || false,
          maxPages: config.maxPages || 0, // 新增每页最大页数字段
          enableOCR:  false,  // 新增OCR识别字段
          disableRichText: config.disableRichText || false,  // 新增富文字段
          enableTable: config.enableTable || true,  // 新增表格翻译字段
          enableDual: config.enableDual || false,  // 新增双语对照字段
          verifyScanned: config.verifyScanned || true,
          enableClean: config.enableClean || true,  // 新增优化体积字段
        };
      if (config.platformId) {
        await handlePlatformChange(config.platformId);
      }
    }
    const platformList = await llmManager.getPlatforms();
    platforms.value = platformList.map((p) => ({
      value: p.id,
      label: p.platformName,
    }));

    // 如果IndexedDB没有选中记录，默认选中第一个平台
    if (!config || !config.platformId) {
      if (platformList.length > 0) {
        formData.value.platformId = platformList[0].id;
        await handlePlatformChange(platformList[0].id);
      }
    }

    await loadAssistantList()
  } catch (error) {
    console.error('加载配置失败:', error);
  }
  startCheckingBackendStatus();
});
const initLogListener = () => {
  try {
    pluginLogs.value = [];
    let timer: number;

    const fetchLogs = async () => {
      try {
        const logs = await (window as any).window.electronAPI?.getPluginLogs();
        const logsArray = Array.isArray(logs) ? logs : [logs];
        const stringLogs = logsArray.map(log => String(log));
        pluginLogs.value = stringLogs.slice(-1000); // 限制最多1000条日志
      } catch (error) {
        console.error('获取日志时出错:', error);
      }
    };

    // 立即获取一次日志
    fetchLogs();

    // 设置定时器，每1秒获取一次日志
    timer = window.setInterval(fetchLogs, 1000);
  } catch (error) {
    console.error('初始化日志监听失败:', error);
  }
};
// 监听表单数据变化并保存到本地数据库
watch(
  formData,
  async (newValue) => {
    await pdfTsIndexDb.saveConfig({
      id: 'currentConfig',
      sourceLang: newValue.sourceLang,
      targetLang: newValue.targetLang,
      platformId: newValue.platformId,
      assistantId: newValue.assistantId,
      modelId: newValue.modelId,
      engine: newValue.engine,
      threadCount: newValue.threadCount,
      enableTerms: newValue.enableTerms, // 新增
      maxPages: newValue.maxPages, // 新增
      enableOCR: newValue.enableOCR, // 新增
      disableRichText: newValue.disableRichText, // 新增
      enableTable: newValue.enableTable, // 新增
      enableDual: newValue.enableDual, // 新增
      verifyScanned: newValue.verifyScanned, // 新增
      enableClean: newValue.enableClean, // 新增
    });
  },
  { deep: true }
);

// 处理平台切换
const handlePlatformChange = async (platformId: string) => {
  const modelList = await llmManager.getModelsByPlatform(platformId);
  models.value = modelList.map((m) => ({
    value: m.id,
    label: m.name,
  }));
  if (modelList.length > 0) {
    const currentModelId = formData.value.modelId;
    const modelExists = modelList.some(m => m.id === currentModelId);
    if (!modelExists) {
      formData.value.modelId = modelList[0].id;
    }
  } else {
    formData.value.modelId = '';
  }
};

// 文件上传相关方法
const beforeUpload = async (data: { file: UploadFileInfo; fileList: UploadFileInfo[] }) => {
  const file = data.file.file;
  if (!file) return false;
  const isPDF =
    ['application/pdf', 'application/x-pdf', 'application/acrobat'].includes(file.type) ||
    file.name.toLowerCase().endsWith('.pdf');
  if (!isPDF) {
    message.error('仅支持 PDF 文件格式');
    return false;
  }
  const uploadDir = await (window as any).window.electronAPI?.getUploadDirPath();
  const fullPath = await (window as any).window.electronAPI?.pathJoin(uploadDir, file.name);
  console.log('完整路径:', fullPath);
  if (fullPath.length > 250) {
    dialog.warning({
      title: '路径过长',
      content: `上传保存路径太长（${fullPath.length}/250），可以在设置-存储里修改文件存储路径以缩短路径。`,
      positiveText: '去设置',
      negativeText: '取消',
      onPositiveClick: () => {
        router.push({ 
          path: '/settings',
          query: { panel: 'storage' }
        });
      }
    });
    store.setFileList([]);
    return false;
  }
  return true;
};

const LocalStorageUtil = {
  setPendingTranslation(filePath: string) {
    localStorage.setItem('pendingTranslation', filePath);
  },
  getPendingTranslation() {
    return localStorage.getItem('pendingTranslation');
  },
  clearPendingTranslation() {
    localStorage.removeItem('pendingTranslation');
  },
};

const handleUploadFinish = ({ file, event }: { file: UploadFileInfo; event?: ProgressEvent }) => {
  const response = (event?.target as XMLHttpRequest)?.response;
  try {
    const result = JSON.parse(response);
    if (result.code === 200) {
      message.success(`${file.name} 上传成功`);
      resetForSelection();
      LocalStorageUtil.setPendingTranslation(result.data);
      store.setFileList([file]);
    } else {
      message.error(result.msg || '文件上传失败');
    }
    return file;
  } catch (error) {
    console.error('解析上传响应失败:', error);
    message.error('上传响应解析失败');
    return file;
  }
};

const handleFileChange = (newFileList: UploadFileInfo[]) => {
  const next = newFileList.length > 0 ? [newFileList[newFileList.length - 1]] : [];
  // Upload completion can replace the item object without changing its id.
  const changed = next.length === 0 || !next.some(item => item.id === store.fileList[0]?.id);
  store.setFileList(next);
  if (changed) resetForSelection();
};

const handleRemoveFile = () => {
  store.setFileList([]);
  LocalStorageUtil.clearPendingTranslation();
  resetForSelection();
  progressPercentage.value = 0;
  statusMessage.value = '';
  statusClass.value = '';
  errorMessage.value = '';
  store.clearErrors();
};

const resetForSelection = () => {
  void stopActiveRequest();
  resultSession.invalidate();
  LocalStorageUtil.clearPendingTranslation();
  completedSeconds.value = 0;
  store.setTranslatedText('');
  store.setIsTranslationCompleted(false);
  previewVisible.value = false;
  progressPercentage.value = 0;
  statusMessage.value = '';
  statusClass.value = '';
  errorMessage.value = '';
  store.clearErrors();
};

const handleUploadError = ({ file, event }: { file: UploadFileInfo; event?: ProgressEvent }) => {
  message.error(`${file.name} 上传失败`);
  console.error('上传错误:', event);
  if (file.id === store.fileList[0]?.id) {
    store.setFileList([]);
    resetForSelection();
  }
  return file;
};

// 翻译引擎选项
const languages = [
  { value: 'zh', label: t('pdfts.main.languages.zh') },
  { value: 'zh-TW', label: t('pdfts.main.languages.zh-TW') },
  { value: 'en', label: t('pdfts.main.languages.en') },
  { value: 'fr', label: t('pdfts.main.languages.fr') },
  { value: 'de', label: t('pdfts.main.languages.de') },
  { value: 'ja', label: t('pdfts.main.languages.ja') },
  { value: 'ko', label: t('pdfts.main.languages.ko') },
  { value: 'ru', label: t('pdfts.main.languages.ru') },
  { value: 'es', label: t('pdfts.main.languages.es') },
  { value: 'it', label: t('pdfts.main.languages.it') },
  { value: 'am', label: '阿姆哈拉语' },
  { value: 'ar', label: '阿拉伯语' },
  { value: 'bn', label: '孟加拉语' },
  { value: 'bg', label: '保加利亚语' },
  { value: 'chr', label: '切罗基语' },
  { value: 'el', label: '希腊语' },
  { value: 'gu', label: '古吉拉特语' },
  { value: 'iw', label: '希伯来语' },
  { value: 'hi', label: '印地语' },
  { value: 'kn', label: '卡纳达语' },
  { value: 'ml', label: '马拉雅拉姆语' },
  { value: 'mr', label: '马拉地语' },
  { value: 'sr', label: '塞尔维亚语' },
  { value: 'ta', label: '泰米尔语' },
  { value: 'te', label: '泰卢固语' },
  { value: 'th', label: '泰语' },
  { value: 'ur', label: '乌尔都语' },
  { value: 'uk', label: '乌克兰语' }
];
const translateEngines = [
  { value: 'pdfmath', label: 'PDFMath 1.x' },
  { value: 'babeldoc', label: 'BabelDOC' },
];
const handleEngineChange = (value: string) => {
  if (value === 'pdfmath') {
     
  }
};
// 格式化请求数据
const formatRequestData = async (config = { ...formData.value }) => {
  let apiKey = '';
  let baseUrl = '';
  let protocolType = '';

  if (config.platformId) {
    const platform = await llmManager.getPlatformBasicInfo(config.platformId);
    if (platform) {
      apiKey = platform.apiKey || '';
      baseUrl = platform.apiUrl || '';
      protocolType = platform.protocolType || '';
    }
  }

  const cacheDir = await (window as any).window.electronAPI?.getCacheDirPath()
  // 获取术语列表并格式化
  let termsResponse = null
  if (config.enableTerms) {
    termsResponse = await termsService.getTerms().catch(err => {
      console.error('获取术语列表失败:', err);
      return new Map();
    });
  }

  // console.log('获取的术语列表:', termsResponse); // 打印获取的术语列表
  const assistant = await assistantService.getAssistantByIdString(config.assistantId)
  const system_prompt = assistant?.prompt_content || ''
  return {
    sourceLanguage: config.sourceLang,
    targetLanguage: config.targetLang,
    platform: protocolType,
    system_prompt: system_prompt,
    model: config.modelId,
    translate_engine: config.engine,
    threads: config.threadCount,
    apiKey: apiKey,
    file_path: LocalStorageUtil.getPendingTranslation(),
    base_url: baseUrl,
    cache_dir: cacheDir, // 添加缓存目录到请求数据中
    term_dict: termsResponse,
    max_pages: config.maxPages, // 新增每页最大页数字段
    enable_ocr: config.enableOCR,  // 新增OCR识别字段
    disable_rich_text: config.disableRichText,  // 新增富文字段
    enable_table: config.enableTable,  // 新增表格翻译字段
    enbale_dual: config.enableDual,  // 保持后端契约拼写
    enable_clean: config.enableClean,  // 新增优化体积字段
  };
};
const openPreview = (kind: 'mono' | 'dual') => {
  if (!resultView.result?.documents.some(doc => doc.kind === kind)) return;
  previewKind.value = kind;
  previewVisible.value = true;
};
const goToTranslationHistory = async () => {
  const id = resultSession.historyIdFor();
  if (id == null) return;
  await router.push({ name: 'PdfTranslate', query: { panel: 'history', historyId: String(id) } });
};
const retryHistorySave = async () => {
  await resultSession.retrySave();
  if (resultView.historySave === 'failed') message.warning(t('pdfts.main.results.stillNotSaved'));
};

const toChatPdf = () => {
  router.push({ name: 'MainChat' })
}
// 修改翻译完成的处理逻辑
// 开始翻译任务
const handleTranslate = async () => {
 
  console.log('开始翻译任务');
  store.clearErrors();
  filesToDownload.value = await window.electronAPI.verifyFilePathDownloads();
  if (filesToDownload.value.length > 0) {
    filesToDownload.value = await window.electronAPI.verifyFileDownloads();
    return
  }
  if (store.fileList.length === 0 || !LocalStorageUtil.getPendingTranslation()) {
    message.error('请先上传PDF文件');
    return;
  }

  // 新增API Key检查
  if (formData.value.platformId) {
    const platform = await llmManager.getPlatformBasicInfo(formData.value.platformId);
    if(!platform){
      message.error('当前平台不存在，请先完成配置');
      return;
    }
    // 硅基免费平台不需要API Key和API URL配置
    if (platform.protocolType !== 'siliconflowfree' && (!platform?.apiUrl || !platform?.apiKey)) {
      message.error('当前平台未配置API地址或密钥，请先完成配置');
      dialog.warning({
        title: t('pdfts.main.platformConfigIncomplete'),
        content: t('pdfts.main.platformConfigIncompleteDesc'),
        positiveText: t('pdfts.main.goToSettings'),
        negativeText: t('pdfts.main.cancel'),
        onPositiveClick: () => {
          router.push({
            path: '/settings/model',
            query: { platformId: formData.value.platformId }
          });
        }
      });
      return;
    }
  }
  if(!formData.value.verifyScanned){
    await startTranslate()
  }else{
    // 使用post调用接口验证PDF
    const postData = {
      file_path: LocalStorageUtil.getPendingTranslation()
    }
     
    axios.post('http://localhost:8089/pdf/verifypdf', postData)
      .then(async (response) => {
        const { code, msg } = response.data;
        if (code === 4003) {
          // 不是扫描版，继续翻译流程
              dialog.success({
              title: '扫描件提醒',
              content: '检测到本pdf可能是扫描件(扫描件无法翻译),如确认非扫描件请继续翻译',
              positiveText: '继续',
              negativeText: '暂不翻译',
              maskClosable: false,
              onEsc: () => {
                message.success('暂不翻译')
              },
              onPositiveClick: async () => {
                setTimeout(async () => {
                  await startTranslate();
                }, 0);
              }
            })
        } else {
          await startTranslate()
        }
      })
      .catch(async error => {
        await startTranslate();
        console.error('验证PDF错误:', error);
      });
  }

};
interface ActiveTask {
  readonly id: number
  readonly controller: AbortController
  readonly taskId: string
  active: boolean
}
let activeTask: ActiveTask | null = null

const stopActiveRequest = async () => {
  const task = activeTask
  activeTask = null
  resultSession.cancel(task?.id)
  if (!task) return
  task.active = false
  store.setCurrentTaskId('')
  store.setAbortController(null)
  store.setIsLoading(false)
  // Notify the backend before aborting the stream, while retaining its task_id.
  if (task.taskId) {
    try {
      await axios.post('http://localhost:8089/pdf/cancel_translate', { task_id: task.taskId })
    } catch (error) {
      console.error('调用取消API失败:', error)
    }
  }
  task.controller.abort()
}

const startTranslate = async () => {
  const submittedForm = { ...formData.value };
  await stopActiveRequest()
  const platformId = submittedForm.platformId || ''
  const modelId = submittedForm.modelId || ''
  const [platformInfo, modelInfo] = await Promise.all([
    platformId ? llmManager.getPlatformBasicInfo(platformId).catch(() => null) : Promise.resolve(null),
    platformId && modelId ? llmManager.getModel(platformId, modelId).catch(() => null) : Promise.resolve(null),
  ])
  const platformName = platformInfo?.platformName || ''
  const modelName = modelInfo?.name || modelId
  const taskId = resultSession.begin({
    subject: store.fileList[0]?.name || LocalStorageUtil.getPendingTranslation()?.replace(/\\/g, '/').split('/').pop() || '',
    sourceLanguage: submittedForm.sourceLang || '',
    targetLanguage: submittedForm.targetLang || '',
    platformId,
    platformName,
    modelId,
    modelName,
    engine: submittedForm.engine || '',
    expectedDual: submittedForm.enableDual === true,
  })
  const controller = new AbortController()
  const task: ActiveTask = { id: taskId.id, controller, taskId: '', active: true }
  activeTask = task
  store.setAbortController(controller)
  store.setIsLoading(true)
  store.setProgressVisible(true)
  store.setProgressPercentage(0)
  store.setStartTime(Date.now())
  store.setStatusMessage('正在初始化翻译任务...')
  store.setStatusClass('processing')
  completedSeconds.value = 0
  store.setIsTranslationCompleted(false)

  try {
    const body = await formatRequestData(submittedForm)
    if (!task.active || activeTask !== task) return
    await fetchEventSource('http://localhost:8089/pdf/translate', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(body),
      signal: controller.signal,
      openWhenHidden: true,
      async onopen(response) {
        if (!task.active || activeTask !== task) {
          throw new DOMException('任务已结束', 'AbortError')
        }
        if (!response.ok) throw new Error(`服务器返回错误状态 (${response.status})`)
        if (!response.headers.get('content-type')?.toLowerCase().startsWith('text/event-stream')) {
          throw new Error('翻译服务未返回事件流')
        }
      },
      onmessage(event) {
        if (!task.active || activeTask !== task) return
        let data: any
        try {
          data = JSON.parse(event.data)
        } catch {
          store.setErrorMessage('翻译服务返回了无法解析的消息')
          store.setStatusMessage('⚠️ 翻译失败：无法解析服务消息')
          store.setStatusClass('error')
          return
        }
        if (data.errors && Array.isArray(data.errors) && data.errors.length > 0) {
          store.clearErrors()
          store.addErrors(data.errors)
        }
        if (data.status === 'task_started') {
          if (typeof data.task_id === 'string' && data.task_id) task.taskId = data.task_id
          store.setCurrentTaskId(task.taskId)
          return
        }
        if (data.status === 'processing') {
          const timeUsed = Math.floor((Date.now() - startTime.value) / 1000)
          const remainingTime = data.progress > 0 ? Math.floor((100 - data.progress) * timeUsed / data.progress) : 0
          if (data.core === 'pdfmath') {
            if (data.progress >= 90) {
              store.setStatusMessage('正在生成翻译文件...')
            } else {
              store.setStatusMessage(`已翻译 ${data.progress}% | 用时 ${timeUsed}s | 剩余约 ${remainingTime}s`)
            }
          } else if (data.core === 'babeldoc') {
            const stage = data.stage || '未知阶段'
            const currentPage = data.current_page || '?'
            const totalPages = data.total_pages || '?'
            store.setStatusMessage(`已翻译 ${data.progress}% | ${stage}(${currentPage}/${totalPages}) | 用时 ${timeUsed}s`)
          }
          store.setProgressPercentage(data.progress)
          store.setStatusClass('processing')
          return
        }
        if (data.status === 'completed') {
          const elapsed = Math.max(1, Math.floor((Date.now() - startTime.value) / 1000))
          if (!resultSession.finish(task.id, data.result, elapsed, [...errors.value])) {
            task.active = false
            resultSession.cancel(task.id)
            store.setIsLoading(false)
            store.setAbortController(null)
            store.setCurrentTaskId('')
            const failure = resultView.notice || '翻译服务未返回可预览的结果'
            store.setErrorMessage(failure)
            store.setStatusMessage(`⚠️ ${failure}`)
            store.setStatusClass('error')
            controller.abort()
            return
          }
          task.active = false
          store.setIsLoading(false)
          store.setAbortController(null)
          store.setCurrentTaskId('')
          completedSeconds.value = elapsed
          if (resultView.result) {
            store.setTranslatedText(JSON.stringify(data.result))
            store.setIsTranslationCompleted(true)
            store.setProgressPercentage(100)
              store.setStatusMessage('')
              store.setStatusClass('success')
          }
          controller.abort()
          return
        }
        if (data.status === 'error') {
          task.active = false
          resultSession.cancel(task.id)
          const errorText = data.message || data.error || '翻译失败'
          store.setIsLoading(false)
          store.setAbortController(null)
          store.setCurrentTaskId('')
          store.setErrorMessage(errorText)
          store.setStatusMessage(`⚠️ 翻译失败: ${errorText}`)
          store.setStatusClass('error')
          controller.abort()
        }
      },
      onerror(err) {
        if (!task.active || activeTask !== task) throw err
        task.active = false
        resultSession.cancel(task.id)
        store.setIsLoading(false)
        store.setErrorMessage(err instanceof Error ? err.message : String(err))
        store.setStatusMessage(`⚠️ 连接服务器失败: ${err instanceof Error ? err.message : String(err)}`)
        store.setStatusClass('error')
        store.setAbortController(null)
        store.setCurrentTaskId('')
        throw err
      },
      onclose() {
        if (!task.active || activeTask !== task) return
        task.active = false
        resultSession.cancel(task.id)
        store.setIsLoading(false)
        store.setAbortController(null)
        store.setCurrentTaskId('')
        store.setStatusMessage('⚠️ 翻译连接已结束，但尚未收到完成结果，请到翻译历史确认。')
        store.setStatusClass('error')
      },
    })
  } catch (error) {
    if (task.active && activeTask === task) {
      task.active = false
      resultSession.cancel(task.id)
      store.setIsLoading(false)
      store.setAbortController(null)
      store.setCurrentTaskId('')
      store.setStatusClass('error')
      store.setErrorMessage(error instanceof Error ? error.message : String(error))
      store.setStatusMessage('⚠️ 翻译连接中断，请稍后重试。')
    }
  } finally {
    if (activeTask === task) {
      activeTask = null
      store.setIsLoading(false)
    }
  }
}

// 终止翻译任务
const handleAbort = async () => {
  const task = activeTask
  if (!task) return
  await stopActiveRequest()
  store.setStatusMessage('⏹️ 翻译已手动终止')
  store.setStatusClass('error')
};
const handleTermsSwitchChange = async (value: boolean) => {
  if (value) {
    dialog.info({
      title: '提示',
      content: '术语管理功能测试中，体验性使用',
      positiveText: '确定',
      onPositiveClick: () => {
        formData.value.enableTerms = true;
      },
      onNegativeClick: () => {
        formData.value.enableTerms = false;
      }
    });
  }
};
// 新增日志相关代码
const pluginLogs = ref<string[]>([]);
const logRef = ref<any>(null); // 新增日志组件引用

watch(pluginLogs, async () => {
  await nextTick();
  logRef.value?.scrollTo({ position: 'bottom' });
});

</script>

<style scoped>
:deep(.form-section) {
  border: 1px dashed #e0e0e0;
  border-radius: 4px;
  background-color: rgba(250, 250, 252, 0.8);
  width: 100%;
  padding: 3px 5px; /**内边距上下5px，左右8px*/
}

:deep(.n-form-item .n-form-item-feedback-wrapper) {
  min-height: 0 !important;
}

.upload-area {
  height: 40%;
}

.upload-dragger {
  padding: 2px;
  /* max-height: 40px; */
  min-height: 60px;
}

.status-message {
  margin-bottom: 8px;
  font-size: 14px;
  font-weight: 500;
  width: 100%;
}

.progress-container {
  margin-top: 5px;
}

/* 新增日志容器样式 */
.log-container {
  width: 100%;
  max-width: 800px;
  background-color: #f5f5f5;
  border-radius: 4px;
  overflow: hidden;
}

:deep(.n-log) {
  font-size: 12px;
  line-height: 1.5;
  color: #d4d4d4;
}

.error-summary {
  font-size: 14px;
  font-weight: 500;
  color: #d03050;
  margin-bottom: 12px;
  padding: 8px 12px;
  background-color: #fef0f0;
  border-radius: 4px;
  border-left: 3px solid #d03050;
}

:deep(.n-card__footer) {
  background-color: #fff;
  padding: 12px 16px;
  border-top: 1px solid #f0f0f0;
}

:deep(.n-card) {
  background-color: #fff;
}

:deep(.n-modal__content) {
  background-color: #fff;
}

:deep(.n-list-item) {
  padding: 8px 12px;
  border-bottom: 1px solid #f0f0f0;
}

:deep(.n-list-item:last-child) {
  border-bottom: none;
}
</style>
