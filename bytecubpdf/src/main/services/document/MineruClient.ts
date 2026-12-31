/**
 * MinerU cloud (v4) parse client. Runs ONLY in the main process: the API
 * token stays in the main-process config and never reaches the renderer
 * (see shared/documentServices.ts snapshot contract).
 *
 * Flow per MinerU v4 cloud docs (SSR 全文核对 2026-12-30):
 *   1. POST {base}/file-urls/batch      → batch_id + pre-signed upload URLs
 *   2. PUT  file bytes to the URL       → no Content-Type header (else 403)
 *      上传后系统自动提交解析，无须调用提交接口
 *   3. GET  {base}/extract-results/batch/{batch_id} → poll until full_zip_url
 *   4. Download full_zip_url            → result zip into the read landing dir
 *
 * The exact wire contract is pinned at the top so a mismatch is one obvious
 * place to fix. Request-body contract live-verified against the official API
 * with a real token on 2026-12-30 (see PARSE_VERSION note below); the parse
 * end-to-end result handling is still pending a full walkthrough.
 */
import axios from 'axios'
import crypto from 'crypto'
import fs from 'fs/promises'
import path from 'path'
import ConfigService from '@/main/services/ConfigService'
import { isOfficialMineruBaseUrl } from '@/shared/documentServices'

const CONTROL_TIMEOUT_MS = 60 * 1000
const UPLOAD_TIMEOUT_MS = 10 * 60 * 1000
const DOWNLOAD_TIMEOUT_MS = 10 * 60 * 1000
const POLL_INTERVAL_MS = 3 * 1000
const POLL_MAX_MS = 30 * 60 * 1000
// 官方文档字段为 model_version，取值 'vlm'（MinerU2.5，质量最高档）/'v1.5'。
// 2026-12-30 实测：'v2' 不在支持列表（报 field "version" is invalid）；
// 'vlm' 经真实 Token 探测与文档双重确认。
const PARSE_VERSION = 'vlm'

export interface MineruProgress {
  phase: 'upload' | 'queued' | 'parsing' | 'downloading'
  /** 0-100 coarse progress for the whole parse. */
  progress: number
  message: string
}

export interface MineruParseHooks {
  onProgress?: (progress: MineruProgress) => void | Promise<void>
  /** batch 创建成功后回调一次（用于主流程 markRunning 上报后端任务标识）。 */
  onBatch?: (batchId: string) => void
  /** Polled between every await point; true aborts with a cancelled error. */
  shouldCancel?: () => Promise<boolean> | boolean
}

export interface MineruParseResult {
  /** Absolute path of the downloaded zip inside the caller-provided landing dir. */
  zipAbsolutePath: string
  backendName: string
}

export class MineruParseCancelledError extends Error {
  constructor() {
    super('解析已取消')
    this.name = 'MineruParseCancelled'
  }
}

interface MineruEnvelope<T> {
  code: number
  data: T
  msg?: string
}

export class MineruClient {
  private constructor(
    private readonly baseUrl: string,
    private readonly token: string,
  ) {}

  /** Build from the main-process config; refuses non-official hosts for P0. */
  static async fromEnvironment(): Promise<MineruClient> {
    const config = new ConfigService().getMineruRuntimeConfig()
    if (!config.enabled) throw new Error('文档服务中 MinerU 未启用，请先在设置中启用')
    if (!config.apiKey) throw new Error('MinerU API Token 未配置，请到设置 → 文档服务填写')
    if (!isOfficialMineruBaseUrl(config.baseUrl)) {
      throw new Error('当前版本仅支持官方 MinerU 在线服务（mineru.net），自建服务暂未接入')
    }
    return new MineruClient(config.baseUrl.replace(/\/+$/, ''), config.apiKey)
  }

  private async guardCancel(hooks: MineruParseHooks): Promise<void> {
    if (hooks.shouldCancel && (await hooks.shouldCancel())) throw new MineruParseCancelledError()
  }

  private async post<T>(path: string, body: unknown): Promise<T> {
    try {
      const response = await axios.post<MineruEnvelope<T>>(`${this.baseUrl}${path}`, body, {
        timeout: CONTROL_TIMEOUT_MS,
        headers: { Authorization: `Bearer ${this.token}`, 'Content-Type': 'application/json' },
      })
      if (!response.data || response.data.code !== 0) {
        throw new Error(response.data?.msg || `MinerU 接口返回异常（code=${response.data?.code}）`)
      }
      return response.data.data
    } catch (error) {
      throw MineruClient.mapHttpError(error)
    }
  }

  private static mapHttpError(error: unknown): Error {
    if (axios.isAxiosError(error)) {
      const status = error.response?.status
      if (status === 401 || status === 403) return new Error('MinerU 鉴权失败，请检查设置中的 API Token')
      if (status === 429) return new Error('MinerU 请求过于频繁或当日额度已用尽，请稍后重试')
      if (status && status >= 500) return new Error('MinerU 服务暂时不可用，请稍后重试')
      if (error.code === 'ECONNABORTED') return new Error('MinerU 请求超时，请检查网络后重试')
      return new Error(`无法连接 MinerU 服务：${error.message}`)
    }
    return error instanceof Error ? error : new Error(String(error))
  }

  private async get<T>(path: string): Promise<T> {
    try {
      const response = await axios.get<MineruEnvelope<T>>(`${this.baseUrl}${path}`, {
        timeout: CONTROL_TIMEOUT_MS,
        headers: { Authorization: `Bearer ${this.token}` },
      })
      if (!response.data || response.data.code !== 0) {
        throw new Error(response.data?.msg || `MinerU 接口返回异常（code=${response.data?.code}）`)
      }
      return response.data.data
    } catch (error) {
      if (axios.isAxiosError(error)) throw MineruClient.mapHttpError(error)
      throw error instanceof Error ? error : new Error(String(error))
    }
  }

  async parsePdf(
    inputAbsolutePath: string,
    landingDir: string,
    hooks: MineruParseHooks = {},
  ): Promise<MineruParseResult> {
    await this.guardCancel(hooks)
    const stats = await fs.stat(inputAbsolutePath).catch(() => null)
    if (!stats || !stats.isFile()) throw new Error('待解析的 PDF 副本缺失，请重新发起解析')
    const rawName = path.basename(inputAbsolutePath)
    const fileName = rawName.toLowerCase().endsWith('.pdf') ? rawName : `${rawName}.pdf`

    hooks.onProgress?.({ phase: 'upload', progress: 5, message: '正在申请 MinerU 上传通道…' })
    // 官方契约（2026-12-30 SSR 文档核对）：本地文件流程为 申请上传链接 → PUT（不得带
    // Content-Type）→ 系统自动提交解析（无须调用 extract/task/batch）→ GET
    // /extract-results/batch/{batch_id} 查询。上传后多调提交接口属协议外行为。
    const applied = await this.post<{ batch_id: string; file_urls: string[] }>('/file-urls/batch', {
      model_version: PARSE_VERSION,
      enable_formula: true,
      files: [{ name: fileName }],
    })
    const uploadUrl = applied.file_urls?.[0]
    const batchId = String(applied.batch_id ?? '')
    if (!uploadUrl || !batchId) throw new Error('MinerU 上传通道返回异常，请稍后重试')
    hooks.onBatch?.(batchId)

    await this.guardCancel(hooks)
    hooks.onProgress?.({ phase: 'upload', progress: 15, message: '正在上传 PDF…' })
    try {
      await axios.put(uploadUrl, await fs.readFile(inputAbsolutePath), {
        timeout: UPLOAD_TIMEOUT_MS,
        maxBodyLength: Infinity,
        maxContentLength: Infinity,
        // 关键：axios 默认会把创建批次的 Authorization/Content-Type 头合并进
        // 本次 PUT（默认头继承），而预签名 URL 的签名校验不容这些附加头，
        // 一律 403（实测，官方文档注明"无须设置 Content-Type"）。这里显式
        // 清空全部默认头，只发请求体本身。
        headers: { Authorization: null, 'Content-Type': null, Accept: null },
      })
    } catch (error) {
      if (axios.isAxiosError(error) && error.response) {
        throw new Error(`MinerU 文件上传失败（HTTP ${error.response.status}），请检查网络后重试`)
      }
      throw MineruClient.mapHttpError(error)
    }

    await this.guardCancel(hooks)
    hooks.onProgress?.({ phase: 'queued', progress: 35, message: '上传完成，MinerU 自动提交解析中…' })
    const zipUrl = await this.pollBatchResult(batchId, fileName, hooks)

    await this.guardCancel(hooks)
    hooks.onProgress?.({ phase: 'downloading', progress: 85, message: '解析完成，正在下载结果包…' })
    const backendName = `parse-${crypto.randomUUID()}.zip`
    const zipPath = path.join(landingDir, backendName)
    if (!resolveWithinLanding(zipPath, landingDir)) throw new Error('结果包落盘路径无效')
    await fs.mkdir(landingDir, { recursive: true })
    const zipBytes = await this.download(zipUrl)
    await fs.writeFile(zipPath, zipBytes)
    hooks.onProgress?.({ phase: 'downloading', progress: 95, message: '结果包已就绪' })
    return { zipAbsolutePath: zipPath, backendName }
  }

  private async download(url: string): Promise<Buffer> {
    try {
      const response = await axios.get<ArrayBuffer>(url, {
        timeout: DOWNLOAD_TIMEOUT_MS,
        responseType: 'arraybuffer',
        maxContentLength: Infinity,
      })
      return Buffer.from(response.data)
    } catch (error) {
      throw MineruClient.mapHttpError(error)
    }
  }

  private async pollBatchResult(batchId: string, fileName: string, hooks: MineruParseHooks): Promise<string> {
    const started = Date.now()
    for (;;) {
      await this.guardCancel(hooks)
      if (Date.now() - started > POLL_MAX_MS) throw new Error('MinerU 解析超时，请稍后在精读历史中重试')
      await new Promise(resolve => setTimeout(resolve, POLL_INTERVAL_MS))
      await this.guardCancel(hooks)
      interface BatchResultItem {
        file_name?: string
        state?: string
        full_zip_url?: string
        err_msg?: string
        extract_progress?: { extracted_pages?: number; total_pages?: number }
      }
      let data: { extract_result?: BatchResultItem[] }
      try {
        data = await this.get<{ extract_result: BatchResultItem[] }>(
          `/extract-results/batch/${encodeURIComponent(batchId)}`,
        )
      } catch (error) {
        // 单次轮询失败不整体失败：网络抖动/结果未就绪按继续等待处理，超过总时长才放弃
        if (error instanceof MineruParseCancelledError) throw error
        continue
      }
      const items = data.extract_result ?? []
      const item = items.find(entry => entry.file_name === fileName) ?? items[0]
      if (!item) continue
      const state = String(item.state ?? '')
      if (state === 'done' && item.full_zip_url) return item.full_zip_url
      if (state === 'failed') {
        throw new Error(`MinerU 解析失败：${item.err_msg || state}`)
      }
      if (state === 'running' && item.extract_progress?.total_pages) {
        const extracted = Number(item.extract_progress.extracted_pages ?? 0)
        const total = Number(item.extract_progress.total_pages)
        const ratio = total > 0 ? extracted / total : 0
        void hooks.onProgress?.({
          phase: 'parsing',
          progress: 40 + Math.round(ratio * 40),
          message: `MinerU 解析中 ${extracted}/${total} 页`,
        })
      }
      // waiting-file / pending / converting / running → 继续轮询
    }
  }
}

function resolveWithinLanding(target: string, landing: string): boolean {
  const resolved = path.resolve(target)
  const root = path.resolve(landing)
  return resolved === root || resolved.startsWith(root + path.sep)
}
