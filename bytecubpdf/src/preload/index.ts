import { contextBridge, ipcRenderer, webUtils } from 'electron'
import {LogLevel,FileDownloadItem,DownloadProgress} from '@/shared/constants/dfconstants'
import type { DocumentServiceId, DocumentServicesSettings, SaveDocumentServiceInput } from '@/shared/documentServices'
import type { Biz } from '@/shared/bizTypes'
// 添加点击事件监听器防止事件冒泡问题
// document.addEventListener('click', (e) => {
//   e.stopPropagation()
// }, true)
contextBridge.exposeInMainWorld('electronAPI', {
  // 窗口操作
  minimizeWindow: () => ipcRenderer.invoke('minimize-window'),
  maximizeWindow: () => ipcRenderer.invoke('maximize-window'),
  isWindowMaximized: () => ipcRenderer.invoke('is-window-maximized'),
  closeWindow: () => ipcRenderer.invoke('close-window'),
  
  // 文件对话框
  openDirectory: () => ipcRenderer.invoke('dialog:openDirectory'),
  openPath: (path: string) => ipcRenderer.invoke('openPath', path),
  pathJoin: (...paths: string[]) => ipcRenderer.invoke('path:join', ...paths),
  // 数据库接口
  DbInit: () => ipcRenderer.invoke('db:init'),
  DbGetInstance: () => ipcRenderer.invoke('db:get-instance'),
  DbClose: () => ipcRenderer.invoke('close'),
  DbQuery: (sql: string, params?: any[]) => ipcRenderer.invoke('db:query', sql, params),
  DbExecute: (sql: string, params?: any[]) => ipcRenderer.invoke('db:execute', sql, params),
  DbBeginTransaction: () => ipcRenderer.invoke('db:begin-transaction'),
  DbCommit: () => ipcRenderer.invoke('db:commit'),
  DbRollback: () => ipcRenderer.invoke('db:rollback'),
  DbGetInstancePath: () => ipcRenderer.invoke('db:get-instance'),
  getFileStoragePath: () => ipcRenderer.invoke('config:getFileStoragePath'),
  getLastFileStoragePath: () => ipcRenderer.invoke('config:getLastFileStoragePath'),
  getInitPath: () => ipcRenderer.invoke('config:getInitPath'),
  saveFileStoragePath: (path: string) => ipcRenderer.invoke('config:saveFileStoragePath', path),
  getDocumentServices: (): Promise<DocumentServicesSettings> => ipcRenderer.invoke('config:getDocumentServices'),
  saveDocumentService: (serviceId: DocumentServiceId, input: SaveDocumentServiceInput): Promise<DocumentServicesSettings> =>
    ipcRenderer.invoke('config:saveDocumentService', serviceId, input),
  DbInitTables: () => ipcRenderer.invoke('db:initTables'),
  // 下载目标资源文件
  downloadResourceFile: (target: FileDownloadItem) => ipcRenderer.invoke('download-resource-file', target),

 
  listenDownloadProgress: (callback: (progress: DownloadProgress) => void) => {
    ipcRenderer.on('download-progress', (_, progress) => callback(progress));
  },
  // 移除进度监听事件处理
  removeDownloadProgressListener: () => {
    ipcRenderer.removeAllListeners('download-progress');
  },
 //校验哪些资源文件需要下载
  verifyFileDownloads: () => ipcRenderer.invoke('verify-resource-downloads'),
  verifyFilePathDownloads: () => ipcRenderer.invoke('verify-resource-path-downloads'),
 
  //系统路径
  getRootPath: () => ipcRenderer.invoke('dir:root'),
  getCacheDirPath: () => ipcRenderer.invoke('dir:cachedata'),
  getUploadDirPath: () => ipcRenderer.invoke('dir:upload'),
  getTranslateDirPath: () => ipcRenderer.invoke('dir:translate'),
  getLogDirPath: () => ipcRenderer.invoke('dir:log'),
  
  // OCR相关路径
  getUploadOcrImagePath: () => ipcRenderer.invoke('dir:upload_ocr_image'),
  getUploadOcrResultMdPath: () => ipcRenderer.invoke('dir:upload_ocr_result_md'),
  getUploadOcrResultDocxPath: () => ipcRenderer.invoke('dir:upload_ocr_result_docx'),
  
  openExternal: (url: string) => ipcRenderer.invoke('open-external', url),
  // 外部文件路径只经由主进程信任通道获取，renderer 不直接信任 File.path
  getPathForFile: (file: File) => webUtils.getPathForFile(file),
  updateLauchInstaller: () => ipcRenderer.invoke('update:launch-installer'),
  //实现
  // 升级状态相关
 
  getLongTimeNotice: () => ipcRenderer.invoke('upgrade:getLongTimeNotice'),
  getUpgradeStatus: () => ipcRenderer.invoke('upgrade:getStatus'),
  getUpgradeDownPath: () => ipcRenderer.invoke('upgrade:getDownPath'),
  setUpgradeStatus: (status: boolean, filePath: string) => ipcRenderer.invoke('upgrade:setStatus', status, filePath),
  
  // 文档资产（主进程拥有文件生命周期，renderer 不再持有任意删除/读取能力）
  docStage: (payload: { filePath: string; displayName: string; biz: Biz }) =>
    ipcRenderer.invoke('doc:stage', payload),
  docVerify: (payload: { handle: string; displayName: string; biz: Biz }) =>
    ipcRenderer.invoke('doc:verify', payload),
  docPrepare: (payload: { handle: string; assetUid?: string; displayName: string; biz: Biz; snapshot: unknown }) =>
    ipcRenderer.invoke('doc:prepare', payload),
  docRunning: (payload: { taskId: string; backendTaskId: string }) =>
    ipcRenderer.invoke('doc:running', payload),
  docCancelling: (payload: { taskId: string }) => ipcRenderer.invoke('doc:cancelling', payload),
  docCancelled: (payload: { taskId: string }) => ipcRenderer.invoke('doc:cancelled', payload),
  docFailed: (payload: { taskId: string; error: string }) => ipcRenderer.invoke('doc:failed', payload),
  docUnknown: (payload: { taskId: string; error: string }) => ipcRenderer.invoke('doc:unknown', payload),
  docReleaseUnsettled: (payload: { taskId: string; biz: Biz; explicitConfirmed: true }) =>
    ipcRenderer.invoke('doc:release-unsettled', payload),
  docAdoptOutput: (payload: { task_id: string; kind: string; backend_name: string }) =>
    ipcRenderer.invoke('doc:adopt-output', payload),
  docCommitPdf: (payload: { taskId: string; history: Record<string, unknown> }) =>
    ipcRenderer.invoke('doc:commit-pdf', payload),
  docCommitOcr: (payload: { taskId: string; history: Record<string, unknown> }) =>
    ipcRenderer.invoke('doc:commit-ocr', payload),
  docDuplicateWarnings: (payload: { assetUid?: string; md5?: string; biz: Biz }) =>
    ipcRenderer.invoke('doc:duplicate-warnings', payload),
  docRelatedHistories: (payload: { historyId: number }) =>
    ipcRenderer.invoke('doc:related-histories', payload),
  docHistoryKind: (payload: { historyId: number }) => ipcRenderer.invoke('doc:history-kind', payload),
  docReadRecord: (payload: { historyId: number; kind: string }) =>
    ipcRenderer.invoke('doc:read-record', payload),
  docReadText: (payload: { historyId: number; kind: 'md' | 'docx' | 'pdf' }) =>
    ipcRenderer.invoke('doc:read-text', payload),
  docReadOutput: (payload: { taskId: string; kind: string }) =>
    ipcRenderer.invoke('doc:read-output', payload),
  docDeleteHistory: (payload: { historyId: number; removeSource: boolean }) =>
    ipcRenderer.invoke('doc:delete-history', payload),
  docDeleteLegacyHistory: (payload: { historyId: number; removeSource: boolean }) =>
    ipcRenderer.invoke('doc:delete-legacy-history', payload),
  docRetryPendingDeletion: (payload: { historyId: number }) =>
    ipcRenderer.invoke('doc:retry-pending-deletion', payload),
  docOpenRecord: (payload: { historyId: number; kind: 'docx' }) =>
    ipcRenderer.invoke('doc:open-record', payload),
  docDiscardStaging: (payload: { handle: string }) =>
    ipcRenderer.invoke('doc:discard-staging', payload),
  docRestoreCandidate: (payload: { handle: string; biz: Biz }) =>
    ipcRenderer.invoke('doc:restore-candidate', payload),
  docRestoreOriginal: (payload: { handle: string; assetUid: string; biz?: Biz }) =>
    ipcRenderer.invoke('doc:restore-original', payload),
  docOriginalInfo: (payload: { assetUid: string }) => ipcRenderer.invoke('doc:original-info', payload),
  docTaskExists: (payload: { taskId: string }) => ipcRenderer.invoke('doc:task-exists', payload),
  docCleanupFinished: (payload: { taskId: string }) => ipcRenderer.invoke('doc:cleanup-finished', payload),
  docUnsettledBizTasks: (payload: { biz: Biz }) =>
    ipcRenderer.invoke('doc:unsettled-biz-tasks', payload),
  // 论文精读（read biz）：解析编排与底稿读取全部经主进程受控通道
  docReadParse: (payload: { taskId: string }) => ipcRenderer.invoke('doc:read-parse', payload),
  docListReadHistories: (payload: { page?: number; pageSize?: number }) =>
    ipcRenderer.invoke('doc:list-read-histories', payload),
  docListReadParseTasks: (payload: { limit?: number }) => ipcRenderer.invoke('doc:list-read-parse-tasks', payload),
  docReadContent: (payload: { historyId: number }) => ipcRenderer.invoke('doc:read-content', payload),
  docGetReadProgress: (payload: { historyId: number }) => ipcRenderer.invoke('doc:read-get-progress', payload),
  docUpdateReadProgress: (payload: { historyId: number; patch: { goal?: string; progressStep?: number; progressDetail?: unknown; readingCard?: unknown } }) =>
    ipcRenderer.invoke('doc:read-update-progress', payload),
  docExportReadCard: (payload: { historyId: number }) => ipcRenderer.invoke('doc:read-export-card', payload),
  onDocReadProgress: (callback: (payload: { taskId: string; progress: number; message: string }) => void) => {
    const listener = (_event: Electron.IpcRendererEvent, payload: { taskId: string; progress: number; message: string }) => callback(payload)
    ipcRenderer.on('doc:read-progress', listener)
    return () => { ipcRenderer.removeListener('doc:read-progress', listener) }
  },
  onDocReadCompleted: (callback: (payload: { taskId: string; ok: boolean; historyId?: number; cancelled?: boolean; error?: string }) => void) => {
    const listener = (_event: Electron.IpcRendererEvent, payload: { taskId: string; ok: boolean; historyId?: number; cancelled?: boolean; error?: string }) => callback(payload)
    ipcRenderer.on('doc:read-completed', listener)
    return () => { ipcRenderer.removeListener('doc:read-completed', listener) }
  },
  onDocCommitted: (callback: (payload: { business: string; historyId: number }) => void) => {
    const listener = (_event: Electron.IpcRendererEvent, payload: { business: string; historyId: number }) => callback(payload)
    ipcRenderer.on('doc:committed', listener)
    return () => { ipcRenderer.removeListener('doc:committed', listener) }
  },
  onDocDeleted: (callback: (payload: { historyId: number }) => void) => {
    const listener = (_event: Electron.IpcRendererEvent, payload: { historyId: number }) => callback(payload)
    ipcRenderer.on('doc:deleted', listener)
    return () => { ipcRenderer.removeListener('doc:deleted', listener) }
  },
  onDocTaskReleased: (callback: (payload: { taskId: string; biz: Biz }) => void) => {
    const listener = (_event: Electron.IpcRendererEvent, payload: { taskId: string; biz: Biz }) => callback(payload)
    ipcRenderer.on('doc:task-released', listener)
    return () => { ipcRenderer.removeListener('doc:task-released', listener) }
  },
  //重启应用
  restartApp: () => ipcRenderer.invoke('app:restart'),
  // 系统信息
  platform: process.platform,

  log: (level: LogLevel, ...args: any[]) => {
    ipcRenderer.send('log-message', { level, args })
  },

  //获取bytecubplugin执行日志
  getPluginLogs: () => ipcRenderer.invoke('plugin:log'),
  // 事件监听
  on: (channel: string, callback: Function) => {
    ipcRenderer.on(channel, (event, ...args) => callback(...args))
  },
  send: (channel: string, ...args: any[]) => {
    ipcRenderer.send(channel, ...args)
  }


})
