#!/usr/bin/env node
// 小书芽 Windows 桌面开发启动器。只新增编排：不改动、重编译或安装后端。
import { spawn, spawnSync } from 'node:child_process'
import { EventEmitter } from 'node:events'
import { accessSync, constants, existsSync, mkdirSync, readFileSync } from 'node:fs'
import http from 'node:http'
import { createServer } from 'node:net'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const HERE = path.dirname(fileURLToPath(import.meta.url))
const DEFAULT_ROOT = path.resolve(HERE, '..')
const WINDOWS = process.platform === 'win32'
const PORT = 5173
const BACKEND_URL = 'http://localhost:8089'
const STARTUP_TIMEOUT_MS = 240000
const RUNNER = path.join(HERE, 'vite-dev-runner.mjs')
const say = (message) => console.log(`[dev] ${message}`)
const warn = (message) => console.error(`[dev] ${message}`)

export function probeBackend(url, timeoutMs = 2000) {
  return new Promise((resolve) => {
    let settled = false
    let request
    const finish = (value) => {
      if (settled) return
      settled = true
      clearTimeout(timer)
      resolve(value)
    }
    // 返回 HTTP 200 作为就绪判据；初始化期间连接拒绝或超时都只是“尚未就绪”。
    const timer = setTimeout(() => { request?.destroy(); finish(false) }, timeoutMs)
    try {
      request = http.get(url, { agent: false, timeout: timeoutMs }, (response) => {
        response.resume()
        response.once('error', () => finish(false))
        response.once('end', () => finish(response.statusCode === 200))
      })
      request.once('timeout', () => { request.destroy(); finish(false) })
      request.once('error', () => finish(false))
    } catch { finish(false) }
  })
}

export async function terminateProcessTree(pid) {
  if (!WINDOWS || !Number.isInteger(pid) || pid <= 0) return false
  // 只结束指定 pid 的子树，不按 bytecubplugin.exe 等映像名群杀。
  return await new Promise((resolve) => {
    try {
      const killer = spawn('taskkill.exe', ['/PID', String(pid), '/T', '/F'], {
        stdio: 'ignore', windowsHide: true,
      })
      killer.once('error', () => resolve(false))
      killer.once('exit', (code) => resolve(code === 0))
    } catch { resolve(false) }
  })
}

function readable(file) {
  try { accessSync(file, constants.R_OK); return true } catch { return false }
}

function usable(file) {
  try { accessSync(file, WINDOWS ? constants.R_OK : constants.R_OK | constants.X_OK); return true } catch { return false }
}

function backendPids() {
  if (!WINDOWS) return []
  const result = spawnSync('tasklist.exe', ['/FI', 'IMAGENAME eq bytecubplugin.exe', '/FO', 'CSV', '/NH'], {
    encoding: 'utf8', windowsHide: true, timeout: 8000,
  })
  if (result.error || result.status !== 0) return null
  return [...result.stdout.matchAll(/"bytecubplugin\.exe","(\d+)"/gi)].map((match) => Number(match[1]))
}

function portFree(port) {
  return new Promise((resolve, reject) => {
    const probe = createServer()
    probe.unref()
    probe.once('error', reject)
    probe.listen({ port, host: '127.0.0.1', exclusive: true }, () => probe.close(() => resolve(true)))
  })
}

export async function runDev(options = {}) {
  const {
    rootDir = DEFAULT_ROOT,
    port = PORT,
    backendUrl = BACKEND_URL,
    timeoutMs = STARTUP_TIMEOUT_MS,
    pollMs = 500,
    env: baseEnv = process.env,
    log = say,
    errors = warn,
    copyPlugin = () => spawnSync(process.execPath, [copyScript], { cwd: frontend, stdio: 'inherit', windowsHide: true, env: baseEnv }),
    getBackendPids = backendPids,
    isPortFree = portFree,
    probe = probeBackend,
    terminatePid = terminateProcessTree,
    spawnChild = spawn,
    runtimeDir = path.join(rootDir, '.dev-runtime'),
    signal = undefined,
  } = options

  const frontend = path.join(rootDir, 'bytecubpdf')
  const viteBin = path.join(frontend, 'node_modules', 'vite', 'bin', 'vite.js')
  const copyScript = path.join(frontend, 'scripts', 'copy-plugin.js')
  const backendSource = path.join(rootDir, 'bytecub-plugin', 'dist', 'bytecubplugin.exe')
  const backendEntry = path.join(frontend, 'execute', 'bytecubplugin.exe')
  const electronExe = path.join(frontend, 'node_modules', 'electron', 'dist', 'electron.exe')
  const failed = (message) => { errors(message); return { exitCode: 1, ready: false } }
  const aborted = () => signal?.aborted === true

  if (aborted()) return { exitCode: 0, ready: false }
  if (!WINDOWS) return failed('此开发启动入口目前只支持 Windows。')
  if (!readable(path.join(frontend, 'package.json')) || !readable(path.join(rootDir, 'bytecub-plugin', 'pyproject.toml'))) {
    return failed(`请把脚本放在完整仓库中（未找到前端或 bytecub-plugin 目录）：${rootDir}`)
  }
  if (!readable(viteBin) || !readable(copyScript)) {
    return failed(`前端工具未就绪。请先在 ${frontend} 运行 npm ci（安装依赖），再重试。`)
  }
  if (!usable(electronExe)) return failed(`Electron 可执行文件未就绪：${electronExe}。请先在前端目录运行 npm ci 安装依赖。`)
  if (!/^electron(?:\.exe)?$/i.test(path.basename(electronExe))) return failed('Electron 路径异常。')

  const pids = getBackendPids()
  if (pids === null) return failed('无法读取现有进程列表；未启动任何服务。请先确认 tasklist.exe 可用。')
  if (pids.length) return failed(`检测到 bytecubplugin.exe 已在运行（PID ${[...new Set(pids)].join(', ')}）。请先正常退出已有实例；启动器不会关闭已有进程。`)
  for (const candidate of [port, 8089]) {
    try {
      if (!(await isPortFree(candidate))) return failed(`本地端口 ${candidate} 已被占用；请释放该端口后重试。本次未启动任何服务。`)
    } catch { return failed(`无法确认本地端口 ${candidate} 是否空闲；本次未启动任何服务。`) }
  }
  if (!readable(backendSource)) {
    return failed(`未找到已打包后端：${backendSource}\n一键启动不会编译或改动 bytecub-plugin/；请确认并取得明确授权后再准备对应可执行文件。`)
  }
  if (!readable(path.join(rootDir, 'AGENTS.md'))) errors('未找到根目录 AGENTS.md；请留意 bytecub-plugin/ 默认只读、禁止修改。')
  if (aborted()) return { exitCode: 0, ready: false }

  const staging = runtimeDir
  const backendLogs = path.join(staging, 'logs', 'backend')
  const electronProfile = path.join(staging, 'data', 'electron')
  try {
    for (const dir of [backendLogs, electronProfile]) mkdirSync(dir, { recursive: true })
  } catch (cause) { return failed(`无法创建开发运行目录 ${staging}：${cause.message}`) }
  if (aborted()) return { exitCode: 0, ready: false }
  // 只由现有脚本读 bytecub-plugin/dist 并写前端 execute；这里不安装依赖或编译后端。
  let copied
  try { copied = copyPlugin() } catch (cause) { return failed(`无法准备工作区已有的后端产物：${cause.message}`) }
  if (copied?.error) return failed(`无法准备工作区已有的后端产物：${copied.error.message}`)
  if (copied?.status !== 0) return failed('准备已有后端产物失败；请检查 bytecubpdf/execute/bytecubplugin.exe 是否被占用或没有写权限。本次未启动前端。')
  if (!usable(backendEntry)) return failed(`未找到已有后端入口：${backendEntry}。本次未启动前端。`)
  if (aborted()) return { exitCode: 0, ready: false }

  // 清掉宿主 IDE 的 Electron-as-Node 标记；Electron 必须作为桌面应用启动。
  const childEnv = { ...baseEnv, NODE_ENV: 'development', LOG_PATH: backendLogs, LOG_PREFIX: 'bytecub' }
  delete childEnv.ELECTRON_RUN_AS_NODE
  delete childEnv.NODE_OPTIONS
  delete childEnv.VITE_DEV_SERVER_URL

  const bus = new EventEmitter()
  let runner, desktop
  let runnerExit = null
  let desktopExit = null
  let serverUrl = null
  let built = false
  let stopping = false
  let ready = false
  let failure = null
  let exitCode = 1
  const changed = () => bus.emit('changed')
  const onAbort = () => { changed() }
  signal?.addEventListener('abort', onAbort, { once: true })

  async function until(predicate, ms) {
    if (predicate() || ms <= 0) return predicate()
    return await new Promise((resolve) => {
      let timer
      const check = () => {
        if (predicate()) finish(true)
      }
      const timerDone = () => finish(predicate())
      const finish = (value) => { clearTimeout(timer); bus.off('changed', check); resolve(value) }
      bus.on('changed', check)
      timer = setTimeout(timerDone, ms)
      check()
    })
  }

  function watch(child, name) {
    child.on('message', (message) => {
      if (name !== 'runner' || !message || typeof message !== 'object') return
      if (message.type === 'built' && message.complete === true) { built = true; changed() }
      if (message.type === 'vite-listening' && typeof message.url === 'string') { serverUrl = message.url; changed() }
      if (message.type === 'vite-failed') { failure = message.message || failure; changed() }
    })
    child.once('error', (error) => {
      if (name === 'runner') { runnerExit = runnerExit ?? { code: 1, error: error.message } }
      else { desktopExit = desktopExit ?? { code: 1, error: error.message } }
      changed()
    })
    child.once('exit', (code, sig) => {
      if (name === 'runner') runnerExit = runnerExit ?? { code, signal: sig }
      else desktopExit = desktopExit ?? { code, signal: sig }
      changed()
    })
  }

  try {
    runner = spawnChild(process.execPath, [RUNNER, frontend, String(port)], {
      cwd: frontend, env: childEnv, stdio: ['ignore', 'inherit', 'inherit', 'ipc'], windowsHide: false,
    })
    watch(runner, 'runner')
  } catch (cause) { return failed(`无法启动前端开发工具：${cause.message}`) }

  const deadline = Date.now() + (Number.isFinite(timeoutMs) && timeoutMs > 0 ? timeoutMs : STARTUP_TIMEOUT_MS)
  // backendUrl is the service's base address; the packaged local backend exposes
  // no "/" health endpoint. /pdf/echo is its existing 200 readiness contract.
  const healthUrl = new URL('/pdf/echo', backendUrl).toString()
  let readyPageUrl = ''
  const stopRequested = () => stopping || aborted() || runnerExit !== null
  log(`正在准备页面热更新与 Electron 主进程/preload（http://localhost:${port}/）…`)
  await until(() => (built && Boolean(serverUrl)) || stopRequested(), deadline - Date.now())

  if (!aborted() && runnerExit === null && built && serverUrl) {
    try {
      desktop = spawnChild(electronExe, [frontend, `--user-data-dir=${electronProfile}`], {
        cwd: frontend, env: { ...childEnv, VITE_DEV_SERVER_URL: serverUrl }, stdio: 'inherit', windowsHide: false,
      })
      watch(desktop, 'desktop')
      log('Electron 桌面端已启动，正在等待主进程拉起本地后端（首次启动可能较慢）…')
      while (!aborted() && runnerExit === null && desktopExit === null && Date.now() < deadline) {
        const answered = await probe(healthUrl).catch(() => false)
        const pageUrl = serverUrl ? new URL('/index.html', serverUrl).toString() : ''
        const pageAnswered = answered && await probe(pageUrl).catch(() => false)
        if (answered && pageAnswered && !aborted() && runnerExit === null && desktopExit === null) { ready = true; readyPageUrl = pageUrl; break }
        await until(() => aborted() || runnerExit !== null || desktopExit !== null, Math.min(pollMs, Math.max(0, deadline - Date.now())))
      }
    } catch (cause) { failure = `无法启动 Electron：${cause.message}` }
  }

  if (ready) {
    log(`Vite 页面入口与后端服务已就绪（${readyPageUrl}；${backendUrl}/pdf/echo），按 Ctrl+C 退出本次启动的 Electron、Vite 和它拉起的后端。`)
    await until(() => aborted() || runnerExit !== null || desktopExit !== null, 2147483647)
  } else if (!aborted()) {
    errors(failure || (runnerExit || desktopExit
      ? 'Electron/Vite 在开发环境就绪前退出，请查看上方输出。'
      : `桌面开发环境未在 ${Math.round((Number.isFinite(timeoutMs) ? timeoutMs : STARTUP_TIMEOUT_MS) / 1000)} 秒内就绪；请查看上方 Vite、Electron 和后端日志。`))
  }

  stopping = true
  // 正常关窗时 Electron 的退出流程负责收尾它自己的后端；超时、Ctrl+C 或其它进程异常时按已知 pid 清理本次进程树。
  const rootOwned = () => runnerExit === null
  const desktopOwned = () => desktop && desktopExit === null
  try {
    if (desktopOwned()) await terminatePid(desktop.pid)
    if (rootOwned()) {
      try { runner.send('shutdown') } catch { /* IPC 已断开时走树终止兜底 */ }
      if (!(await until(() => runnerExit !== null, 800))) await terminatePid(runner.pid)
    }
    if (desktopOwned() && !(await until(() => desktopExit !== null, 1200))) await terminatePid(desktop.pid)
  } catch (cause) { errors(`退出清理遇到问题：${cause.message}`) }

  if (aborted()) exitCode = 0
  else if (failure) exitCode = 1
  else if (desktopExit && typeof desktopExit.code === 'number') exitCode = ready ? desktopExit.code : (desktopExit.code || 1)
  else if (!ready && runnerExit && typeof runnerExit.code === 'number') exitCode = runnerExit.code || 1
  else if (ready && desktopExit && desktopExit.code === 0 && (!runnerExit || runnerExit.code === 0)) exitCode = 0
  else if (ready && runnerExit && runnerExit.code === 0 && !desktopExit) exitCode = 0
  else exitCode = 1
  signal?.removeEventListener('abort', onAbort)
  if (!ready && !aborted()) errors(`未完成启动；开发运行文件保留在 ${staging}（后端日志：${backendLogs}）。`)
  return { exitCode, ready }
}

export function usage() {
  return [
    '小书芽 · 一键开发启动（Windows）',
    '在项目顶层双击 dev.cmd，或在终端执行 .\\dev.cmd',
    '',
    '启动 Vite 热更新 + Electron 桌面端 + 主进程拉起的本地后端。',
    '需要已有前端依赖与已打包的 bytecub-plugin/dist/bytecubplugin.exe。',
    '首次启动可能较慢（最多等待约 4 分钟，包含页面入口与后端就绪检查）；Electron 用户数据与后端运行日志放在 .dev-runtime/。',
    '按 Ctrl+C 退出本次开发进程；正常关闭应用窗口会结束 Electron 并停止本次 Vite。',
    '不会安装依赖、打包后端或修改 bytecub-plugin/。',
  ].join('\n')
}

if (path.resolve(process.argv[1] ?? '') === fileURLToPath(import.meta.url)) {
  if (process.argv.includes('--help') || process.argv.includes('-h')) {
    console.log(usage())
  } else {
    const abort = new AbortController()
    let interrupts = 0
    const interrupt = () => {
      interrupts++
      if (interrupts === 1) { warn('正在退出本次启动的开发进程…'); abort.abort() }
      else { warn('正在等待进程退出；如仍卡住，请关闭本次 dev.cmd 窗口。') }
    }
    for (const name of ['SIGINT', 'SIGTERM', 'SIGBREAK']) process.on(name, interrupt)
    try {
      const result = await runDev({ signal: abort.signal })
      process.exitCode = result.exitCode
    } catch (cause) {
      warn(`启动器意外错误：${cause.stack ?? cause.message}`)
      process.exitCode = 1
    }
  }
}
