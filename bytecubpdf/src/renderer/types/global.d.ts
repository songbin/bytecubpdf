/// <reference types="vite/client" />

import { get } from "http";
import {LogLevel,FileDownloadItem,DownloadProgress} from '@/shared/constants/dfconstants'
import type { DocumentServiceId, DocumentServicesSettings, SaveDocumentServiceInput } from '@/shared/documentServices'
import type { Biz } from '@/shared/bizTypes'
declare global {
  interface Window {
    electronAPI: {
      platform: NodeJS.Platform;
      minimizeWindow: () => Promise<void>;
      maximizeWindow: () => Promise<boolean>;
      isWindowMaximized: () => Promise<boolean>;
      closeWindow: () => Promise<void>;
      openDirectory: () => Promise<string | null>;
      openPath: (path: string) => Promise<boolean>;
      on: (channel: string, callback: Function) => void;
      pathJoin: (...paths: string[]) => Promise<string>;
      // 数据库接口
      DbInit: () => Promise<boolean>;
      DbClose: () => Promise<void>;
      DbQuery: (sql: string, params?: any[]) => Promise<any[]>;
      DbExecute: (sql: string, params?: any[]) => Promise<{ lastID?: number; changes?: number } | void>;
      DbBeginTransaction: () => Promise<void>;
      DbCommit: () => Promise<void>;
      DbRollback: () => Promise<void>;
      DbGetInstance: () => Promise<any>; // 新增获取数据库实例方法

      // 配置接口
      getFileStoragePath: () => Promise<string | undefined>;
      getLastFileStoragePath: () => Promise<string | undefined>;
      saveFileStoragePath: (path: string) => Promise<void>;
      getInitPath: () => Promise<string>;
      getDocumentServices: () => Promise<DocumentServicesSettings>;
      saveDocumentService: (serviceId: DocumentServiceId, input: SaveDocumentServiceInput) => Promise<DocumentServicesSettings>;
      DbInitTables: () => Promise<void>; // 新增初始化数据库表方法

      //系统路径
      getRootPath: () => Promise<string>; // 获取根目录路径方法
      getCacheDirPath: () => Promise<string>; // 获取缓存目录路径方法
      getUploadDirPath: () => Promise<string>; // 获取上传目录路径方法
      getTranslateDirPath: () => Promise<string>; // 获取翻译目录路径方法

      
      getLogDirPath: () => Promise<string>;// 获取日志目录路径方法
      
      // OCR相关路径接口
      getUploadOcrImagePath: () => Promise<string>; // 获取OCR上传图片路径
      getUploadOcrResultMdPath: () => Promise<string>; // 获取OCR结果markdown路径
      getUploadOcrResultDocxPath: () => Promise<string>; // 获取OCR结果docx路径
      
      openExternal: (url: string) => Promise<boolean>;
      getPathForFile: (file: File) => string;

       // 插件日志接口
       getPluginLogs: () => Promise<string[]>; // 新增获取插件日志方法

       log: (level: LogLevel, ...args: any[]) => void; // 新增日志方法
      //升级
      updateLauchInstaller: () => Promise<boolean>; // 新增更新方法
      // 升级状态相关
      getUpgradeStatus: () => Promise<boolean>; // 获取升级状态方法
      setUpgradeStatus: (status: boolean, filePath: string) => Promise<void>; // 设置升级状态方法
      getUpgradeDownPath: () => Promise<string>; // 获取下载路径方法
      getLongTimeNotice: () => Promise<boolean>; // 获取是否太久没升级了
      //重启应用
      restartApp: () => Promise<void>; // 新增重启应用方法
      listenDownloadProgress: (callback: (progress: DownloadProgress) => void) => void; // 新增监听下载进度方法
      removeDownloadProgressListener: () => void; // 新增移除下载进度监听器方法
      downloadResourceFile: (target: FileDownloadItem) => Promise<boolean>;
      
      verifyFileDownloads: () => Promise<FileDownloadItem[]>; // 新增验证文件下载方法
      verifyFilePathDownloads: () => Promise<FileDownloadItem[]>; // 新增验证文件下载方法 
      // 文档资产接口（主进程拥有文件生命周期）
      docStage: (payload: { filePath: string; displayName: string; biz: Biz }) => Promise<{ ok: boolean; data?: { handle: string; md5: string; size: number }; error?: string }>;
      docVerify: (payload: { handle: string; displayName: string; biz: Biz }) => Promise<{ ok: boolean; data?: { asset_uid: string; md5: string; byteSize: number }; error?: string }>;
      docPrepare: (payload: { handle: string; assetUid?: string; displayName: string; biz: Biz; snapshot: unknown }) => Promise<{ ok: boolean; data?: { task_id: string; biz: Biz; asset_uid: string; backend_path: string; display_name: string }; error?: string }>;
      docRunning: (payload: { taskId: string; backendTaskId: string }) => Promise<{ ok: boolean; error?: string }>;
      docCancelling: (payload: { taskId: string }) => Promise<{ ok: boolean; error?: string }>;
      docCancelled: (payload: { taskId: string }) => Promise<{ ok: boolean; error?: string }>;
      docFailed: (payload: { taskId: string; error: string }) => Promise<{ ok: boolean; error?: string }>;
      docUnknown: (payload: { taskId: string; error: string }) => Promise<{ ok: boolean; error?: string }>;
      docReleaseUnsettled: (payload: { taskId: string; biz: Biz; explicitConfirmed: true }) => Promise<{ ok: boolean; data?: { released: boolean; previousState?: string }; error?: string }>;
      docAdoptOutput: (payload: { task_id: string; kind: string; backend_name: string }) => Promise<{ ok: boolean; error?: string }>;
      docCommitPdf: (payload: { taskId: string; history: Record<string, unknown> }) => Promise<{ ok: boolean; data?: { historyId: number; business: string; outputPaths: Array<{ kind: string; relative_path: string }> }; error?: string }>;
      docCommitOcr: (payload: { taskId: string; history: Record<string, unknown> }) => Promise<{ ok: boolean; data?: { historyId: number; business: string; outputPaths: Array<{ kind: string; relative_path: string }> }; error?: string }>;
      docDuplicateWarnings: (payload: { assetUid?: string; md5?: string; biz: Biz }) => Promise<{ ok: boolean; data?: { asset_uid: string; histories: Array<{ id: number; biz: string; platformName: string; modelName: string; sourceLanguage: string; targetLanguage: string; translationEngine: string; totalPages: number; createdAt: string; snapshot_json: string; preview_kinds?: Array<'mono' | 'dual'> }> }; error?: string }>;
      docRelatedHistories: (payload: { historyId: number }) => Promise<{ ok: boolean; data?: { historyId: number; biz: Biz; resolved: boolean; histories: Array<{ id: number; biz: string; platformName: string; modelName: string; sourceLanguage: string; targetLanguage: string; translationEngine: string; totalPages: number; createdAt: string; snapshot_json: string; preview_kinds?: Array<'mono' | 'dual'> }> }; error?: string }>;
      docHistoryKind: (payload: { historyId: number }) => Promise<'new' | 'legacy' | 'retry-original' | 'missing'>;
      docRetryPendingDeletion: (payload: { historyId: number }) => Promise<{ ok: boolean; done: boolean; error?: string }>;
      docOpenRecord: (payload: { historyId: number; kind: 'docx' }) => Promise<{ ok: boolean; error?: string }>;
      docDiscardStaging: (payload: { handle: string }) => Promise<{ ok: boolean; removed: boolean; error?: string }>;
      docReadRecord: (payload: { historyId: number; kind: string }) => Promise<{ path: string | null; displayName: string; missing: boolean }>;
      docReadText: (payload: { historyId: number; kind: 'md' | 'docx' | 'pdf' }) => Promise<{ ok: boolean; text?: string; error?: string }>;
      docReadOutput: (payload: { taskId: string; kind: string }) => Promise<{ path: string | null; displayName: string; missing: boolean }>;
      docDeleteHistory: (payload: { historyId: number; removeSource: boolean }) => Promise<{ rowRemoved: boolean; outputsRemoved: number; outputsFailed: number; sourceRemoved: boolean; sourceKeepReason: string; retryable: boolean; warnings: string[] }>;
      docDeleteLegacyHistory: (payload: { historyId: number; removeSource: boolean }) => Promise<{ rowRemoved: boolean; outputsRemoved: number; outputsFailed: number; sourceRemoved: boolean; sourceKeepReason: string; retryable: boolean; warnings: string[] }>;
      docRestoreCandidate: (payload: { handle: string; biz: Biz }) => Promise<{ ok: boolean; data?: { restoreRequired: boolean; asset_uid?: string; display_name?: string; reason?: string }; error?: string }>;
      docRestoreOriginal: (payload: { handle: string; assetUid: string; biz?: Biz }) => Promise<{ ok: boolean; data?: { asset_uid: string; relative_path: string; state: string }; error?: string }>;
      docOriginalInfo: (payload: { assetUid: string }) => Promise<{ ok: boolean; data?: { missing: boolean; absolutePath: string; displayName: string }; error?: string }>;
      docTaskExists: (payload: { taskId: string }) => Promise<boolean>;
      docCleanupFinished: (payload: { taskId: string }) => Promise<{ ok: boolean; error?: string }>;
      docUnsettledBizTasks: (payload: { biz: Biz }) => Promise<{ ok: boolean; data?: Array<{ task_id: string; state: string }>; error?: string }>;
      onDocTaskReleased: (callback: (payload: { taskId: string; biz: Biz }) => void) => () => void;
      onDocCommitted: (callback: (payload: { business: string; historyId: number }) => void) => () => void;
      onDocDeleted: (callback: (payload: { historyId: number }) => void) => () => void;
      // 论文精读（read biz）
      docReadParse: (payload: { taskId: string }) => Promise<{ ok: boolean; error?: string }>;
      docListReadHistories: (payload: { page?: number; pageSize?: number }) => Promise<{ ok: boolean; data?: { rows: Array<{ id: number; sourceFile: string; totalPages: number; timeConsumed: number; createdAt: string; platformName: string; modelName: string; targetFile: string; goal: string; progress_step: number; readUpdatedAt: string }>; total: number }; error?: string }>;
      docListReadParseTasks: (payload: { limit?: number }) => Promise<{ ok: boolean; data?: Array<{ taskId: string; displayName: string; state: string; historyId: number; updatedAt: string; lastError: string }>; error?: string }>;
      docReadContent: (payload: { historyId: number }) => Promise<{ ok: boolean; data?: { md: string; blocks: unknown[]; assetBase: string; displayName: string }; error?: string }>;
      docGetReadProgress: (payload: { historyId: number }) => Promise<{ ok: boolean; data?: { history_id: number; goal: string; progress_step: number; progress_detail: string; reading_card: string; updated_at: string } | null; error?: string }>;
      docUpdateReadProgress: (payload: { historyId: number; patch: { goal?: string; progressStep?: number; progressDetail?: unknown; readingCard?: unknown } }) => Promise<{ ok: boolean; data?: { history_id: number; goal: string; progress_step: number; progress_detail: string; reading_card: string; updated_at: string }; error?: string }>;
      docExportReadCard: (payload: { historyId: number }) => Promise<{ ok: boolean; canceled?: boolean; filePath?: string; error?: string }>;
      onDocReadProgress: (callback: (payload: { taskId: string; progress: number; message: string }) => void) => () => void;
      onDocReadCompleted: (callback: (payload: { taskId: string; ok: boolean; historyId?: number; cancelled?: boolean; error?: string }) => void) => () => void;
    };
}
}
