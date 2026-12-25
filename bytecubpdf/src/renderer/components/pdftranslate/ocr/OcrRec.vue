<template>
    <div>
        <n-upload directory-dnd :default-upload="false" :multiple="false" :file-list="fileList"
            :disabled="isLoading" accept=".pdf,application/pdf,.jpg,.jpeg,.png,image/jpeg,image/png" class="upload-area"
            @before-upload="beforeUpload" @change="handleFileSelected" @remove="handleUploadRemove">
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
                <n-p depth="3" style="margin: 4px 0 0 0; font-size: 12px">
                    支持格式: PDF, JPG, JPEG, PNG
                </n-p>
            </n-upload-dragger>
        </n-upload>
        <n-form ref="formRef" label-placement="left" :label-width="90">
          <n-flex vertical :style="{ gap: '8px' }">
            <n-flex class="form-section">
              <n-form-item :label="t('pdfts.main.tsform.platform')" :show-feedback="false" :style="{ marginBottom: 0 }">
                <n-select v-model:value="formData.platformId" :disabled="isLoading" :options="platforms"
                  :placeholder="t('pdfts.main.tsform.platformPlaceholder')" filterable @update:value="handlePlatformChange"
                  size="small" />
              </n-form-item>
              <n-form-item :label="t('pdfts.main.tsform.model')" :show-feedback="false" :style="{ marginBottom: 0 }">
                <n-tooltip trigger="hover">
                  <template #trigger>
                    <n-icon size="large">
                      <HelpCircle />
                    </n-icon>
                  </template>
                  扫描识别需要模型支持图像理解：仅视觉模型或多模态模型可正常识别，纯文本模型无法识别图片。
                </n-tooltip>
                <n-select v-model:value="formData.modelId" :disabled="isLoading" :options="models"
                  :placeholder="t('pdfts.main.tsform.modelPlaceholder')" filterable size="small" />
            </n-form-item>
            </n-flex>
            <n-flex class="form-section">
             
              <n-form-item label="是否竖版" :show-feedback="false" :style="{ marginBottom: 0 }">
                <n-tooltip trigger="hover">
                <template #trigger>
                  <n-icon size="large">
                    <HelpCircle />
                  </n-icon>
                </template>
                原始排版是否是竖版，不开启则表示是正常横板从左到右排布。
              </n-tooltip>
                <n-switch v-model:value="formData.enableVertical" size="small" />
              </n-form-item>
             
              <n-form-item label="启用断句" :show-feedback="false" :style="{ marginBottom: 0 }">
                <n-tooltip trigger="hover">
                <template #trigger>
                  <n-icon size="large">
                    <HelpCircle />
                  </n-icon>
                </template>
                原始文档是文言文，可以开启断句功能，识别出来的文本会自动断句。
              </n-tooltip>
                <n-switch v-model:value="formData.enabaleSentence" size="small" />
              </n-form-item>

              <n-form-item label="繁转简" :show-feedback="false" :style="{ marginBottom: 0 }">
                <n-tooltip trigger="hover">
                <template #trigger>
                  <n-icon size="large">
                    <HelpCircle />
                  </n-icon>
                </template>
                原始文档是文言文，使用繁体字，启用该功能后将会把繁体字转化为简体字。
              </n-tooltip>
                <n-switch v-model:value="formData.enableConvert" size="small" />
              </n-form-item>
              <n-form-item label="排版方向" :show-feedback="false" :style="{ marginBottom: 0 }">
                <n-tooltip trigger="hover">
                <template #trigger>
                  <n-icon size="large">
                    <HelpCircle />
                  </n-icon>
                </template>
                默认从左到右
              </n-tooltip>
                <n-select v-model:value="formData.layoutDirection" :options="direct"
                  :placeholder="t('pdfts.main.tsform.layoutPlaceholder')" filterable size="small" />
              </n-form-item>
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
                {{ backendReady ? `服务已就绪` : `服务启动中...（${formatDuration(duration)}）` }}
              </n-text>
              <n-button attr-type="button" size="small" type="success" @click="handleConvert" :disabled="isLoading">
               开始
              </n-button>
              <n-button attr-type="button" size="small" type="error" @click="handleAbort" :disabled="!isLoading">
                {{ t('pdfts.main.tsform.buttons.stop') }}
              </n-button>
            </n-flex>
            <n-flex justify="center">
              <div class="status-message" :class="statusClass" v-if="statusMessage">
                <span>{{ statusMessage }}</span>
                <n-progress type="line" :percentage="progressPercentage" indicator-placement="inside"
                  :status="statusClass === 'error' ? 'error' : 'default'" :processing="statusClass === 'processing'" />
              </div>
            </n-flex>

            <!-- 识别完成结果卡片：仅在领养+事务提交完整成功（ocrCommitted）后展示 -->
            <n-flex justify="center" v-if="ocrResult && ocrCommitted">
              <div class="ocr-result-card">
                <n-flex align="center" :size="8">
                  <n-icon color="#19be6b" :size="18">
                    <CheckmarkCircle />
                  </n-icon>
                  <span>识别完成，共 {{ ocrResult.totalPages }} 页，耗时 {{ ocrResult.timeUsed }}s</span>
                  <n-button size="small" type="primary" @click="handleViewOcrResult">
                    查看结果
                  </n-button>
                </n-flex>
              </div>
            </n-flex>
            <n-flex justify="center" v-if="unsettledOcrIds.length > 0 && !isLoading">
              <div class="ocr-result-card">
                <n-flex vertical :size="6">
                  <span>旧识别任务尚未确认结束；若确认本机 OCR 服务已停止且没有识别任务仍在运行，可解除保护后重新开始。</span>
                  <n-button size="small" type="warning" :loading="releaseUnsettledInFlight" :disabled="releaseUnsettledInFlight" @click="handleReleaseUnsettled">
                    确认服务已停止并解除保护
                  </n-button>
                </n-flex>
              </div>
            </n-flex>
            <n-flex justify="center" v-if="pendingOcrSave && !ocrCommitted">
              <div class="ocr-result-card">
                <n-flex align="center" :size="8">
                  <n-icon color="#9b6510" :size="18">
                    <AlertCircleOutline />
                  </n-icon>
                  <span>识别完成但结果保存失败，可稍后重试</span>
                  <n-button size="small" type="warning" :loading="ocrSaveInFlight" :disabled="ocrSaveInFlight" @click="retryOcrSave">
                    重试保存
                  </n-button>
                </n-flex>
              </div>
            </n-flex>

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
    <n-modal
      v-model:show="showResultViewer"
      preset="card"
      :mask-closable="false"
      style="width: 100vw; height: 100vh; max-width: 100%;"
      :bordered="false"
      :closable="false"
      content-style="padding: 0;"
    >
      <template #header>
        <div style="display: flex; justify-content: space-between; width: 100%;">
          <span>识别结果预览</span>
          <n-button
            circle
            type="error"
            @click="showResultViewer = false"
            aria-label="关闭窗口"
          >
            <template #icon>
              <n-icon style="font-size: 14px"><Close /></n-icon>
            </template>
          </n-button>
        </div>
      </template>
      <MarkdownViewer
        :source="ocrResultMdPath"
        :history-id="lastCommittedHistoryId"
        title="识别结果预览"
        style="width: 100%; height: 100%;"
      />
    </n-modal>

    <HelpFloatButton url="https://www.docfable.com/docs/usage/translatementor/ocr.html" />
</div>
</template>

<script lang="ts" setup>
import { useI18n } from 'vue-i18n';
import { NUpload, NUploadDragger, NIcon, NText, NP } from 'naive-ui';
import { CloudUpload } from '@vicons/carbon';
import HelpFloatButton from '@/renderer/components/common/HelpFloatButton.vue' 
import { useMessage, UploadFileInfo } from 'naive-ui';
import { useRouter } from 'vue-router';
import { NTooltip, NSwitch, NLog, NInfiniteScroll, useDialog, NInputNumber, NFlex, NForm, NFormItem, NButton, NSelect, NProgress } from 'naive-ui';
import { CheckmarkCircle, HelpCircle, Close, AlertCircleOutline } from '@vicons/ionicons5';
import { NModal } from 'naive-ui';
import MarkdownViewer from '@/renderer/components/pdftranslate/ocr/MarkdownView.vue'
import { ref, onMounted, watch, onBeforeUnmount, getCurrentInstance } from 'vue';
import { LlmModelManager } from '@/renderer/service/manager/LlmModelManager';
import OcrRecIndexDb from '@/renderer/service/indexdb/OcrRecIndexDb';
import { fetchEventSource } from '@microsoft/fetch-event-source';
import { backendReady ,startCheckingBackendStatus, duration, formatDuration } from '@/renderer/service/backendStatus';
import { createFrozenOcrSave, persistOcrResult, restoreFrozenOcrSave } from './ocrSave';
import { releaseConfirmedTask, verifyOrRestoreStaged } from './ocrRecovery';
defineOptions({
  name: 'OcrRec'

})
const { t } = useI18n();
const message = useMessage();
const fileList = ref<UploadFileInfo[]>([]);
const isLoading = ref(false);
const pendingHandle = ref('');
const currentAssetUid = ref('');
const pendingDocTaskId = ref('');
const stageInFlight = ref(false);
const ocrCommitted = ref(false);
const router = useRouter();
const dialog = useDialog();
const llmManager = new LlmModelManager();
const ocrRecIndexDb = new OcrRecIndexDb();
// 数据绑定
const formData = ref({ id: '', platformId: '', modelId: '', threadCount: 4, 
layoutDirection: 'left_to_right', enabaleSentence:false, enableVertical:false, enableConvert:false });
const translatedText = ref('');
const errorMessage = ref('');
const isTranslationCompleted = ref(false);
const progressVisible = ref(false);
const progressPercentage = ref(0);
const statusMessage = ref('');
const abortController = ref<AbortController | null>(null);
const statusClass = ref('');

// 识别完成结果（当前页面直接查看）
const ocrResult = ref<{ mdFile: string; totalPages: number; timeUsed: number } | null>(null);
const showResultViewer = ref(false);
const ocrResultMdPath = ref('');
const lastCommittedHistoryId = ref(0);
const unsettledOcrIds = ref<string[]>([]);
const checkingOcrGuard = ref(false);
const releaseUnsettledInFlight = ref(false);
const ocrSaveInFlight = ref(false);
let ocrRunSequence = 0;
import type { PendingOcrSave } from './ocrSave';
const pendingOcrSave = ref<PendingOcrSave | null>(null);
let unmounted = false;
let offOcrDeleted: (() => void) | undefined;
let offOcrReleased: (() => void) | undefined;

// 保存重放规则集中在纯函数模块（测试不依赖 Vue/Electron）；每次仅传同一任务冻结字段。

const saveOcrResult = async (pending: PendingOcrSave): Promise<void> => {
  if (ocrSaveInFlight.value) return;
  if (unmounted || (pendingOcrSave.value && pendingOcrSave.value.taskId !== pending.taskId)) return;
  ocrSaveInFlight.value = true;
  isLoading.value = true;
  statusMessage.value = '识别完成，正在保存结果…';
  statusClass.value = 'processing';
  try {
    const historyId = await persistOcrResult(window.electronAPI, pending);
    if (!pendingOcrSave.value || pendingOcrSave.value.taskId !== pending.taskId) return;
    if (unmounted) {
      // 保存期间离开页面：不在已卸载实例里记成功或丢掉待保存快照。后端 commit 幂等，回到页面可读完/重试。
      pendingOcrSave.value = null;
      isLoading.value = false;
      return;
    }
    lastCommittedHistoryId.value = historyId;
    localStorage.setItem('pendingOcrHistoryId', String(historyId));
    ocrResult.value = { mdFile: '', totalPages: pending.totalPages, timeUsed: pending.timeConsumed };
    ocrCommitted.value = true;
    pendingOcrSave.value = null;
    // 识别已被更新的页面选择/任务取代时仍保留冻结快照供恢复，但不把旧任务写入新表单的结果卡。
    if (pendingDocTaskId.value === pending.taskId) {
      abortController.value = null;
      isLoading.value = false;
      localStorage.removeItem('pendingOcrSaveV1');
      statusMessage.value = `🎉 转换完成 | 总耗时 ${pending.timeConsumed}s`;
      statusClass.value = 'success';
    }
    void window.electronAPI?.docCleanupFinished({ taskId: pending.taskId });
  } catch (error) {
    // 记录与预览暂不以未保存状态呈现为成功；保留冻结结果供用户重试，重试不重跑 OCR。
    console.error('OCR 保存失败:', error);
    statusMessage.value = '识别完成但结果保存失败，可重试';
    statusClass.value = 'error';
    localStorage.setItem('pendingOcrSaveV1', JSON.stringify(pending));
    message.warning(`${t('pdfts.main.assets.ocrSaveFailed')}: ${error instanceof Error ? error.message : String(error)}`);
    if (pendingDocTaskId.value === pending.taskId) isLoading.value = true;
  } finally {
    ocrSaveInFlight.value = false;
    // 失败时保留继续重试按钮，不让后面的“开始识别”并发抢走当前保存任务。
    isLoading.value = Boolean(pendingOcrSave.value);
  }
};

const handleViewOcrResult = async () => {
  try {
    if (!ocrResult.value || !pendingDocTaskId.value) {
      message.warning('识别结果尚未保存，或任务标识缺失');
      return;
    }
    // 新结果只按主进程已领养的本任务输出解析；不把后端旧文件名当作最终文件。
    const result = await window.electronAPI?.docReadRecord({ historyId: lastCommittedHistoryId.value, kind: 'md' });
    if (!result || result.missing || !result.path) throw new Error('结果文件不存在');
    const path = result.path;
    ocrResultMdPath.value = path;
    showResultViewer.value = true;
  } catch (error) {
    message.error(`打开识别结果失败: ${error instanceof Error ? error.message : String(error)}`);
  }
};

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
        pluginLogs.value = stringLogs.slice(-1000);
      } catch (error) {
        console.error('获取日志时出错:', error);
      }
    };

    fetchLogs();
    logTimer = window.setInterval(fetchLogs, 1000);
  } catch (error) {
    console.error('初始化日志监听失败:', error);
  }
};
// 平台和模型数据
const platforms = ref<Array<{ value: string; label: string }>>([]);
const models = ref<Array<{ value: string; label: string }>>([]);
const direct = ref<Array<{ value: string; label: string }>>([
  { value: 'left_to_right', label: '从左到右' },
  { value: 'right_to_left', label: '从右到左' }
]);


const startCheckTime = ref<number>(Date.now());

// 初始化平台数据
onMounted(async () => {
  try {
    startCheckTime.value = Date.now();
    // 初始化日志监听
    initLogListener();
    console.log('加载配置开始');
    const config = await ocrRecIndexDb.getConfig();
    if (config) {
      formData.value = { ...formData.value, ...config };
      if (config.platformId) {
        await handlePlatformChange(config.platformId, false);
      }
    }
    const platformList = await llmManager.getPlatforms();
    platforms.value = platformList.map((p) => ({
      value: p.id,
      label: p.platformName,
    }));
  } catch (error) {
    console.error('加载配置失败:', error);
  }
  if (!pendingOcrSave.value) {
    try {
      const savedPending = restoreFrozenOcrSave(JSON.parse(localStorage.getItem('pendingOcrSaveV1') || 'null'));
      if (!savedPending) {
        // Malformed draft never authorizes task changes; just discard the broken draft.
        localStorage.removeItem('pendingOcrSaveV1');
      } else {
        pendingDocTaskId.value = savedPending.taskId;
        pendingOcrSave.value = savedPending;
        ocrResult.value = { mdFile: '', totalPages: Number(savedPending.totalPages || 0), timeUsed: Number(savedPending.timeConsumed || 0) };
        statusMessage.value = '上次识别已完成但结果尚未保存，可点击重试保存';
        statusClass.value = 'error';
        isLoading.value = true;
      }
    } catch { /* 损坏的待保存记录不触发自动重放 */ }
  }
  try {
    offOcrDeleted = window.electronAPI?.onDocDeleted((payload) => {
      if (!payload?.historyId || lastCommittedHistoryId.value !== Number(payload.historyId)) return;
      // Another window deleted this successful record: never keep showing its controlled preview as live.
      ocrCommitted.value = false;
      ocrResult.value = null;
      lastCommittedHistoryId.value = 0;
      showResultViewer.value = false;
    });
  } catch { /* 不因通知注册失败阻断识别页面 */ }
  try {
    offOcrReleased = window.electronAPI?.onDocTaskReleased((payload) => {
      if (payload?.biz === 'ocr') void refreshUnsettledOcr();
    });
  } catch { /* 通知注册失败时仍可通过再次开始刷新 */ }
  if (!pendingOcrSave.value) void refreshUnsettledOcr();
  startCheckingBackendStatus();
});

async function refreshUnsettledOcr() {
  if (unmounted) return;
  const response = await window.electronAPI?.docUnsettledBizTasks({ biz: 'ocr' }).catch(() => undefined);
  if (unmounted) return;
  if (!response?.ok || !Array.isArray(response.data)) {
    unsettledOcrIds.value = [];
    return;
  }
  const persisted = new Set((pendingOcrSave.value ? [pendingOcrSave.value.taskId] : []));
  // 只有真正不能自动终结的取消中/未知任务可以由用户显式确认停止；prepared 等可由状态机取消。
  const ids = response.data
    .filter(item => (item.state === 'unknown' || item.state === 'cancelling') && typeof item.task_id === 'string' && !persisted.has(item.task_id))
    .map(item => item.task_id);
  unsettledOcrIds.value = ids;
  if (ids.length > 0 && !isLoading.value && !pendingOcrSave.value) {
    statusMessage.value = '存在未确认状态的旧 OCR 任务，已暂停新识别；请先确认后端已停止并解除保护。';
    statusClass.value = 'error';
  } else if (statusMessage.value.startsWith('存在未确认状态的旧 OCR 任务') && ids.length === 0) {
    statusMessage.value = '';
    statusClass.value = '';
  }
}

const handleReleaseUnsettled = async () => {
  if (releaseUnsettledInFlight.value || isLoading.value || ocrSaveInFlight.value) return;
  // Never authorize a release when this page still receives/reads an in-flight result or awaits an unsaved commit.
  if (pendingOcrSave.value || abortController.value) {
    message.warning('当前页面还有进行中或待保存的识别结果，不能解除保护');
    return;
  }
  releaseUnsettledInFlight.value = true;
  try {
    const result = await releaseConfirmedTask(window.electronAPI, 'ocr', unsettledOcrIds.value, (content) => new Promise<boolean>((resolve) => {
      let settled = false;
      const finish = (value: boolean) => { if (!settled) { settled = true; resolve(value); } };
      dialog.warning({
        title: '确认后端已停止', content, positiveText: '我已确认，解除保护', negativeText: '暂不解除', maskClosable: false,
        onPositiveClick: () => finish(true), onNegativeClick: () => finish(false), onClose: () => finish(false), onEsc: () => finish(false),
      });
    }));
    if (result.ok && result.released) {
      statusMessage.value = '已确认旧 OCR 后端停止，解除占用；请重新开始识别。';
      statusClass.value = '';
      progressPercentage.value = 0;
    } else if (!result.ok && result.error !== '已暂缓解除保护') {
      message.warning(result.error || '未能解除占用，请刷新后重试');
    }
  } finally {
    releaseUnsettledInFlight.value = false;
    await refreshUnsettledOcr();
  }
};

onBeforeUnmount(() => {
  unmounted = true;
  if (logTimer !== null) window.clearInterval(logTimer);
  offOcrDeleted?.();
  offOcrReleased?.();
});

watch(formData, (newValue) => {
  ocrRecIndexDb.saveConfig(newValue);
}, { deep: true });

const pluginLogs = ref<string[]>([]);
const logRef = ref<HTMLElement | null>(null);
const formRef = ref<HTMLElement | null>(null);
const handleUploadRemove = () => {
    // 在途任务持有的是已登记原件，不可因卸载文件列表而取消或删除它。
    if (isLoading.value || pendingOcrSave.value) return;
    if (pendingHandle.value) void window.electronAPI?.docDiscardStaging({ handle: pendingHandle.value });
    pendingHandle.value = '';
    currentAssetUid.value = '';
    pendingDocTaskId.value = '';
    fileList.value = [];
    ocrCommitted.value = false;
    lastCommittedHistoryId.value = 0;
    ocrResult.value = null;
    showResultViewer.value = false;
    LocalStorageUtil.clearPendingOcr();
};
// 文件上传相关方法
const beforeUpload = async (data: { file: UploadFileInfo; fileList: UploadFileInfo[] }) => {
    const file = data.file.file;
    if (!file) return false;
    const isPDF = ['application/pdf', 'application/x-pdf', 'application/acrobat'].includes(file.type) || file.name.toLowerCase().endsWith('.pdf');
    const isImage = ['image/jpeg', 'image/png'].includes(file.type) || ['.jpg', '.jpeg', '.png'].some(ext => file.name.toLowerCase().endsWith(ext));
    if (!isPDF && !isImage) {
        message.error('仅支持 PDF、JPG、JPEG 和 PNG 文件格式');
        return false;
    }
    return true;
};

/** 不再调用后端 /pdf/import：主进程按内容暂存，外部文件只读。 */
const handleFileSelected = async ({ file, fileList: newFileList }: { file: UploadFileInfo; fileList: UploadFileInfo[] }) => {
    if (isLoading.value || stageInFlight.value || pendingOcrSave.value) {
        // 保存未完成/后端在途时不能换选或清掉待恢复结果。
        return;
    }
    // 同一选择通知重复到达不重新登记原件；换选才释放当前未提交的页面句柄。
    if (fileList.value.length > 0 && newFileList.length > 0 && fileList.value[0].id === newFileList[0].id) return;
    // 列表清空或移除选择后才到达的旧异步回调不能回填未受控的选择状态。
    // 已验证但未准备的选择也可能残留暂存导入件，换选时一并回收；只回收独立暂存副本，不触原件。
    if (pendingHandle.value) void window.electronAPI?.docDiscardStaging({ handle: pendingHandle.value });
    pendingHandle.value = '';
    currentAssetUid.value = '';
    const target = newFileList.length > 0 ? newFileList[newFileList.length - 1] : null;
    if (!target) {
        fileList.value = [];
        return;
    }
    const changed = !fileList.value.some(item => item.id === target.id);
    fileList.value = [target];
    if (changed) {
        // 换文件时重置旧识别结果，防止旧事件污染新任务
        ocrResult.value = null;
        statusMessage.value = '';
        statusClass.value = '';
        progressPercentage.value = 0;
        ocrCommitted.value = false;
        lastCommittedHistoryId.value = 0;
        showResultViewer.value = false;
        ocrResultMdPath.value = '';
        if (!pendingOcrSave.value) pendingDocTaskId.value = '';
    }
    await handleUploadFinish({ file: target });
};

const handleUploadFinish = async ({ file }: { file: UploadFileInfo }) => {
    if (stageInFlight.value) return file;
    stageInFlight.value = true;
    try {
        const raw = file.file;
        if (!raw || fileList.value.length === 0 || fileList.value[0].id !== file.id) return file;
        let filePath = '';
        try {
            filePath = window.electronAPI?.getPathForFile?.(raw) ?? '';
        } catch {
            filePath = '';
        }
        if (!filePath) {
            message.error('无法获取文件路径，请重新选择文件');
            handleUploadRemove();
            return file;
        }
        const staged = await window.electronAPI?.docStage({
            filePath,
            displayName: raw.name || file.name,
            biz: 'ocr',
        });
        if (fileList.value.length === 0 || fileList.value[0].id !== file.id) {
            if (staged?.ok && staged.data?.handle) void window.electronAPI?.docDiscardStaging({ handle: staged.data.handle });
            return file;
        }
        if (!staged?.ok || !staged.data) {
            message.error(staged?.error || '文件暂存失败');
            handleUploadRemove();
            return file;
        } else {
            message.success(`${file.name} 上传成功`);
            if (pendingHandle.value) void window.electronAPI?.docDiscardStaging({ handle: pendingHandle.value });
            pendingHandle.value = staged.data.handle;
            currentAssetUid.value = '';
            // 新选择只清当前未提交的结果；已保存历史可查看，但不把旧卡当当前选择的识别结果。
            pendingDocTaskId.value = '';
            ocrCommitted.value = false;
            lastCommittedHistoryId.value = 0;
            showResultViewer.value = false;
            ocrResultMdPath.value = '';
            LocalStorageUtil.setPendingOcr(staged.data.handle);
        }
        return file;
    } catch (error) {
        console.error('文件暂存失败:', error);
        message.error('文件暂存失败，请重试');
        return file;
    } finally {
        stageInFlight.value = false;
    }
};


// 平台选择变化处理
const handlePlatformChange = async (platformId: string, setting_model: boolean = true) => {
  const modelList = await llmManager.getVisionAndMultiModelsByPlatform(platformId);
  models.value = modelList.map((m) => ({
    value: m.id,
    label: m.name,
  }));
  if (!setting_model) {
    return; // 不更新 formData.modelId 以保持当前选择的 modelId 不变  
  }
  if (modelList.length > 0) {
    formData.value.modelId = modelList[0].id;
  } else {
    formData.value.modelId = '';
  }
};
const LocalStorageUtil = {
  setPendingOcr(filePath: string) {
    localStorage.setItem('pendingOcr', filePath);
  },
  clearPendingOcr() {
    localStorage.removeItem('pendingOcr');
  },
};
const formatRequestData = async (submitted: Record<string, any>, backendPath: string) => {
  let apiKey = '';
  let baseUrl = '';
  let protocolType = '';
  let platformName = '';
  let modelName = '';
  if (submitted.platformId) {
    const platform = await llmManager.getPlatformBasicInfo(submitted.platformId);
    if (platform) {
      apiKey = platform.apiKey || '';
      baseUrl = platform.apiUrl || '';
      protocolType = platform.protocolType || '';
      platformName = platform.platformName || '';
    }
    if (submitted.modelId) {
      const model = await llmManager.getModel(submitted.platformId, submitted.modelId).catch(() => null);
      modelName = model?.name || submitted.modelId;
    }
  }
  const cacheDir = await (window as any).window.electronAPI?.getCacheDirPath()
  return {
    request: {
      platform: protocolType,
      model: submitted.modelId,
      threads: submitted.threadCount,
      apiKey: apiKey,
      file_path: backendPath,
      base_url: baseUrl,
      cache_dir: cacheDir,
      layoutDirection: submitted.layoutDirection,
      enabaleSentence: submitted.enabaleSentence,
      enableVertical: submitted.enableVertical,
      enableConvert: submitted.enableConvert,
    },
    snapshot: {
      threads: submitted.threadCount,
      layout_direction: submitted.layoutDirection,
      enable_sentence: submitted.enabaleSentence === true,
      enable_vertical: submitted.enableVertical === true,
      enable_convert: submitted.enableConvert === true,
    },
    platformName,
    modelName,
  };
}; 
// 开始转化（保守串行：后端无取消协议且会清理MD目录下其它临时目录，
// 存在未确认任务时阻止新OCR，仅提示正在处理/状态未知）
const handleConvert = async () => {
  if (isLoading.value || ocrSaveInFlight.value || checkingOcrGuard.value) return;
  if (pendingOcrSave.value) {
    message.warning(t('pdfts.main.assets.ocrSaveFailed'));
    return;
  }
  checkingOcrGuard.value = true;
  try {
  // 表单验证；提交后修改表单不得污染请求或历史。
  const submittedForm = Object.freeze({ ...formData.value });
  if (!submittedForm.platformId || !submittedForm.modelId) {
    message.error('请选择平台和模型');
    return;
  }
  // 文件上传状态检查
  if (fileList.value.length === 0 || (!pendingHandle.value && !currentAssetUid.value)) {
    message.error('请上传文件');
    return;
  }
  // 新增API Key检查
  if (submittedForm.platformId) {
    const platform = await llmManager.getPlatformBasicInfo(submittedForm.platformId);
    if (!platform?.apiUrl || !platform?.apiKey) {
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
  if (isLoading.value || ocrSaveInFlight.value || pendingOcrSave.value || abortController.value) return;

  // OCR 本阶段不做重复提醒，仅去重/可靠保存/独立版本；但保守串行保护
  const unsettled = await window.electronAPI?.docUnsettledBizTasks({ biz: 'ocr' });
  if (!unsettled?.ok || !Array.isArray(unsettled.data)) {
    message.error('无法核对现有 OCR 任务，本次未开始识别，请重试');
    return;
  }
  let tasks = unsettled.data;
  // 尚未启动的旧 prepared 可安全取消，避免页面刷新/启动接口瞬断后卡住自身。状态变化时由主进程再次守卫。
  if (tasks.length > 0 && tasks.every(task => task.state === 'prepared' || task.state === 'preparing')) {
    for (const task of tasks) {
      const cancelled = await window.electronAPI?.docCancelling({ taskId: task.task_id }).catch(() => undefined);
      if (!cancelled?.ok) break;
    }
    const recheck = await window.electronAPI?.docUnsettledBizTasks({ biz: 'ocr' }).catch(() => undefined);
    if (!recheck?.ok || !Array.isArray(recheck.data)) {
      message.error('无法核对旧 OCR 任务是否已安全释放，本次未开始识别');
      return;
    }
    tasks = recheck.data;
  }
  if (tasks.length > 0) {
    unsettledOcrIds.value = tasks.filter(t => t.state === 'unknown' || t.state === 'cancelling').map(t => t.task_id);
    const unknown = tasks.some(t => t.state === 'unknown' || t.state === 'cancelling');
    message.warning(unknown
      ? t('pdfts.main.assets.ocrUnknownBusy')
      : t('pdfts.main.assets.ocrBusy'));
    return;
  }
  // 异步检查之后：可能在等待期间已有别的操作开始；初始化前必须在同一同步片段中再次确认未忙。
  if (isLoading.value || ocrSaveInFlight.value || pendingOcrSave.value || abortController.value) return;

  // 初始化状态
  isLoading.value = true;
  statusMessage.value = '转化中...';
  statusClass.value = 'processing';
  progressPercentage.value = 0;
  ocrResult.value = null;
  ocrCommitted.value = false;
  lastCommittedHistoryId.value = 0;
  showResultViewer.value = false;
  const runSequence = ++ocrRunSequence;
  abortController.value = new AbortController();
  const controller = abortController.value;
  const startTime = Date.now();
  let docTaskId = '';
  let requestMayBeSent = false;

  try {
    // 同一选择复用已登记原件，暂存句柄只在首次 verify 时使用。
    if (!currentAssetUid.value) {
      if (!pendingHandle.value) throw new Error('请重新选择文件');
      const verified = await verifyOrRestoreStaged(window.electronAPI, {
        handle: pendingHandle.value,
        displayName: fileList.value[0]?.name || '',
        biz: 'ocr',
      }, (content) => new Promise<boolean>((resolve) => {
        let settled = false;
        const finish = (value: boolean) => { if (!settled) { settled = true; resolve(value); } };
        dialog.warning({
          title: '恢复应用内原件', content, positiveText: '校验并恢复', negativeText: '暂不恢复', maskClosable: false,
          onPositiveClick: () => finish(true), onNegativeClick: () => finish(false), onClose: () => finish(false), onEsc: () => finish(false),
        });
      }));
      if (!verified.ok || !verified.assetUid) {
        throw new Error(verified.error || '文件校验失败');
      }
      currentAssetUid.value = verified.assetUid;
      if (verified.restored) pendingHandle.value = '';
      // 正常校验的暂存句柄保留到 prepare 成功后回收；显式恢复已消费暂存件，不能再把旧句柄送入 prepare。
    }
    const requestPayload = await formatRequestData(submittedForm, '');
    const snapshot = requestPayload.snapshot;
    const prepared = await window.electronAPI?.docPrepare({
      handle: pendingHandle.value || undefined,
      assetUid: currentAssetUid.value,
      displayName: fileList.value[0]?.name || '',
      biz: 'ocr',
      snapshot,
    });
    if (!prepared?.ok || !prepared.data) {
      throw new Error(prepared?.error || '任务准备失败');
    }
    pendingHandle.value = '';
    docTaskId = prepared.data.task_id;
    pendingDocTaskId.value = docTaskId;
    requestPayload.request.file_path = prepared.data.backend_path;
    // 在发 HTTP 前取得运行租约；接口失败不能继续发请求，不能把仍在后端跑的任务说成未启动。
    const started = await window.electronAPI?.docRunning({ taskId: docTaskId, backendTaskId: '' });
    if (!started?.ok) throw new Error(started?.error || '未能登记识别任务启动状态');
    if (abortController.value !== controller || runSequence !== ocrRunSequence || controller.signal.aborted) return;
    requestMayBeSent = true;
    await fetchEventSource('http://localhost:8089/pdf/sse_chat', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(requestPayload.request),
      signal: controller.signal,
      openWhenHidden: true,
      async onopen(response) {
        if (abortController.value !== controller || runSequence !== ocrRunSequence || controller.signal.aborted) throw new Error('旧识别连接已停止');
        if (!response.ok) throw new Error(`服务器返回错误状态 (${response.status})`);
        if (!response.headers.get('content-type')?.toLowerCase().startsWith('text/event-stream')) throw new Error('识别服务未返回事件流');
      },
      onmessage(ev) {
        if (!isLoading.value || abortController.value !== controller) return;
        if (!ev.data) {
          console.log('sse_chat: ev.data is empty');
          return;
        }
        // 后端 SSE 事件格式为 data:{content:...}；解析失败仅记录，不打断流
        let data: any = null;
        let content_data: any = null;
        try {
          data = JSON.parse(ev.data);
          // content 可能是对象也可能是字符串，统一容错解析
          const rawContent = data?.data?.content;
          content_data = typeof rawContent === 'string' ? JSON.parse(rawContent) : (rawContent ?? {});
        } catch (parseError) {
          console.error('sse_chat 消息解析失败:', parseError);
          return;
        }
        if (!content_data) return;
        const progress = content_data.progress;
        // progress=100 + md_file 是该后端契约的完整成功结果；非致命警告不当作失败丢结果。
        const is_error = Boolean(content_data.error) && !(progress === 100 && content_data.md_file);
        const msg = content_data.msg;
        const timeUsed = Math.floor((Date.now() - startTime) / 1000);
        progressPercentage.value = progress;
        if (!(progress === 100 && content_data.md_file)) statusMessage.value = `${msg} | 用时 ${timeUsed}s`;
        if (is_error) {
          if (pendingOcrSave.value || docTaskId === '' || !isLoading.value) return;
          statusClass.value = 'error';
          isLoading.value = false;
          statusMessage.value = `⚠️ 转换失败: ${msg}`;
          void window.electronAPI?.docFailed({ taskId: docTaskId, error: String(msg || '转换失败') });
          return;
        }
        statusClass.value = 'processing';
        if (progress === 100 && !pendingOcrSave.value) {
          ocrRunSequence += 1;
          const serverTimeUsed = Math.floor((Date.now() - startTime) / 1000);
          if (!docTaskId) {
            statusMessage.value = '⚠️ 任务标识缺失，无法安全保存识别结果';
            statusClass.value = 'error';
            isLoading.value = false;
            return;
          }
          if (!content_data.md_file) {
            statusMessage.value = '⚠️ 识别已结束，但未返回可保存的 Markdown 结果';
            statusClass.value = 'error';
            isLoading.value = false;
            void reportOcrUnknown(docTaskId, '识别已结束但缺少 Markdown 输出');
            return;
          }
          isLoading.value = false;
          progressPercentage.value = 100;
          statusMessage.value = '识别完成，正在保存结果…';
          const token = getCurrentInstance();
          const persistPending = async (value: PendingOcrSave) => {
            // 切换/离开页面不在卸载瞬间提交；等用户回到列表从任务入口重试，页内重试仍即时执行。
            if (unmounted || (token && !token.isMounted)) return;
            // 在本页内作废旧的已保存/已删除页面实例，结果仍可由待保存记录重新解析。
            ocrCommitted.value = false;
            lastCommittedHistoryId.value = 0;
            await saveOcrResult(value);
          };
                  // 结果与设置都在收到完成事件时冻结；后续表单编辑或重启重试不改变它。
          const pending: PendingOcrSave = createFrozenOcrSave({
            taskId: docTaskId,
            mdName: String(content_data.md_file),
            docxName: String(content_data.docx_file || ''),
            platformId: String(submittedForm.platformId || ''),
            platformName: String(requestPayload.platformName || ''),
            modelId: String(submittedForm.modelId || ''),
            modelName: String(requestPayload.modelName || ''),
            timeConsumed: serverTimeUsed,
            totalPages: Number(content_data.total_pages ?? 0),
            fileType: String(content_data.file_type || ''),
          });
          pendingOcrSave.value = pending;
          localStorage.setItem('pendingOcrSaveV1', JSON.stringify(pending));
          // OCR 无后端任务 id/取消确认；任务只要已发出，不把渲染层主动 abort 当作后端已停止。
          isLoading.value = false;
          const runningController = abortController.value === controller ? controller : null;
          abortController.value = null;
          runningController?.abort();
          void persistPending(pending);
        }
      },
      onclose() {
        // 正常结束后由保存重试路径接管；连接意外断开且未收到完整结果时，保守保留输入。
        if (abortController.value === controller && isLoading.value && runSequence === ocrRunSequence) {
          // 后端无 task_id/取消协议：只有实际发出过请求的任务才转未知。
          if (docTaskId) {
            void reportOcrUnknown(docTaskId, '连接关闭且未收到完成结果');
            statusMessage.value = '识别连接已断开，后端状态未确认，已保留保护';
          } else {
            statusMessage.value = '识别连接在启动前中断，请重试';
          }
          overflowUnknown('');
          statusClass.value = 'error';
        }
      },
      onerror(err) {
        if (abortController.value === controller && runSequence === ocrRunSequence) overflowUnknown(docTaskId);
        // SDK retries whenever onerror returns normally. Throwing always stops retries, even for stale streams.
        throw err instanceof Error ? err : new Error(String(err));
      },
    });
  } catch (error) {
    if (runSequence !== ocrRunSequence) return;
    if (error instanceof Error && error.name === 'AbortError') {
      if (abortController.value === controller) {
        // 前端关闭流不等于后端已停止。
        if (docTaskId) void reportOcrUnknown(docTaskId, '前端中止但后端状态未知');
        else if (pendingDocTaskId.value && pendingDocTaskId.value === docTaskId) void window.electronAPI?.docCancelling({ taskId: pendingDocTaskId.value });
        abortController.value = null;
        isLoading.value = false;
      }
      if (pendingOcrSave.value) isLoading.value = true;
      return;
    }
    if (docTaskId) {
      void reportOcrUnknown(docTaskId, error instanceof Error ? error.message : String(error));
    } else {
      // 尚未取得运行租约：可安全终结准备件，避免空白预检租约挡住后续保存判断。
      if (!requestMayBeSent && pendingDocTaskId.value && pendingDocTaskId.value === docTaskId) {
        void window.electronAPI?.docCancelling({ taskId: pendingDocTaskId.value });
        pendingDocTaskId.value = '';
      }
    }
    ocrRunSequence += 1;
    abortController.value = null;
    isLoading.value = false;
    statusMessage.value = docTaskId ? '识别结果未确认，已保留当前任务与原件的保护' : '转化未启动，请检查文件或配置后重试';
    statusClass.value = 'error';
    console.error('转化失败:', error);
  } finally {
    checkingOcrGuard.value = false;
  }
  return;
  } finally {
    checkingOcrGuard.value = false;
  }
};

const reportOcrUnknown = async (taskId: string, error: string) => {
  const res = await window.electronAPI?.docUnknown({ taskId, error }).catch(() => undefined);
  if (!res?.ok) console.warn('未能登记 OCR 状态保护:', res?.error || '未知错误');
  if (!unmounted) await refreshUnsettledOcr();
};

const overflowUnknown = (taskId: string) => {
  const controller = abortController.value;
  if (!controller) return;
  ocrRunSequence += 1;
  abortController.value = null;
  controller.abort();
  isLoading.value = false;
  statusClass.value = 'error';
  if (taskId) reportOcrUnknown(taskId, '网络或结果流中断，状态未知');
};

// 终止转化：后端无取消协议，保留 running/unknown 的保守保护，不清理在途输入。
const handleAbort = async () => {
  const taskId = pendingDocTaskId.value;
  if (pendingOcrSave.value || !abortController.value) {
    if (pendingOcrSave.value && !ocrCommitted.value) message.warning('识别已完成，仅保存尚未成功；请重试保存或等待保存结束');
    return;
  }
  const wasRunning = isLoading.value && Boolean(abortController.value);
  const controller = abortController.value;
  if (!wasRunning) return;
  abortController.value = null;
  isLoading.value = false;
  controller?.abort();
  statusMessage.value = wasRunning ? '转化已中止（后端可能仍在处理，已保留保护）' : '转化已停止';
  statusClass.value = wasRunning ? 'error' : '';
  if (!wasRunning) return;
  if (taskId) {
    await reportOcrUnknown(taskId, '用户中止但后端未确认停止');
  } else {
    // 请求尚未发出：prepared 未运行可安全释放，工作副本只由主进程清理。
    const preparedDocId = pendingDocTaskId.value;
    if (preparedDocId) await window.electronAPI?.docCancelling({ taskId: preparedDocId });
  }
};

// 保存失败重试：重放仍缺少的领养步骤和历史提交，始终使用首次识别完成时的冻结结果。
const retryOcrSave = async () => {
  const pending = pendingOcrSave.value;
  if (!pending) {
    message.warning('没有可重试的识别结果');
    return;
  }
  await saveOcrResult(pending);
}

// 关闭结果预览时清空路径
watch(showResultViewer, (show) => {
  if (!show) ocrResultMdPath.value = '';
});

</script>

<style scoped>
.upload-dragger {
    padding: 2px;
    /* max-height: 40px; */
    min-height: 60px;
}

.upload-area {
    height: 40%;
}
.status-message {
  width: 100%;
  padding: 8px;
  border-radius: 4px;
}
.status-message.error {
  background-color: #fff2f0;
  border: 1px solid #ffccc7;
  color: #ff4d4f;
}
.status-message.processing {
  background-color: #e6f7ff;
  border: 1px solid #91d5ff;
  color: #1890ff;
}
.log-container {
  width: 100%;
  height: 100px;
  border: 1px solid #d9d9d9;
  border-radius: 4px;
  overflow: auto;
}
.ocr-result-card {
  width: 100%;
  box-sizing: border-box;
  border: 1px solid #b7dfc5;
  border-radius: 10px;
  background: #f5fbf7;
  padding: 10px 14px;
  display: flex;
  justify-content: center;
}
</style>
