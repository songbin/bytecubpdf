<template>
  <div class="history-container">
    <!-- PDF 预览弹窗 -->
    <n-modal
      v-model:show="showPdfViewer"
      preset="card"
      :mask-closable="false"
      style="width: 100vw; height: 100vh; max-width: 100%;"
      :bordered="false"
      :closable="false"
      content-style="padding: 0;"
    >
      <template #header>
        <div style="display: flex; justify-content: space-between; width: 100%;">
          <span>文档预览</span>
          <n-button-group>
            <n-button
              tertiary
              circle
              @click="maximizeWindow"
              aria-label="最大化窗口"
              class="control-btn custom-btn"
            >
              <template #icon>
                <n-icon style="font-size: 12px"><Maximize /></n-icon>
              </template>
            </n-button>
            <n-button
              circle
              type="error"
              @click="handleSourceCloseViewer"
              aria-label="关闭窗口"
              class="control-btn close-btn"
            >
              <template #icon>
                <n-icon style="font-size: 14px"><Close /></n-icon>
              </template>
            </n-button>
          </n-button-group>
        </div>
      </template>
      <PdfViewer
        :file-path="currentPdfPath"
        :kind="viewingSourceIsImage ? 'image' : 'pdf'"
        style="width: 100%; height: 100%;"
      />

     
    </n-modal>

    <n-modal
      v-model:show="showMdViewer"
      preset="card"
      :mask-closable="false"
      style="width: 100vw; height: 100vh; max-width: 100%;"
      :bordered="false"
      :closable="false"
      content-style="padding: 0;"
    >
      <template #header>
        <div style="display: flex; justify-content: space-between; width: 100%;">
          <span>文档预览</span>
          <n-button-group>
            <n-button
              tertiary
              circle
              @click="maximizeWindow"
              aria-label="最大化窗口"
              class="control-btn custom-btn"
            >
              <template #icon>
                <n-icon style="font-size: 12px"><Maximize /></n-icon>
              </template>
            </n-button>
            <n-button
              circle
              type="error"
              @click="handleCloseMarkdownfViewer"
              aria-label="关闭窗口"
              class="control-btn close-btn"
            >
              <template #icon>
                <n-icon style="font-size: 14px"><Close /></n-icon>
              </template>
            </n-button>
          </n-button-group>
        </div>
      </template>
    
       <MarkdownViewer
        :source="markdownSource"
        :history-id="markdownHistoryId"
        title="文档预览"
      />
      
    </n-modal>

    <!-- PDF 对比预览弹窗 -->
    <!-- PDF 对比预览弹窗 -->
    <n-modal
      v-model:show="showCompareViewer"
      preset="card"
      :mask-closable="false"
      style="width: 100vw; height: 100vh; max-width: 100%;"
      :bordered="false"
      :closable="false"
      content-style="padding: 0;"
    >
      <template #header>
        <div style="display: flex; justify-content: space-between; width: 100%;">
          <span>对比预览</span>
          <n-button-group>
            <n-button
              tertiary
              circle
              @click="maximizeWindow"
              aria-label="最大化窗口"
              class="control-btn custom-btn"
            >
              <template #icon>
                <n-icon style="font-size: 12px"><Maximize /></n-icon>
              </template>
            </n-button>
            <n-button
              circle
              type="error"
              @click="handleCloseCompareViewer"
              aria-label="关闭窗口"
              class="control-btn close-btn"
            >
              <template #icon>
                <n-icon style="font-size: 14px"><Close /></n-icon>
              </template>
            </n-button>
          </n-button-group>
        </div>
      </template>
      <div class="ocr-compare-container">
        <div class="ocr-compare-pane">
          <PdfViewer
            :file-path="currentPdfLeft"
            :kind="row?.ext2 === 'image' ? 'image' : 'pdf'"
            style="width: 100%; height: 100%;"
          />
        </div>
        <div class="ocr-compare-pane">
          <MarkdownViewer
            :source="compareMdPath"
            :history-id="markdownHistoryId"
            title="对比预览"
            style="width: 100%; height: 100%;"
          />
        </div>
      </div>
    </n-modal>
    <n-flex justify="end" style="margin-bottom: 12px" :size="8">
  <n-button 
    size="small" 
    tertiary 
    type="info"
    @click="handleOpenPDFSourceDir"
  >
    <template #icon>
      <n-icon><Folder/></n-icon>
    </template>
    原始PDF目录
  </n-button>

  <n-button 
    size="small" 
    tertiary 
    type="info"
    @click="handleOpenImageSourceDir"
  >
    <template #icon>
      <n-icon><Folder/></n-icon>
    </template>
    原始图片目录
  </n-button>
  <n-button 
    size="small" 
    tertiary 
    type="success"
    @click="handleOpenWordDir"
  >
    <template #icon>
      <n-icon><Folder/></n-icon>
    </template>
    word文件目录
  </n-button>
  <n-button 
    size="small" 
    tertiary 
    type="success"
    @click="handleOpenMarkdownWordDir"
  >
    <template #icon>
      <n-icon><Folder/></n-icon>
    </template>
    MD文件目录
  </n-button>
</n-flex>
    <!-- 数据表格 -->
    <n-data-table
      :columns="columns"
      :data="data"
      :loading="isLoading"
      :max-height="400"
      :scroll-x="950"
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
    <HelpFloatButton url="https://www.docfable.com/docs/usage/translatementor/ocrhistory.html" />
  </div>
</template>

<script lang="ts" setup>
import { ref, reactive, onMounted, onBeforeUnmount } from 'vue';
import { Folder } from '@vicons/carbon';
import { NDataTable, NFlex, NPagination, useDialog, NSpace, NButton, NTooltip, NModal, NIcon, NButtonGroup, useMessage } from 'naive-ui';
import { h } from 'vue';
import { useI18n } from 'vue-i18n';
import { TranslateHistory } from '@/renderer/model/translate/TranslateHistory';
import { TranslateHistoryManager } from '@/renderer/service/manager/TranslateHistoryManager';
import PdfViewer from '../PdfViewer.vue';
import { Maximize, Close } from '@vicons/carbon';
import MarkdownViewer from '@/renderer/components/pdftranslate/ocr/MarkdownView.vue'
import HelpFloatButton from '@/renderer/components/common/HelpFloatButton.vue'

const historyManager = new TranslateHistoryManager();
const dialog = useDialog()
const { t } = useI18n()
const deleteRemoveSource = ref(true); // 新记录默认勾选“同时清理应用内原件副本”
defineOptions({
  name: 'OcrHistory'

})
// 表格列定义
// 在导入部分添加 TableColumn 类型
import { TableColumn } from 'naive-ui/es/data-table/src/interface';

// 修改 columns 定义
const columns: TableColumn<TranslateHistory>[] = [
  {
    title: '文件',
    key: 'sourceFile',
    ellipsis: true,
    width: 120,
    render: (row: TranslateHistory) =>
      h(
        NTooltip,
        { trigger: 'hover' },
        {
          default: () => row.sourceFile,
          trigger: () => h('span', { style: 'width: 100%' }, row.sourceFile),
        }
      ),
  },
  {
  title: '类型',
    key: 'ext2',
    ellipsis: true,
    width: 120,
    render: (row: TranslateHistory) =>
      h(
        NTooltip,
        { trigger: 'hover' },
        {
          default: () => row.sourceFile,
          trigger: () => h('span', { style: 'width: 100%' }, row.ext2),
        }
      ),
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
  
  { title: '页数', key: 'totalPages', width: 80 },
  { title: '耗时(秒)', key: 'timeConsumed', width: 80 },
  { title: '创建时间', key: 'createdAt', width: 180 },
  {
    title: '操作',
    key: 'actions',
    width: 200,
    fixed: 'right',
    render(row: TranslateHistory) {
      return h(NSpace, { justify: 'start', size: 'small' }, () => [
        h(
          NButton,
          {
            size: 'small',
            type: 'primary',
            text: true,
            onClick: () => handleViewSource(row.sourceFile, row.ext2, row),
          },
          () => '看源'
        ),
        h(
          NButton,
          {
            size: 'small',
            type: 'success',
            text: true,
            onClick: () => handleViewMarkdownTarget(row.ext4, row),
          },
          () => '看MD'
        ),
        h(
          NButton,
          {
            size: 'small',
            type: 'success',
            text: true,
            onClick: () => handleCompare(row.sourceFile, row.ext4, row.ext2, row),
          },
          () => '对比'
        ),
        h(
          NButton,
          {
            size: 'small',
            type: 'success',
            text: true,
            onClick: () => handleViewWordTarget(row.ext3, row),
          },
          () => '导出word'
        ),
        h(
          NButton,
          {
            size: 'small',
            type: 'success',
            text: true,
            onClick: () => handleDelete(row.id),
          },
          () => '删除'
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

// 加载数据
const loadData = async () => {
  try {
    isLoading.value = true;
    const [historyData, totalCount] = await Promise.all([
      historyManager.getPage(pagination.page, pagination.pageSize, 'ocr'),
      historyManager.getTotalCount('ocr'),
    ]);
    data.value = historyData;
    total.value = totalCount;
    totalPages.value = Math.ceil(totalCount / pagination.pageSize);
  } catch (error) {
    console.error('加载历史记录失败:', error);
  } finally {
    isLoading.value = false;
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
  loadData();
  // 多窗口协同：其它窗口删除后刷新当前列表
  try {
    offDocDeleted = window.electronAPI?.onDocDeleted(() => { void loadData(); });
    offDocCommitted = window.electronAPI?.onDocCommitted((payload) => {
      if (payload?.business === 'ocr') void loadData();
    });
  } catch { /* 事件监听失败不影响主流程 */ }
});
onBeforeUnmount(() => {
  offDocDeleted?.();
  offDocCommitted?.();
});

// PDF 预览相关逻辑
const message = useMessage();
const showPdfViewer = ref(false);
const showMdViewer = ref(false);
const showCompareViewer = ref(false);
const currentPdfLeft = ref('');
const currentPdfRight = ref('');
const compareMdPath = ref('');
const currentPdfPath = ref('');
const markdownSource = ref(''); // 用于存储 Markdown 内容（绝对路径或 doc: 键）
const markdownHistoryId = ref(0);
const viewingSourceIsImage = ref(false);
let offDocDeleted: (() => void) | undefined;
let offDocCommitted: (() => void) | undefined;
const handleCompare = async (source: string | undefined, target: string | undefined, file_type:string| undefined, row?: TranslateHistory) => {
  void source; void target;
  try {
    // 新记录：两侧都经主进程按资产身份解析，不拼接历史字符串
    if (row?.id != null) {
      const [left, right] = await Promise.all([
        window.electronAPI?.docReadRecord({ historyId: row.id, kind: 'source' }),
        window.electronAPI?.docReadRecord({ historyId: row.id, kind: 'md' }),
      ]);
      if (left?.path && right?.path) {
        currentPdfLeft.value = left.path;
        viewingSourceIsImage.value = file_type === 'image';
        // 右栏 Markdown 经 historyId 受控读取，不依赖全局内存映射
        markdownHistoryId.value = row.id;
        currentPdfRight.value = right.path;
        compareMdPath.value = '';
        showCompareViewer.value = true;
        return;
      }
    }
    const fullSourcePath = row?.id != null ? await window.electronAPI?.docReadRecord({ historyId: row.id, kind: 'source' }) : undefined;
    const fullTargetPath = row?.id != null ? await window.electronAPI?.docReadRecord({ historyId: row.id, kind: 'md' }) : undefined;
    if (!fullSourcePath?.path || !fullTargetPath?.path) {
      message.warning('对比所需的原件或 Markdown 不存在、已缺失，或不是受控文档');
      return;
    }
    currentPdfLeft.value = fullSourcePath.path;
    currentPdfRight.value = fullTargetPath.path;
    markdownHistoryId.value = row!.id!;
    compareMdPath.value = '';
    showCompareViewer.value = true;
  } catch (error) {
    message.error(`打开对比失败: ${error instanceof Error ? error.message : String(error)}`);
  }
};

const handleCloseCompareViewer = () => {
  showCompareViewer.value = false;
  currentPdfLeft.value = '';
  currentPdfRight.value = '';
  compareMdPath.value = '';
  markdownHistoryId.value = 0;
};
const handleViewSource = async (path: string| undefined, file_type:string| undefined, row?: TranslateHistory) => {
  void path;
  try {
    if (row?.id != null) {
      const result = await window.electronAPI?.docReadRecord({ historyId: row.id, kind: 'source' });
      if (result?.path) {
        currentPdfPath.value = result.path;
        viewingSourceIsImage.value = file_type === 'image';
        showPdfViewer.value = true;
        return;
      }
    }
    message.warning('源文件不存在、已缺失，或不是受控的文档记录');
    
  } catch (error) {
    message.error(`打开源文件失败: ${error instanceof Error ? error.message : String(error)}`);
  }
};
const handleSourceCloseViewer = () => {
    showPdfViewer.value = false;
    currentPdfPath.value = '';
    viewingSourceIsImage.value = false;
};
const handleDelete = (id: number|undefined) => {
  if (!id) {
    message.error('记录不存在');
    return;
  }
  deleteRemoveSource.value = true;
  dialog.warning({
    title: '确认删除',
    content: () => h('div', [
      h('div', { style: 'margin-bottom: 8px;' }, '确认删除记录以及对应文件？'),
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
          h('span', '同时清理应用内原件副本（仅当无其它记录或任务引用时才会删除）'),
        ],
      ),
    ]),
    positiveText: '确认',
    negativeText: '取消',
    onPositiveClick: async () => {
      await fileDelete(id, deleteRemoveSource.value);
    }
  })
}
const fileDelete = async (id: number|undefined, removeSource: boolean) => {
  if (!id) return;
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
    if (!result) throw new Error('删除失败');
    if (result.warnings?.length) {
      result.warnings.forEach(w => message.warning(w));
    }
    if (!result.rowRemoved) {
      message.warning(result.retryable ? '删除未完成（文件受保护），可稍后重试' : '记录不存在或删除失败');
      return;
    }
    if (result.retryable) {
      message.warning('部分文件删除失败，可稍后重试');
    } else if (removeSource && !result.sourceRemoved && ['remove-failed', 'failed', 'not-a-regular-file', 'symlink-refused', 'reparse-point-refused', 'path-outside-trusted-roots', 'path-unverifiable'].includes(result.sourceKeepReason)) {
      message.warning('记录已删除，但原件副本未能清理，仍保留文件与登记；请检查原路径后再处理');
    } else if (removeSource && !result.sourceRemoved && (/^(referenced-by-|blocked-by-)/.test(result.sourceKeepReason) || ['other-successful-history', 'blocked-by-task-running', 'blocked-by-task-adopting', 'blocked-by-task-cancelling', 'blocked-by-task-unknown'].includes(result.sourceKeepReason))) {
      // 其它记录或任务仍引用时，原件按批准规则保留，不能宣称已连同原件清理。
      message.success('记录及本任务文件已删除；原件副本仍被其它记录或任务引用而保留');
    } else {
      message.success('删除成功');
    }
    loadData();
  } catch (error) {
    message.error(`删除失败: ${error instanceof Error ? error.message : String(error)}`);
  }
}
const handleViewWordTarget = async (path: string| undefined, row?: TranslateHistory) => {
  void path;
  try {
    let fullPath = '';
    if (row?.id != null) {
      const result = await window.electronAPI?.docReadRecord({ historyId: row.id, kind: 'docx' });
      if (result?.path) fullPath = result.path;
    }
    if (!fullPath) {
      message.warning('Word 文件不存在、已缺失，或不是受控的文档记录');
      return;
    }
    // 仅按主进程解析的已登记输出打开，不接受渲染层拼接或任意外部路径。
    const opened = await window.electronAPI?.docOpenRecord({ historyId: row!.id!, kind: 'docx' });
    if (!opened?.ok) message.error(opened?.error || '打开 Word 文件失败');
  } catch (error) {
    message.error(`打开目标文件失败: ${error instanceof Error ? error.message : String(error)}`);
  }
};

const handleViewMarkdownTarget = async (path: string| undefined, row?: TranslateHistory) => {
  void path;
  try {
    const historyId = row?.id;
    if (historyId != null) {
      const result = await window.electronAPI?.docReadRecord({ historyId, kind: 'md' });
      if (result?.path) {
        // Markdown 经 historyId 受控读取（刷新/跨窗口可打开），不依赖全局内存映射
        markdownHistoryId.value = historyId;
        markdownSource.value = result.displayName || '';
        showMdViewer.value = true;
        return;
      }
    }
    message.warning('MD 文件不存在、已缺失，或不是受控的文档记录');
  } catch (error) {
    message.error(`打开目标文件失败: ${error instanceof Error ? error.message : String(error)}`);
  }
};

const handleCloseMarkdownfViewer = () => {
  showMdViewer.value = false;
  markdownSource.value = '';
  markdownHistoryId.value = 0;
};
 
// 最大化窗口
const maximizeWindow = async () => {
  try {
    await (window as any).window.electronAPI?.maximizeWindow();
  } catch (error) {
    console.error('最大化窗口失败:', error);
  }
};

const handleOpenImageSourceDir = async () => {
  try {
    const uploadDir = await (window as any).window.electronAPI?.getUploadOcrImagePath();
    await (window as any).window.electronAPI?.openPath(uploadDir);
  } catch (error) {
    message.error(`打开源目录失败: ${error instanceof Error ? error.message : String(error)}`);
  }
};

const handleOpenPDFSourceDir = async () => {
  try {
    const uploadDir = await (window as any).window.electronAPI?.getUploadDirPath();
    await (window as any).window.electronAPI?.openPath(uploadDir);
  } catch (error) {
    message.error(`打开源目录失败: ${error instanceof Error ? error.message : String(error)}`);
  }
};

const handleOpenWordDir = async () => {
  try {
    const translateDir = await (window as any).window.electronAPI?.getUploadOcrResultDocxPath();
    await (window as any).window.electronAPI?.openPath(translateDir);
  } catch (error) {
    message.error(`打开翻译目录失败: ${error instanceof Error ? error.message : String(error)}`);
  }
};

const handleOpenMarkdownWordDir = async () => {
  try {
    const translateDir = await (window as any).window.electronAPI?.getUploadOcrResultMdPath();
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
.ocr-compare-container {
  display: flex;
  gap: 8px;
  width: 100%;
  height: calc(100vh - 72px);
  padding: 8px;
  box-sizing: border-box;
}
.ocr-compare-pane {
  flex: 1;
  min-width: 0;
  overflow: hidden;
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
/* 调整按钮内容布局 */
:deep(.n-button__content) {
  display: flex !important;
  align-items: center;
  justify-content: center;
  padding: 0 !important;
}
</style>
