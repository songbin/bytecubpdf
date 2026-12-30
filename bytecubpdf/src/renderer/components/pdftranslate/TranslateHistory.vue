<template>
  <div class="history-container">
    <!-- 单文件预览沿用 iframe，支持原文、单语译文和原生双语对照 -->
    <PdfPreviewModal
      v-model:show="showPdfViewer"
      :documents="previewDocuments"
      :initial-kind="previewKind"
    />

    <!-- 同原件版本导航弹窗：列出该原件全部可核实的翻译版本，可直接预览/对比/定位 -->
    <RelatedVersionsModal
      v-model:show="versionsVisible"
      :anchor="versionsAnchor"
      @preview="(historyId, kind) => void previewByHistory(historyId, kind)"
      @compare="(historyId) => void compareByHistory(historyId)"
      @locate="(historyId) => void locateRelated(historyId)"
    />

    <!-- PDF 对比预览弹窗 -->
    <n-modal
      v-model:show="showCompareViewer"
      preset="card"
      :mask-closable="false"
      style="width: 100vw;z-index: 1000; height: 100vh; max-width: 100%;"
      :bordered="false"
      :closable="false"
      content-style="padding: 0;"
       
    >
      
      <PdfCompareViewer
        :file-path-left="currentPdfLeft"
        :file-path-right="currentPdfRight"
        style="width: 100%; height: 100%;"
        @close="handleCloseCompareViewer"
      />
    </n-modal>

    <!-- 错误详情对话框 -->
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
          翻译错误详情 - 共 {{ currentErrors.length }} 条错误
        </template>
        <n-scrollbar style="max-height: 400px;">
          <div v-if="currentErrors.length > 0">
            <n-list hoverable clickable>
              <n-list-item v-for="(error, index) in currentErrors" :key="index">
                <n-text type="error">{{ index + 1 }}. {{ error }}</n-text>
              </n-list-item>
            </n-list>
          </div>
          <n-empty v-else description="暂无错误信息" />
        </n-scrollbar>
      </n-card>
    </n-modal>

    <n-flex justify="end" style="margin-bottom: 12px" :size="8">
  <n-button 
    size="small" 
    tertiary 
    type="info"
    @click="handleOpenSourceDir"
  >
    <template #icon>
      <n-icon><Folder/></n-icon>
    </template>
    {{ t('pdfts.history.directories.source') }}
  </n-button>
  <n-button 
    size="small" 
    tertiary 
    type="success"
    @click="handleOpenTranslateDir"
  >
    <template #icon>
      <n-icon><Folder/></n-icon>
    </template>
    {{ t('pdfts.history.directories.translate') }}
  </n-button>
</n-flex>
    <!-- 数据表格 -->
    <n-data-table
      :columns="columns"
      :data="data"
      :loading="isLoading"
      :max-height="400"
      :scroll-x="1290"
      :row-key="rowKey"
      :row-class-name="rowClassName"
      :row-props="rowProps"
      virtual-scroll
      remote
    />

    <!-- 分页器 -->
    <n-space justify="end" class="pagination-wrapper">
      <n-pagination
        v-model:page="pagination.page"
        v-model:page-size="pagination.pageSize"
        :page-count="totalPages"
        show-size-picker
        :page-sizes="[10, 20, 50]"
        @update:page="handlePageChange"
        @update:page-size="handlePageSizeChange"
      />
    </n-space>
    <HelpFloatButton url="https://www.docfable.com/docs/usage/translatementor/translatehistroy.html" />
  </div>
</template>

<script lang="ts" setup>
import { ref, reactive, onMounted, onBeforeUnmount, h, nextTick } from 'vue';
import { useRoute } from 'vue-router';
import { useI18n } from 'vue-i18n';
import { Folder } from '@vicons/carbon';
import { NDataTable, NFlex, NPagination, NSpace, useDialog,NButton, NTooltip, NModal, useMessage, NText, NList, NListItem, NScrollbar, NEmpty, NCard } from 'naive-ui';
import { TranslateHistory } from '@/renderer/model/translate/TranslateHistory';
import { TranslateHistoryManager } from '@/renderer/service/manager/TranslateHistoryManager';
import PdfPreviewModal from './PdfPreviewModal.vue';
import PdfCompareViewer from './PdfCompareViewer.vue';
import RelatedVersionsModal from './RelatedVersionsModal.vue';
import HelpFloatButton from '@/renderer/components/common/HelpFloatButton.vue'
const historyManager = new TranslateHistoryManager();
const dialog = useDialog()
const route = useRoute()
const { t } = useI18n()
defineOptions({
  name: 'TranslateHistory'
})
// 表格列定义
// 在导入部分添加 TableColumn 类型
import { TableColumn } from 'naive-ui/es/data-table/src/interface';

// 修改 columns 定义
const columns: TableColumn<TranslateHistory>[] = [
  {
    title: t('pdfts.history.columns.file'),
    key: 'sourceFile',
    width: 150,
    render: (row: TranslateHistory) =>
      h(
        NTooltip,
        { trigger: 'hover', style: 'max-width: 340px; word-break: break-all;' },
        {
          default: () => row.sourceFile,
          trigger: () => h('span', { style: 'display: block; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-weight: 500;' }, row.sourceFile),
        }
      ),
  },
  {
    title: '版本',
    key: 'versions',
    width: 70,
    render(row: TranslateHistory) {
      const id = row.id
      if (id == null) return h('span', { style: 'color: #9aa8a0; font-size: 12px;' }, '-')
      // 每个文件旁的同原件导航入口：弹窗内列出全部可核实的翻译版本。
      return h(
        NButton,
        { size: 'small', text: true, type: 'info', title: '查看此原件的全部翻译记录', onClick: () => openVersions(row) },
        () => '版本'
      );
    },
  },
    {
    title: '错误',
    key: 'ext5',
    width: 100,
    render: (row: TranslateHistory) => {
      if (!row.ext5 || row.ext5.trim() === '' || row.ext5 === '[]') {
        return h(NText, { style: 'color: #18a058; font-size: 13px;' }, () => '✓ 正常');
      }
      try {
        const errors = JSON.parse(row.ext5);
        const errorCount = Array.isArray(errors) ? errors.length : 0;
        return h(
          NButton,
          {
            size: 'small',
            type: 'error',
            text: true,
            onClick: () => handleViewErrors(row.ext5!),
          },
          () => `错误 (${errorCount})`
        );
      } catch {
        return h(NText, { type: 'default' }, () => '-');
      }
    }
  },
  {
    title: '平台',
    key: 'platformName',
    ellipsis: true,
    width: 80,
    render: (row: TranslateHistory) =>
      h(
        NTooltip,
        { trigger: 'hover' },
        {
          default: () => row.platformName,
          trigger: () => h('span', { style: 'width: 100%' }, row.platformName),
        }
      ),
  },
  {
    title: '模型',
    key: 'modelName',
    ellipsis: true,
    width: 120,
    render: (row: TranslateHistory) =>
      h(
        NTooltip,
        { trigger: 'hover' },
        {
          default: () => row.modelName,
          trigger: () => h('span', { style: 'width: 100%' }, row.modelName),
        }
      ),
  },
  { 
    title: '引擎', 
    key: 'translationEngine', 
    width: 100,
    render: (row: TranslateHistory) => row.translationEngine === 'babeldoc' ? 'BabelDOC' : row.translationEngine === 'pdfmath' ? 'PDFMath 1.x' : row.translationEngine
  },
  { title: '页数', key: 'totalPages', width: 80 },
  { title: '耗时(秒)', key: 'timeConsumed', width: 80 },
  {
    title: '创建时间',
    key: 'createdAt',
    width: 180,
    render: (row: TranslateHistory) => {
      if (!row.createdAt) return '-';
      // SQLite CURRENT_TIMESTAMP 返回 UTC 时间，需要明确指定为 UTC 时间
      // 在时间字符串末尾添加 'Z' 或替换空格为 'T' 并添加 'Z' 来表示 UTC 时间
      const dateStr = row.createdAt.replace(' ', 'T') + 'Z';
      const date = new Date(dateStr);
      return date.toLocaleString('zh-CN', {
        year: 'numeric',
        month: '2-digit',
        day: '2-digit',
        hour: '2-digit',
        minute: '2-digit',
        second: '2-digit',
        hour12: false
      });
    }
  },

  {
    title: t('pdfts.history.columns.actions'),
    key: 'actions',
    width: 330,
    fixed: 'right',
    render(row: TranslateHistory) {
      return h(NSpace, { justify: 'start', size: 'small' }, () => [
        h(
          NButton,
          {
            size: 'small',
            type: 'primary',
            text: true,
            onClick: () => handleViewSource(row.sourceFile, row),
          },
          () => t('pdfts.history.actions.source')
        ),
        h(
          NButton,
          {
            size: 'small',
            type: 'success',
            text: true,
            onClick: () => handleViewTarget(row.targetFile, 'mono', row),
          },
          () => t('pdfts.history.actions.mono')
        ),
        row.ext2 ? h(
          NButton,
          {
            size: 'small',
            type: 'success',
            text: true,
            onClick: () => handleViewTarget(row.ext2!, 'dual', row),
          },
          () => t('pdfts.history.actions.dual')
        ) : null,
        h(
          NButton,
          {
            size: 'small',
            type: 'warning',
            text: true,
            onClick: () => handleCompare(row.sourceFile, row.targetFile, row),
          },
          () => t('pdfts.history.actions.compare')
        ),
        h(
          NButton,
          {
            size: 'small',
            type: 'warning',
            text: true,
            onClick: () => handleDelete(row.id),
          },
          () => t('pdfts.history.actions.delete')
        ),
      ]);
    },
  },
];

// 响应式数据
const data = ref<TranslateHistory[]>([]);
const isLoading = ref(false);
const total = ref(0);

// 分页相关响应式对象
const pagination = reactive({
  page: 1,
  pageSize: 10,
  pageCount: 0,
});

// 计算总页数
const totalPages = ref(0);
const highlightedId = ref<number | null>(null);
const locator = /^\d+$/.test(String(route.query.historyId ?? '')) ? Number(route.query.historyId) : null;
let locatorConsumed = false;
let destroyed = false;
let historyRequest = 0;
let highlightTimer: number | null = null;
let offDocDeleted: (() => void) | undefined;
let offDocCommitted: (() => void) | undefined;

const rowKey = (row: TranslateHistory) => String(row.id);
const rowClassName = (row: TranslateHistory) =>
  row.id != null && row.id === highlightedId.value ? 'is-recent-result' : '';
const rowProps = (row: TranslateHistory) => row.id != null && row.id === highlightedId.value
  ? { 'data-located-history': String(row.id) } : {};
const showLocatedRow = async (id: number) => {
  await nextTick();
  if (destroyed) return;
  document.querySelector(`[data-located-history="${id}"]`)?.scrollIntoView({ block: 'nearest' });
  if (highlightTimer !== null) window.clearTimeout(highlightTimer);
  highlightTimer = window.setTimeout(() => { highlightedId.value = null }, 15000);
};

// ============ 同原件版本导航（每个文件旁的“版本”入口，弹窗展示） ============
const versionsVisible = ref(false);
const versionsAnchor = ref<{ historyId: number; displayName: string } | null>(null);
const openVersions = (row: TranslateHistory) => {
  if (row.id == null) return;
  versionsAnchor.value = { historyId: row.id, displayName: row.sourceFile };
  versionsVisible.value = true;
};

/** 从导航弹窗跳到表格中的对应行：不在当前页时先翻页再高亮，不启动任何翻译。 */
const locateRelated = async (historyId: number) => {
  if (!data.value.some(row => row.id === historyId)) {
    const page = await historyManager.getRecordPage(historyId, pagination.pageSize).catch(() => null);
    if (page != null && page !== pagination.page) {
      pagination.page = page;
      await loadData();
    }
  }
  highlightedId.value = historyId;
  void showLocatedRow(historyId);
};

// 加载数据
const loadData = async () => {
  const request = ++historyRequest;
  try {
    isLoading.value = true;
    let historyData: TranslateHistory[];
    let totalCount: number;
    if (locator !== null && !locatorConsumed) {
      locatorConsumed = true;
      const location = await historyManager.getRecordPage(locator, pagination.pageSize);
      if (request !== historyRequest || destroyed) return;
      pagination.page = location ?? 1;
      [historyData, totalCount] = await Promise.all([
        historyManager.getPage(pagination.page, pagination.pageSize),
        historyManager.getTotalCount(),
      ]);
      if (request !== historyRequest || destroyed) return;
      if (historyData.some(row => row.id === locator)) {
        highlightedId.value = locator;
      } else {
        message.warning(t('pdfts.history.notFound'));
      }
    } else {
      [historyData, totalCount] = await Promise.all([
        historyManager.getPage(pagination.page, pagination.pageSize),
        historyManager.getTotalCount(),
      ]);
    }
    if (request !== historyRequest || destroyed) return;
    data.value = historyData;
    if (historyData.some(row => row.id === locator && row.id === highlightedId.value)) void showLocatedRow(locator!);
    total.value = totalCount;
    totalPages.value = Math.ceil(totalCount / pagination.pageSize);
  } catch (error) {
    if (request !== historyRequest || destroyed) return;
    console.error('加载历史记录失败:', error);
    message.error(t('pdfts.history.loadFailed'));
  } finally {
    if (request === historyRequest && !destroyed) isLoading.value = false;
  }
};

// 分页变化处理
const handlePageChange = (newPage: number) => {
  pagination.page = newPage;
  loadData();
};

// 分页大小变化处理
const handlePageSizeChange = (newSize: number) => {
  pagination.pageSize = newSize;
  pagination.page = 1; // 重置到第一页
  loadData();
};

onMounted(() => {
  void loadData();
  // 多窗口协同：新增/删除结果或完成清理时刷新。返回退订，避免 keep-alive 反复挂载累积监听。
  try {
    offDocDeleted = window.electronAPI?.onDocDeleted(() => { void loadData(); });
    offDocCommitted = window.electronAPI?.onDocCommitted((payload) => {
      if (payload?.business === 'pdf') void loadData();
    });
  } catch { /* 事件监听失败不影响主流程 */ }
});
onBeforeUnmount(() => {
  destroyed = true;
  historyRequest += 1;
  if (highlightTimer !== null) window.clearTimeout(highlightTimer);
  offDocDeleted?.();
  offDocCommitted?.();
});

// PDF 预览相关逻辑
const message = useMessage();
const showPdfViewer = ref(false);
const previewKind = ref<'source' | 'mono' | 'dual'>('mono');
const previewDocuments = ref<Array<{ kind: 'source' | 'mono' | 'dual'; fileName: string }>>([]);

// 错误详情对话框相关
const showErrorDialog = ref(false);
const currentErrors = ref<string[]>([]);

const handleViewErrors = (errorsJson: string) => {
  try {
    const errors = JSON.parse(errorsJson);
    currentErrors.value = Array.isArray(errors) ? errors : [];
    showErrorDialog.value = true;
  } catch (error) {
    message.error('解析错误信息失败');
  }
};

// 预览不再由 renderer 拼路径：新记录经主进程按资产身份解析，旧记录按目录有界解析

const handleViewSource = async (path: string, row?: TranslateHistory) => {
  void path;
  const historyId = row?.id;
  if (historyId != null) {
    const result = await window.electronAPI?.docReadRecord({ historyId, kind: 'source' });
    if (result?.path) {
      // 主进程已受信解析：直接使用绝对路径，不依赖页面级内存映射
      previewKind.value = 'mono';
      previewDocuments.value = [{ kind: 'source', fileName: result.path }];
      showPdfViewer.value = true;
      return;
    }
  }
  message.warning('源文件不存在、已缺失，或不是受控的文档记录');
};

const handleViewTarget = async (path: string, kind: 'mono' | 'dual' = 'mono', row?: TranslateHistory) => {
  void path;
  if (row?.id != null) return previewByHistory(row.id, kind);
  message.warning('译文文件不存在、已缺失，或不是受控的文档记录');
};

/** 只读预览任一条历史记录的译文；主进程按资产身份受信解析，不启动翻译也不修改状态。 */
const previewByHistory = async (historyId: number, kind: 'mono' | 'dual') => {
  const result = await window.electronAPI?.docReadRecord({ historyId, kind }).catch(() => undefined);
  if (result?.path) {
    previewKind.value = kind;
    previewDocuments.value = [{ kind, fileName: result.path }];
    showPdfViewer.value = true;
    return;
  }
  message.warning('译文文件不存在、已缺失，或不是受控的文档记录');
};

// PDF 对比相关逻辑
const showCompareViewer = ref(false);
const currentPdfLeft = ref('');
const currentPdfRight = ref('');
const deleteRemoveSource = ref(true); // 新记录默认勾选“同时清理应用内原件副本”

const handleDelete = (id: number | undefined) => {
  if (!id) {
    message.error('记录不存在');
    return;
  }
  deleteRemoveSource.value = true;
  dialog.warning({
    title: t('pdfts.history.delete.title'),
    content: () => h('div', [
      h('div', { style: 'margin-bottom: 8px;' }, t('pdfts.history.delete.content')),
      h(
        'label',
        { style: 'display:flex; align-items:center; gap: 8px; cursor: pointer;' },
        [
          h('input', {
            type: 'checkbox',
            checked: deleteRemoveSource.value,
            onChange: (e: Event) => {
              deleteRemoveSource.value = (e.target as HTMLInputElement).checked;
            },
          }),
          h('span', t('pdfts.history.delete.removeSource')),
        ],
      ),
    ]),
    positiveText: t('pdfts.history.delete.confirm'),
    negativeText: t('pdfts.history.delete.cancel'),
    onPositiveClick: async () => {
      await fileDelete(id, deleteRemoveSource.value);
    },
  });
};

const fileDelete = async (id: number, removeSource: boolean) => {
  try {
    const kind = await window.electronAPI?.docHistoryKind({ historyId: id });
    let result;
    if (kind === 'new') {
      result = await window.electronAPI?.docDeleteHistory({ historyId: id, removeSource });
    } else if (kind === 'legacy') {
      result = await window.electronAPI?.docDeleteLegacyHistory({ historyId: id, removeSource });
    } else if (kind === 'retry-original') {
      const retried = await window.electronAPI?.docRetryPendingDeletion({ historyId: id });
      if (!retried?.ok) throw new Error(retried?.error || '原件清理重试失败');
      if (retried.done) message.success('原件副本已清理'); else message.warning('原件副本仍在受保护或路径暂不可清理，未删除其它文件');
      loadData();
      return;
    } else {
      message.warning('未找到该记录；如原件清理尚未完成，请重新打开历史页重试');
      return;
    }
    if (!result) {
      throw new Error('删除失败');
    }
    if (result.warnings?.length) {
      result.warnings.forEach(w => message.warning(w));
    }
    if (!result.rowRemoved) {
      // 保守保护：输出/原件删除未完成，业务行保留可重试，不假成功
      message.warning(result.retryable ? '删除未完成（文件受保护），可稍后重试' : '记录不存在或删除失败');
      return;
    }
    if (result.retryable) {
      message.warning(t('pdfts.history.delete.partialFailed'));
    } else if (removeSource && !result.sourceRemoved && ['remove-failed', 'failed', 'not-a-regular-file', 'symlink-refused', 'reparse-point-refused', 'path-outside-trusted-roots', 'path-unverifiable'].includes(result.sourceKeepReason)) {
      // Record disappeared but the copy is still on disk; do not say it was removed or blame another reference.
      message.warning('记录已删除，但原件副本未能清理，仍保留文件与登记；请检查原路径后再处理');
    } else if (removeSource && !result.sourceRemoved && ['other-successful-history', 'blocked-by-task-running', 'blocked-by-task-adopting', 'blocked-by-task-cancelling', 'blocked-by-task-unknown'].includes(result.sourceKeepReason) || removeSource && !result.sourceRemoved && /^(referenced-by-|blocked-by-)/.test(result.sourceKeepReason)) {
      // It is not a total failure, but never say the original was cleaned when another record/task still protects it.
      message.success(t('pdfts.history.delete.successWithOriginalKept'));
    } else {
      message.success(t('pdfts.history.delete.success'));
    }
    loadData();
  } catch (error) {
    message.error(`删除失败: ${error instanceof Error ? error.message : String(error)}`);
  }
};

const handleCompare = async (source: string, target: string, row?: TranslateHistory) => {
  void source; void target;
  if (row?.id != null) return compareByHistory(row.id);
  message.warning('对比所需的原件或译文不存在、已缺失，或不是受控的文档记录');
};

/** 原文与单语译文受控对比；同原件导航面板复用。 */
const compareByHistory = async (historyId: number) => {
  try {
    const [left, right] = await Promise.all([
      window.electronAPI?.docReadRecord({ historyId, kind: 'source' }),
      window.electronAPI?.docReadRecord({ historyId, kind: 'mono' }),
    ]);
    if (left?.path && right?.path) {
      currentPdfLeft.value = left.path;
      currentPdfRight.value = right.path;
      showCompareViewer.value = true;
      return;
    }
    message.warning('对比所需的原件或译文不存在、已缺失，或不是受控的文档记录');
  } catch (error) {
    message.error(`打开对比失败: ${error instanceof Error ? error.message : String(error)}`);
  }
};

const handleCloseCompareViewer = () => {
  showCompareViewer.value = false;
  currentPdfLeft.value = '';
  currentPdfRight.value = '';
};

// 最大化窗口
const maximizeWindow = async () => {
  try {
    console.log('最大化窗口');
    await (window as any).window.electronAPI?.maximizeWindow();
  } catch (error) {
    console.error('最大化窗口失败:', error);
  }
};

const handleOpenSourceDir = async () => {
  try {
    const uploadDir = await (window as any).window.electronAPI?.getUploadDirPath();
    await (window as any).window.electronAPI?.openPath(uploadDir);
  } catch (error) {
    message.error(`打开源目录失败: ${error instanceof Error ? error.message : String(error)}`);
  }
};

const handleOpenTranslateDir = async () => {
  try {
    const translateDir = await (window as any).window.electronAPI?.getTranslateDirPath();
    await (window as any).window.electronAPI?.openPath(translateDir);
  } catch (error) {
    message.error(`打开翻译目录失败: ${error instanceof Error ? error.message : String(error)}`);
  }
};
</script>

<style scoped>
.history-container {
  padding: 2px;
  width: 100%;
  box-sizing: border-box;
}
:deep(.n-data-table) {
  min-width: 100% !important;
}
.pagination-wrapper {
  margin-top: 20px;
  padding: 10px 0;
}
:deep(.n-data-table-tr.is-recent-result > td) {
  background-color: #edf8f1 !important;
}

.n-card {
  box-shadow: 0 2px 8px rgba(0, 0, 0, 0.1);
}
/* 新增按钮样式 */
:deep(.custom-btn) {
  width: 22px !important;
  height: 22px !important;
  background-color: #34495e !important;
  color: white !important;
  transition: background-color 0.2s ease !important;
}
:deep(.custom-btn:hover) {
  background-color: #2c3e50 !important;
}
:deep(.close-btn) {
  width: 22px !important;
  height: 22px !important;
  color: white !important;
  transition: background-color 0.2s ease !important;
  background-color: #e74c3c !important;
}
:deep(.close-btn:hover) {
  background-color: #c0392b !important;
}

/* 错误对话框样式 */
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
/* 调整按钮内容布局 */
:deep(.n-button__content) {
  display: flex !important;
  align-items: center;
  justify-content: center;
  padding: 0 !important;
}
</style>
