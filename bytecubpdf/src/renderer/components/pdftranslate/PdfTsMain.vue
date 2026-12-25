<template>
  <div>
    <n-upload :default-upload="false" :multiple="false" :file-list="store.fileList"
      :disabled="isLoading" accept=".pdf,application/pdf" class="upload-area"
      @before-upload="beforeUpload" @change="handleFileSelected" @remove="handleFileRemove" @update:file-list="handleFileChange">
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
        <n-alert v-if="pdfUnknownTasks.length > 0 && !isLoading" type="warning" title="状态未确认的翻译任务">
          可能仍有对应后端任务在写文件。相关任务与原件的保护尚未解除；请先核实后端已停止，再显式确认。
          <n-button size="small" type="warning" :loading="pdfReleaseInflight" :disabled="pdfReleaseInflight" @click="handlePdfRelease">确认后端已停止，解除保护并允许新翻译</n-button>
        </n-alert>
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
        :documents="previewDocuments"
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
import { ref, onMounted, onBeforeUnmount, watch, nextTick, h } from 'vue';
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
import { releaseConfirmedTask, verifyOrRestoreStaged } from './ocr/ocrRecovery';
const historyManager = new TranslateHistoryManager();
const filesToDownload = ref<FileDownloadItem[]>([])
const { t } = useI18n();
const router = useRouter();
const previewVisible = ref(false);
const previewKind = ref<'mono' | 'dual'>('mono');
const previewDocuments = ref<Array<{ kind: 'mono' | 'dual'; fileName: string }>>([]);
const completedSeconds = ref(0);
const resultSession = usePdfTranslationResult({
  createHistory: (record: TranslationHistoryRecord) => historyManager.createHistory(record),
});
const { view: resultView } = resultSession;
const dialog = useDialog();
const llmManager = new LlmModelManager();
const pdfTsIndexDb = new PdfTsIndexDb();
const message = useMessage();
const showErrorDialog = ref(false);
//是否在翻译前先进行扫描版检测
const verifyScanned = ref(false)
const assistantList = ref<AssistantOption[]>([])
// 文档资产会话：暂存句柄/原件身份/任务号，主进程拥有文件生命周期
const pendingHandle = ref('')
const currentAssetUid = ref('')
const pendingDocTaskId = ref('')
const lastPrepared = ref<{ task_id: string; backend_path: string } | null>(null)
const uploadInFlight = ref(false)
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
    try { offPdfTaskReleased = window.electronAPI?.onDocTaskReleased(payload => { if (payload?.biz === 'pdf') void refreshPdfUncertain(); }); } catch { /* 下次初始化仍可检查 */ }
    await refreshPdfUncertain();
    // 多窗口协同：其它窗口删除历史时不做跨窗口结果接管；当前页状态由本页任务驱动
  } catch (error) {
    console.error('加载配置失败:', error);
  }
  startCheckingBackendStatus();
});
const pdfUnknownTasks = ref<string[]>([]);
const pdfReleaseInflight = ref(false);
let pdfUnmounted = false;
const refreshPdfUncertain = async () => {
  const r = await window.electronAPI?.docUnsettledBizTasks({ biz: 'pdf' }).catch(() => undefined);
  if (pdfUnmounted || !r?.ok || !Array.isArray(r.data)) return;
  pdfUnknownTasks.value = r.data.filter(t => t.state === 'unknown' || t.state === 'cancelling').map(t => t.task_id);
  if (pdfUnknownTasks.value.length === 0 && store.statusMessage === '存在状态未确认的翻译任务，相关文件暂受保护；请核实后端已停止后再解除保护。') {
    store.setStatusMessage('');
    store.setStatusClass('');
  }
};
const handlePdfRelease = async () => {
  if (pdfReleaseInflight.value || activeTask || store.isLoading || pdfUnmounted) return;
  pdfReleaseInflight.value = true;
  try {
    const result = await releaseConfirmedTask(window.electronAPI, 'pdf', pdfUnknownTasks.value, (text) => new Promise<boolean>((resolve) => {
      let settled = false;
      const finish = (value: boolean) => { if (!settled) { settled = true; resolve(value); } };
      dialog.warning({ title: '确认翻译后端已停止', content: text, positiveText: '已确认，解除保护', negativeText: '暂不解除', maskClosable: false, onPositiveClick: () => finish(true), onNegativeClick: () => finish(false), onClose: () => finish(false), onEsc: () => finish(false) });
    }));
    if (result.ok && result.released) {
      store.setStatusMessage('');
      store.setStatusClass('');
    } else if (!result.ok && result.error && result.error !== '已暂缓解除保护') message.warning(result.error);
  } finally {
    pdfReleaseInflight.value = false;
    await refreshPdfUncertain();
  }
};
let offPdfTaskReleased: (() => void) | undefined;
watch([pdfUnknownTasks, isLoading], () => {
  if (isLoading.value || pdfUnknownTasks.value.length === 0 || store.isTranslationCompleted) return;
  // Only describe uncertainty when no newer error/cancel/success message is already shown.
  if (!store.statusMessage && !store.errorMessage) {
    store.setStatusMessage('存在状态未确认的翻译任务，相关文件暂受保护；请核实后端已停止后再解除保护。');
    store.setStatusClass('error');
  }
});
let logTimer: number | null = null;
const initLogListener = () => {
  try {
    pluginLogs.value = [];
    if (logTimer !== null) window.clearInterval(logTimer);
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
    logTimer = window.setInterval(fetchLogs, 1000);
  } catch (error) {
    console.error('初始化日志监听失败:', error);
  }
};
onBeforeUnmount(() => {
  pdfUnmounted = true;
  if (logTimer !== null) window.clearInterval(logTimer);
  offPdfTaskReleased?.();
  // 页面卸载不是取消后端；让已在途任务继续，返回本页后从历史/任务保护记录读取。
});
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
  // 仅用于路径长度预估提示；实际持久化由主进程原件/任务目录接管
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
  setPendingTranslation(handle: string) {
    localStorage.setItem('pendingTranslation', handle);
  },
  // 暂存句柄仅用于会话恢复的辅助记忆；权威状态在主进程
  clearPendingTranslation() {
    localStorage.removeItem('pendingTranslation');
  },
};

const resetForSelection = () => {
  void stopActiveRequest();
  // 已 prepare 但未运行的后端副本按状态机安全释放；running/adopting/unknown 的保护不在这里越过。
  if (pendingDocTaskId.value && lastPrepared.value?.task_id === pendingDocTaskId.value) {
    void window.electronAPI?.docCancelling({ taskId: pendingDocTaskId.value });
  }
  resultSession.invalidate();
  // 只丢弃尚未登记的暂存输入；已经登记的原件必须由引用/删除闭环管理。
  // Verified-but-not-prepared selections also own only an import copy (not canonical); release it on reset.
  if (pendingHandle.value) {
    void window.electronAPI?.docDiscardStaging({ handle: pendingHandle.value });
  }
  pendingHandle.value = '';
  currentAssetUid.value = '';
  pendingDocTaskId.value = '';
  lastPrepared.value = null;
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

/** 不再调用后端 /pdf/import：文件经主进程按内容暂存与校验。 */
const handleFileSelected = async ({ file, fileList }: { file: UploadFileInfo; fileList: UploadFileInfo[] }) => {
  const target = fileList.length > 0 ? fileList[fileList.length - 1] : null;
  if (!target) {
    handleRemoveFile();
    return;
  }
  if (target.id !== store.fileList[0]?.id) {
    store.setFileList([target]);
    resetForSelection();
  }
  await handleUploadFinish({ file: target });
};

const handleUploadFinish = async ({ file }: { file: UploadFileInfo }) => {
  if (uploadInFlight.value) return file;
  uploadInFlight.value = true;
  try {
    const raw = file.file;
    if (!raw || file.id !== store.fileList[0]?.id) return file;
    let filePath = ''
    try {
      filePath = window.electronAPI?.getPathForFile?.(raw) ?? ''
    } catch {
      filePath = ''
    }
    if (!filePath) {
      message.error('无法获取文件路径，请重新选择文件');
      if (file.id === store.fileList[0]?.id) handleRemoveFile();
      return file;
    }
    // 主进程按内容校验并复制到暂存区；外部文件只读，永不删除
    const staged = await window.electronAPI?.docStage({
      filePath,
      displayName: raw.name || file.name,
      biz: 'pdf',
    });
    if (file.id !== store.fileList[0]?.id) {
      if (staged?.ok && staged.data?.handle) void window.electronAPI?.docDiscardStaging({ handle: staged.data.handle });
      return file;
    }
    if (!staged?.ok || !staged.data) {
      message.error(staged?.error || '文件暂存失败');
      handleRemoveFile();
      return file;
    } else {
      message.success(`${file.name} 上传成功`);
      resetForSelection();
      pendingHandle.value = staged.data.handle;
      LocalStorageUtil.setPendingTranslation(staged.data.handle);
      store.setFileList([file]);
    }
    return file;
  } catch (error) {
    console.error('文件暂存失败:', error);
    message.error('文件暂存失败，请重试');
    if (file.id === store.fileList[0]?.id) handleRemoveFile();
    return file;
  } finally {
    uploadInFlight.value = false;
  }
};

const handleFileChange = (newFileList: UploadFileInfo[]) => {
  const next = newFileList.length > 0 ? [newFileList[newFileList.length - 1]] : [];
  // Upload completion can replace the item object without changing its id.
  // 通知参数在后台回调可能晚到；用户已取消/换选时不能重新填充旧文件，也不能撤销新任务的保护。
  if (next.length > 0 && uploadInFlight.value) return;
  const first = store.fileList[0];
  const changed = next.length === 0 ? Boolean(first || pendingHandle.value || currentAssetUid.value) : !first || next[0].id !== first.id;
  if (!changed) return;
  store.setFileList(next);
  if (next.length === 0) handleRemoveFile();
  else resetForSelection();
};

const handleRemoveFile = () => {
  store.setFileList([]);
  resetForSelection();
  progressPercentage.value = 0;
  statusMessage.value = '';
  statusClass.value = '';
  errorMessage.value = '';
  store.clearErrors();
};

/** 文件列表由用户移除时，仅作页面重置；暂存/原件生命周期由主进程按租约处理。 */
const handleFileRemove = ({ file }: { file: UploadFileInfo }) => {
  if (file.id !== store.fileList[0]?.id) return;
  handleRemoveFile();
};


const handleUploadError = ({ file, event }: { file: UploadFileInfo; event?: ProgressEvent }) => {
  message.error(`${file.name} 上传失败`);
  console.error('上传错误:', event);
  if (file.id === store.fileList[0]?.id) handleRemoveFile();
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
  // 提交时冻结快照与 formatRequestData 一致：术语加载失败只记录未加载，不伪造数量
  let termsCount = 0
  let termsLoaded = false
  // 获取术语列表并格式化
  let termsResponse = null
  if (config.enableTerms) {
    termsResponse = await termsService.getTerms().then(list => {
      termsCount = Number(list?.size ?? 0)
      termsLoaded = true
      return list
    }).catch(err => {
      console.error('获取术语列表失败:', err);
      termsLoaded = false
      termsCount = 0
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
    file_path: '',
    base_url: baseUrl,
    cache_dir: cacheDir, // 添加缓存目录到请求数据中
    term_dict: termsResponse,
    max_pages: config.maxPages, // 新增每页最大页数字段
    enable_ocr: config.enableOCR,  // 新增OCR识别字段
    disable_rich_text: config.disableRichText,  // 新增富文字段
    enable_table: config.enableTable,  // 新增表格翻译字段
    enbale_dual: config.enableDual,  // 保持后端契约拼写
    enable_clean: config.enableClean,  // 新增优化体积字段
    terms_count: termsCount,
    terms_loaded: termsLoaded,
    assistant_name: assistant?.name || '',
  };
};
const openPreview = async (kind: 'mono' | 'dual') => {
  if (!resultView.result?.documents.some(doc => doc.kind === kind)) return;
  previewKind.value = kind;
  // 只接受主进程按已保存记录/本任务领养关系解析的最终路径，不能用后端旧文件名重拼。
  const historyId = resultSession.historyIdFor();
  let resolved;
  if (historyId != null) {
    resolved = await window.electronAPI?.docReadRecord({ historyId, kind });
  } else if (pendingDocTaskId.value) {
    resolved = await window.electronAPI?.docReadOutput({ taskId: pendingDocTaskId.value, kind });
  }
  if (!resolved?.path) {
    message.warning('译文尚未完成保存，或结果文件已缺失，请稍后重试保存');
    return;
  }
  previewDocuments.value = [{ kind, fileName: resolved.path }];
  previewVisible.value = true;
};
const goToTranslationHistory = async () => {
  const id = resultSession.historyIdFor();
  if (id == null) return;
  await router.push({ name: 'PdfTranslate', query: { panel: 'history', historyId: String(id) } });
};
const retryHistorySave = async () => {
  const saved = await resultSession.retrySave();
  if (!saved) {
    message.warning(t('pdfts.main.results.stillNotSaved'));
    return;
  }
  if (resultView.activeTaskId != null) {
    const savedTaskId = pendingDocTaskId.value;
    if (activeTask && activeTask.id === resultView.activeTaskId) activeTask = null;
    if (savedTaskId) void window.electronAPI?.docCleanupFinished({ taskId: savedTaskId });
    store.setIsTranslationCompleted(true);
    store.setStatusMessage('');
    store.setStatusClass('success');
  }
};

const toChatPdf = () => {
  router.push({ name: 'MainChat' })
}
// 修改翻译完成的处理逻辑
// 开始翻译任务
const translatePrepareInFlight = ref(false)

/** 提交时冻结设置快照（不含凭据/术语原文/助手prompt），供提醒与历史使用。 */
const buildSnapshot = (config: Record<string, any>, request: Record<string, any>) => ({
  engine: config.engine ?? '',
  threads: config.threadCount ?? 0,
  max_pages: config.maxPages ?? 0,
  enable_terms: config.enableTerms === true,
  terms_count: Number(request.terms_count ?? 0),
  terms_loaded: request.terms_loaded === true,
  assistant_name: String(request.assistant_name ?? ''),
  enable_dual: config.enableDual === true,
  verify_scanned: config.verifyScanned === true,
  enable_ocr: config.enableOCR === true,
  enable_table: config.enableTable === true,
  disable_rich_text: config.disableRichText === true,
  enable_clean: config.enableClean === true,
  source_language: config.sourceLang ?? '',
  target_language: config.targetLang ?? '',
})
const submitForVerification = async (backendPath: string, verifyScanned: boolean): Promise<boolean> => {
  if (!verifyScanned) return true
  const postData = { file_path: backendPath }
  try {
    const response = await axios.post('http://localhost:8089/pdf/verifypdf', postData)
    // 后端失败也以 HTTP 200 + code 字段表达；只有 code===200 才确认为非扫描件
    if (response.data?.code === 4003) {
      return await new Promise<boolean>((resolve) => {
        dialog.success({
          title: '扫描件提醒',
          content: '检测到本pdf可能是扫描件(扫描件无法翻译),如确认非扫描件请继续翻译',
          positiveText: '继续',
          negativeText: '暂不翻译',
          maskClosable: false,
          onEsc: () => {
            message.success('暂不翻译')
            resolve(false)
          },
          onPositiveClick: () => resolve(true),
          onNegativeClick: () => resolve(false),
          onClose: () => resolve(false),
        })
      })
    }
    if (response.data?.code !== 200) {
      message.error(response.data?.msg || 'PDF 预检失败')
      return false
    }
    return true
  } catch (error) {
    console.error('PDF预检请求失败:', error)
    // 无法连接时的澄清：未得到扫描结果且未确定开始翻译，不得静默把预检失败当通过。
    message.error('无法确认 PDF 预检结果，请检查服务状态后重试')
    return false
  }
}

/** 同原件（按内容MD5）可核实的成功历史提醒；用户确认才继续。 */
const confirmDuplicates = async (assetUid: string): Promise<boolean> => {
  let res;
  try {
    res = await window.electronAPI?.docDuplicateWarnings({ assetUid, biz: 'pdf' });
  } catch { res = undefined; }
  if (!res?.ok || !Array.isArray(res.data?.histories)) {
    message.error('无法核对已有翻译记录，本次未启动翻译，请重试');
    return false;
  }
  const histories = res.data.histories;
  if (!histories.length) return true
  const rows = histories.map(h => {
    const engine = h.translationEngine === 'babeldoc' ? 'BabelDOC' : h.translationEngine === 'pdfmath' ? 'PDFMath 1.x' : (h.translationEngine || '-')
    const langs = [h.sourceLanguage, h.targetLanguage].filter(Boolean).join('→') || '-'
    const time = h.createdAt ? String(h.createdAt).replace('T', ' ').slice(0, 19) : '-'
    let detail = ''
    try {
      if (h.snapshot_json) {
        const snapshot = JSON.parse(h.snapshot_json)
        const parts: string[] = []
        if (snapshot.threads != null) parts.push(`线程 ${snapshot.threads}`)
        if (snapshot.max_pages != null) parts.push(Number(snapshot.max_pages) === 0 ? '最大页 不限' : `最大页 ${snapshot.max_pages}`)
        if (snapshot.enable_terms != null) parts.push(snapshot.enable_terms ? `术语已启用（${snapshot.terms_loaded === false ? '未加载' : `${snapshot.terms_count ?? 0} 条`}）` : '术语未启用')
        if (snapshot.assistant_name != null) parts.push(`助手 ${snapshot.assistant_name || '未指定'}`)
        if (snapshot.enable_dual != null) parts.push(snapshot.enable_dual ? '双语对照 开启' : '双语对照 关闭')
        if (snapshot.verify_scanned != null) parts.push(snapshot.verify_scanned ? '扫描检测 开启' : '扫描检测 关闭')
        if (snapshot.enable_ocr != null) parts.push(snapshot.enable_ocr ? 'OCR/消除重影 开启' : 'OCR/消除重影 关闭')
        if (snapshot.enable_table != null) parts.push(snapshot.enable_table ? '翻译表格 开启' : '翻译表格 关闭')
        if (snapshot.disable_rich_text != null) parts.push(snapshot.disable_rich_text ? '禁用富文本 开启' : '禁用富文本 关闭')
        if (snapshot.enable_clean != null) parts.push(snapshot.enable_clean ? '优化体积 开启' : '优化体积 关闭')
        if (snapshot.source_language && snapshot.target_language) parts.push(`${snapshot.source_language}→${snapshot.target_language}`)
        if (parts.length) detail = `；${parts.join('、')}`
        else detail = '；旧记录未记录详细设置'
      }
    } catch { /* 快照缺失不编造 */ }
    return `${time} | ${h.platformName || '-'} / ${h.modelName || '-'} | ${engine} | ${langs} | ${h.totalPages ?? 0}页${detail}`
  })
  return await new Promise<boolean>((resolve) => {
    dialog.warning({
      title: t('pdfts.history.duplicate.title'),
      content: () => h('div', { style: 'max-height: 320px; overflow: auto; white-space: pre-wrap;' }, [
        `${t('pdfts.history.duplicate.intro')} ${histories.length}\n`,
        ...rows.map(row => `${row}\n`),
        '\n是否使用当前设置重新翻译？',
      ]),
      positiveText: t('pdfts.history.duplicate.confirm'),
      negativeText: t('pdfts.history.duplicate.cancel'),
      onPositiveClick: () => resolve(true),
      onNegativeClick: () => resolve(false),
      onEsc: () => resolve(false),
      onClose: () => resolve(false),
    })
  })
}

const handleTranslate = async () => {
  console.log('开始翻译任务');
  store.clearErrors();
  filesToDownload.value = await window.electronAPI.verifyFilePathDownloads();
  if (filesToDownload.value.length > 0) {
    filesToDownload.value = await window.electronAPI.verifyFileDownloads();
    return
  }
  if (translatePrepareInFlight.value) {
    message.warning('正在准备翻译任务，请稍候')
    return
  }
  if (store.fileList.length === 0 || (!pendingHandle.value && !currentAssetUid.value)) {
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

  translatePrepareInFlight.value = true
  try {
    // 预检/提醒/请求/历史共用这份冻结表单（含快照），任何后续步骤都不再读实时表单
    const submittedForm = { ...formData.value }
    const displayName = store.fileList[0]?.name || ''
    if (!submittedForm.platformId || !submittedForm.modelId) {
      message.warning('请先选择翻译平台与模型后再继续')
      return
    }
    // 请求体的术语/助手等值只读解析一次；移除文件路径后，请求/提醒/历史共用同一冻结数据。
    const requestBody: Record<string, any> = await formatRequestData(submittedForm)
    const snapshot = buildSnapshot(submittedForm, requestBody)
    // 同一选择已验过原件时可直接再次 prepare；已消费的暂存句柄不能再次 verify。
    if (!currentAssetUid.value) {
      const verified = await verifyOrRestoreStaged(window.electronAPI, { handle: pendingHandle.value, displayName, biz: 'pdf' }, (content) => new Promise<boolean>((resolve) => {
        let settled = false;
        const finish = (value: boolean) => { if (!settled) { settled = true; resolve(value); } };
        dialog.warning({
          title: '恢复应用内原件', content, positiveText: '校验并恢复', negativeText: '暂不恢复', maskClosable: false,
          onPositiveClick: () => finish(true), onNegativeClick: () => finish(false), onClose: () => finish(false), onEsc: () => finish(false),
        });
      }));
      if (!verified.ok || !verified.assetUid) {
        message.error(verified.error || t('pdfts.main.assets.verifyFailed'))
        return
      }
      currentAssetUid.value = verified.assetUid
      if (verified.restored) pendingHandle.value = ''
      // 首次 verify 保留暂存句柄到 prepare 成功回收副本；显式恢复已经消费暂存件；同一选择后续复用原件。
    }
    if (uploadInFlight.value) return
    if (!(await confirmDuplicates(currentAssetUid.value))) {
      message.info(t('pdfts.main.assets.cancelledByUser'))
      return
    }
    // 等待设置查询/重复提醒期间用户可能换选、取消或提交了别的任务；此时不能再为该选择 prepare 或继续。
    const selected = store.fileList[0]
    let abandonedForNewSelection = false
    const selectionStillIntended = () => {
      if (abandonedForNewSelection) return false
      const valid = store.fileList.length > 0 && store.fileList[0]?.id === selected?.id && currentAssetUid.value !== '' && submittedForm.platformId === formData.value.platformId && translatePrepareInFlight.value
      if (!valid) abandonedForNewSelection = true
      return valid
    }
    if (!selectionStillIntended()) return
    const prepared = await window.electronAPI?.docPrepare({
      handle: pendingHandle.value || undefined,
      assetUid: currentAssetUid.value,
      displayName,
      biz: 'pdf',
      snapshot,
    })
    if (!prepared?.ok || !prepared.data) {
      message.error(prepared?.error || t('pdfts.main.assets.prepareFailed'))
      return
    }
    const preparedSelectionId = selected?.id
    if (!selectionStillIntended()) {
      // Selection changed/cancelled while prepare was in flight. Main state machine only cancels a still-prepared task;
      // keep this handle if the store has not already replaced it with another selection.
      if (store.fileList[0]?.id === preparedSelectionId) pendingHandle.value = ''
      void window.electronAPI?.docCancelling({ taskId: prepared.data.task_id })
      return
    }
    pendingHandle.value = ''
    lastPrepared.value = prepared.data
    pendingDocTaskId.value = prepared.data.task_id
    // 预检与请求使用同一份冻结表单：不一致时以提交快照为准，不复用旧输出
    if (!(await submitForVerification(prepared.data.backend_path, submittedForm.verifyScanned === true))) {
      await window.electronAPI?.docCancelling({ taskId: prepared.data.task_id })
      lastPrepared.value = null
      pendingDocTaskId.value = ''
      message.info(t('pdfts.main.assets.cancelledByUser'))
      return
    }
    if (!selectionStillIntended()) return
    // 请求与历史同样使用这份冻结表单：不再二次读取实时表单
    await startTranslate({ ...prepared.data, display_name: prepared.data.display_name || displayName }, submittedForm, requestBody)
  } catch (error) {
    // startTranslate reports connection failures itself; only report failures before that lifecycle started.
    const setupError = !store.isLoading
    if (setupError) {
      message.error(error instanceof Error ? error.message : String(error))
      store.setStatusMessage(`⚠️ 翻译准备失败: ${error instanceof Error ? error.message : String(error)}`)
      store.setStatusClass('error')
    }
  } finally {
    translatePrepareInFlight.value = false
  }
};
interface ActiveTask {
  readonly id: number
  readonly controller: AbortController
  taskId: string
  readonly docTaskId: string
  active: boolean
  requestStarted: boolean
  streamConnected: boolean
}
let activeTask: ActiveTask | null = null

/**
 * 取消上一请求流，但绝不影响刚 prepare 的本任务。
 * 上一流已拿 backend task_id 时：先调后端取消、等待返回、主进程按返回结果落
 * cancelled/cancelling，之后不再允许任何 onmessage 复活该任务。
 */
const stopActiveRequest = async () => {
  const task = activeTask
  if (!task) return
  activeTask = null
  task.active = false
  resultSession.cancel(task?.id)
  store.setCurrentTaskId('')
  store.setAbortController(null)
  store.setIsLoading(false)
  if (task.requestStarted && task.taskId) {
    try {
      const response = await axios.post('http://localhost:8089/pdf/cancel_translate', { task_id: task.taskId })
      // 后端失败同样以 HTTP 200 + code 字段表达；只有业务 code===200 才确认取消生效
      if (response.data?.code === 200) {
        if (task.docTaskId) {
          // 取消 API 仅确认请求被接收；在流真正终止/确认结果之前继续持有租约，不能写成 cancelled。
          await window.electronAPI?.docCancelling({ taskId: task.docTaskId })
        }
      } else {
        console.warn('取消API返回业务失败:', response.data)
        // 业务取消未生效：保守 unknown 保护，不声称已取消
        if (task.docTaskId) {
          void window.electronAPI?.docUnknown({ taskId: task.docTaskId, error: `取消API业务失败: ${response.data?.msg ?? response.data?.code ?? '未知'}` })
        }
      }
    } catch (error) {
      console.error('调用取消API失败:', error)
      // 未确认后端停止：保守 unknown 保护，不声称已取消
      if (task.docTaskId) {
        void window.electronAPI?.docUnknown({ taskId: task.docTaskId, error: '取消API未确认，后端状态未知' })
      }
    }
  } else if (task.docTaskId) {
    // 尚未拿到后端 task_id：可能仍为 prepared（未启动）或 running（请求已发）。
    // prepared→cancelled 安全；running→cancelling 由后续 onclose/恢复转为 unknown，不假终态。
    await window.electronAPI?.docCancelling({ taskId: task.docTaskId })
  }
  task.controller.abort()
}

const startTranslate = async (
  prepared: { task_id: string; backend_path: string; display_name: string },
  submittedForm: Record<string, any>,
  requestBody: Record<string, any>,
) => {
  if (!submittedForm || !requestBody) throw new Error('提交设置尚未冻结');
  const frozenForm = Object.freeze({ ...submittedForm });
  const frozenRequest = Object.freeze({ ...requestBody });
  // 取消上一流，但跳过“刚 prepare 的本任务”自身（docTaskId 与 prepared.task_id 相同）
  if (activeTask && activeTask.docTaskId === prepared.task_id) {
    // 同任务重复启动：仅复位流状态，不取消主进程任务
    activeTask.active = false
    resultSession.cancel(activeTask.id)
    activeTask = null
    store.setAbortController(null)
    store.setCurrentTaskId('')
  } else {
    await stopActiveRequest()
  }
  const platformId = frozenForm.platformId || ''
  const modelId = frozenForm.modelId || ''
  const [platformInfo, modelInfo] = await Promise.all([
    platformId ? llmManager.getPlatformBasicInfo(platformId).catch(() => null) : Promise.resolve(null),
    platformId && modelId ? llmManager.getModel(platformId, modelId).catch(() => null) : Promise.resolve(null),
  ])
  const platformName = platformInfo?.platformName || ''
  const modelName = modelInfo?.name || modelId
  const taskId = resultSession.begin({
    subject: prepared.display_name || '',
    sourceLanguage: frozenForm.sourceLang || '',
    targetLanguage: frozenForm.targetLang || '',
    platformId,
    platformName,
    modelId,
    modelName,
    engine: frozenForm.engine || '',
    expectedDual: frozenForm.enableDual === true,
  })
  const controller = new AbortController()
  const task: ActiveTask = { id: taskId.id, controller, taskId: '', docTaskId: prepared.task_id, active: true, requestStarted: false, streamConnected: false }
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
  let requestSent = false

  try {
    const body = { ...frozenRequest, file_path: prepared.backend_path }
    if (!task.active || activeTask !== task) return
    // Check uncertain prior runs before any POST; reject ambiguous states instead of starting concurrent translation.
    const prior = await window.electronAPI?.docUnsettledBizTasks({ biz: 'pdf' }).catch(() => undefined)
    if (!prior?.ok || !Array.isArray(prior.data)) throw new Error('无法核对现有翻译任务状态，请稍后重试')
    if (prior.data.some(t => t.state === 'unknown' || t.state === 'cancelling')) {
      await refreshPdfUncertain()
      throw new Error('存在状态未确认的翻译任务，请先确认对应后端已停止再解除保护')
    }
    if (!task.active || activeTask !== task || controller.signal.aborted) return
    // 先持有运行租约再发 HTTP：即使后端已接单而尚未回传 task_started，取消/断流也不能释放源件。
    const startLease = await window.electronAPI?.docRunning({ taskId: prepared.task_id, backendTaskId: '' })
    if (!startLease?.ok) {
      // 被取消/替换的旧任务不再发请求，也不要把取消状态误写成 unknown。
      if (!task.active || activeTask !== task) return
      throw new Error(startLease?.error || '无法登记任务启动状态')
    }
    if (!task.active || activeTask !== task || controller.signal.aborted) return
    task.requestStarted = true
    requestSent = true
    await fetchEventSource('http://localhost:8089/pdf/translate', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(body),
      signal: controller.signal,
      openWhenHidden: true,
      async onopen(response) {
        // 已取消/被替换的流直接断开；用错误跳过自动重试，由明确的终态流程处理结果。
        // fetch-event-source 会对 onopen 抛错自动重试并重置已收到的结果；这里统一落到显式错误终止，结果不明则 unknown。
        const stale = () => !task.active || activeTask !== task || controller.signal.aborted
        if (stale()) throw new Error('任务已取消或被替换，停止读取旧连接')
        if (!response.ok) throw new Error(`服务器返回错误状态 (${response.status})`)
        if (!response.headers.get('content-type')?.toLowerCase().startsWith('text/event-stream')) {
          throw new Error('翻译服务未返回事件流')
        }
        // HTTP 连接已建立只能证明服务接入了本次请求，不代表翻译成功或已经产出 task_id。
        task.streamConnected = true
      },
      onmessage(event) {
        if (!task.active || activeTask !== task || controller.signal.aborted) return
        // 首次收到任何业务事件就结束“尚未接上流”的歧义；此时接口已确认由本任务处理。
        task.streamConnected = true
        let data: any
        try {
          data = JSON.parse(event.data)
        } catch {
          task.active = false
          resultSession.cancel(task.id)
          void window.electronAPI?.docUnknown({ taskId: prepared.task_id, error: '翻译结果消息无法解析' })
          store.setIsLoading(false)
          store.setAbortController(null)
          store.setCurrentTaskId('')
          store.setErrorMessage('翻译服务返回了无法解析的消息')
          store.setStatusMessage('⚠️ 翻译状态未确认：已保留任务保护，请稍后核对')
          store.setStatusClass('error')
          controller.abort()
          return
        }
        if (data.errors && Array.isArray(data.errors) && data.errors.length > 0) {
          store.clearErrors()
          store.addErrors(data.errors)
        }
        if (data.status === 'task_started') {
          if (task.taskId || !task.active) return
          if (typeof data.task_id !== 'string' || !data.task_id) return
          task.taskId = data.task_id
          store.setCurrentTaskId(task.taskId)
          void window.electronAPI?.docRunning({ taskId: prepared.task_id, backendTaskId: task.taskId }).then((res) => {
            if (res?.ok) return
            // 若已取消/结束，不要用迟到通知把状态归失败或 unknown。启动租约已在发请求前建立。
            if (task.active) console.warn('后端任务标识记录失败:', res?.error || 'unknown')
          })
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
          const backendResult = data.result ?? {}
          const adopt = async () => {
            // 仅领养本任务允许目录里的后端输出。每次重试都从冻结的完整结果重放（主进程幂等），
            // 因而 mono 成功、dual 或 history 失败后仍能补完剩余步骤，绝不覆盖其它版本。
            const target = String(backendResult.target ?? '')
            const dualName = String(backendResult.dual_file_name ?? '')
            if (!target) throw new Error('后端未返回译文文件')
            const monoAdopt = await window.electronAPI?.docAdoptOutput({ task_id: prepared.task_id, kind: 'mono', backend_name: target })
            if (!monoAdopt?.ok) throw new Error(monoAdopt?.error || '单语译文领养失败')
            if (frozenForm.enableDual === true && (!dualName || dualName === target)) {
              throw new Error('已请求双语对照，但后端未返回独立双语文件')
            }
            if (dualName && dualName !== target) {
              const dualAdopt = await window.electronAPI?.docAdoptOutput({ task_id: prepared.task_id, kind: 'dual', backend_name: dualName })
              if (!dualAdopt?.ok) throw new Error(dualAdopt?.error || '双语译文领养失败')
            }
            const commit = await window.electronAPI?.docCommitPdf({
              taskId: prepared.task_id,
              history: {
                sourceLanguage: frozenForm.sourceLang || '',
                targetLanguage: frozenForm.targetLang || '',
                platformId,
                platformName,
                modelId,
                modelName,
                engine: frozenForm.engine || '',
                timeConsumed: elapsed,
                totalPages: Number(backendResult.total_pages ?? 0),
                errors: [...errors.value],
              },
            })
            if (!commit?.ok) throw new Error(commit?.error || '历史提交失败')
            const savedHistoryId = Number(commit.data?.historyId ?? 0)
            if (!Number.isSafeInteger(savedHistoryId) || savedHistoryId <= 0) throw new Error('历史未返回有效记录标识')
            return savedHistoryId
          }
          // 保存失败可重试：同一 taskId 只重放提交、不重跑、不重复建历史。
          // finish 返回 true 仅表示结果可预览+已启动保存；真正“已保存”以 historySave 状态为准。
          if (!resultSession.finish(task.id, data.result, elapsed, [...errors.value], adopt)) {
            // 输出详情不可解析可能只是前端适配问题；保护后端已结束但未能领养的输入，不伪装可重试 saved。
            void window.electronAPI?.docUnknown({ taskId: prepared.task_id, error: resultView.notice || '结果无效' })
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
            store.setProgressPercentage(100)
            store.setStatusMessage('翻译结果可预览；正在保存翻译历史…')
            store.setStatusClass('processing')
          }
          void resultSession.waitForSave(task.id).then((saved) => {
            if (!saved) return
            if (resultView.activeTaskId !== task.id) return
            if (activeTask === task) activeTask = null
            void window.electronAPI?.docCleanupFinished({ taskId: prepared.task_id })
            completedSeconds.value = elapsed
            store.setIsTranslationCompleted(true)
            store.setStatusMessage('')
            store.setStatusClass('success')
          })
          return
        }
        if (data.status === 'error') {
          task.active = false
          resultSession.cancel(task.id)
          const errorText = data.message || data.error || '翻译失败'
          void window.electronAPI?.docFailed({ taskId: prepared.task_id, error: errorText })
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
        // Installed fetch-event-source treats onerror returning normally as "retry in 1s".
        // Throwing is the only way to reject the stream without resending a possibly accepted request.
        if (!task.active || activeTask !== task) throw err
        task.active = false
        resultSession.cancel(task.id)
        // 未取得任何业务事件且服务明确拒绝连接，才可确认尚未处理；已有任何事件（即使没拿到 task_id）都保守 unknown。
        // 未知网络错误（包括 Failed to fetch / reset）不能证明尚未受理；只有服务明确返回 4xx 才确认拒绝。
        const rejectedBeforeStream = task.requestStarted && !task.streamConnected && !task.taskId && err instanceof Error && /服务器返回错误状态 \(4\d\d\)/.test(err.message)
        if (rejectedBeforeStream) {
          // 明确的客户端拒绝或无法连接（后端未接受请求）：可以终结本次任务；仍保留其它同源任务/成功历史的引用保护。
          void window.electronAPI?.docFailed({ taskId: prepared.task_id, error: err.message }).then((res) => {
            if (!res?.ok) console.warn('未能终结未受理的翻译任务:', res?.error)
          })
        } else {
          void window.electronAPI?.docUnknown({ taskId: prepared.task_id, error: err instanceof Error ? err.message : String(err) })
        }
        store.setIsLoading(false)
        store.setErrorMessage(err instanceof Error ? err.message : String(err))
        store.setStatusMessage(`${rejectedBeforeStream ? '⚠️ 翻译服务拒绝请求，任务未启动' : '⚠️ 连接中断，无法确认任务是否已启动或仍在处理；暂保留原件和任务保护，请留意后端状态'}: ${err instanceof Error ? err.message : String(err)}`)
        store.setStatusClass('error')
        store.setAbortController(null)
        store.setCurrentTaskId('')
        // The caller catches this rejection without automatically starting another task.
        throw err
      },
      onclose() {
        if (!task.active || activeTask !== task) return
        task.active = false
        resultSession.cancel(task.id)
        void window.electronAPI?.docUnknown({ taskId: prepared.task_id, error: '连接结束但未收到完成结果' })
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
      if (!requestSent) {
        // No request went out: this prepared lease can be safely released by the state machine.
        void window.electronAPI?.docCancelling({ taskId: prepared.task_id })
      }
      // 流启动/处理异常可能发生在后端已接单之后：保留 unknown 保护，不以本地异常清理在途输入。
      void window.electronAPI?.docUnknown({ taskId: prepared.task_id, error: error instanceof Error ? error.message : String(error) })
      store.setIsLoading(false)
      store.setAbortController(null)
      store.setCurrentTaskId('')
      store.setStatusClass('error')
      store.setErrorMessage(error instanceof Error ? error.message : String(error))
      store.setStatusMessage('⚠️ 翻译连接中断，后端任务状态未确认；请先核实状态，勿立即重复提交。')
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
  const hadTaskId = Boolean(task.taskId)
  await stopActiveRequest()
  // 取消请求不等于落盘已确认停止：历史与原件保持保护，待任务真正终结或明确取消。
  store.setStatusMessage(task.requestStarted ? '⏹️ 正在取消，等待后端确认结果；任务文件暂受保护' : '⏹️ 已在启动前中止；若请求已发出则保留保护')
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
