import assert from 'node:assert/strict'
import { EventEmitter } from 'node:events'
import { existsSync, mkdtempSync, mkdirSync, rmSync, writeFileSync } from 'node:fs'
import http from 'node:http'
import os from 'node:os'
import path from 'node:path'
import { spawn, spawnSync } from 'node:child_process'
import test from 'node:test'
import { fileURLToPath } from 'node:url'

import { probeBackend, runDev, terminateProcessTree } from '../scripts/dev.mjs'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms))

async function waitUntil(predicate, timeoutMs = 4000) {
  const until = Date.now() + timeoutMs
  while (!predicate()) {
    if (Date.now() > until) throw new Error('Timed out waiting for condition')
    await sleep(5)
  }
}

function scratch(t) {
  const dir = mkdtempSync(path.join(os.tmpdir(), 'dev-launch-test-'))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  const rootDir = path.join(dir, 'project')
  const frontend = path.join(rootDir, 'bytecubpdf')
  const plugin = path.join(rootDir, 'bytecub-plugin')
  const exe = path.join(frontend, 'node_modules', 'electron', 'dist', 'electron.exe')
  const vite = path.join(frontend, 'node_modules', 'vite', 'bin', 'vite.js')
  const copy = path.join(frontend, 'scripts', 'copy-plugin.js')
  const builtMain = path.join(frontend, 'dist-electron', 'main', 'index.js')
  const backend = path.join(plugin, 'dist', 'bytecubplugin.exe')
  const execute = path.join(frontend, 'execute', 'bytecubplugin.exe')
  for (const folder of [frontend, plugin, path.dirname(exe), path.dirname(vite), path.dirname(copy), path.dirname(builtMain), path.dirname(backend), path.dirname(execute)]) {
    mkdirSync(folder, { recursive: true })
  }
  for (const [file, content] of [
    [path.join(rootDir, 'AGENTS.md'), '# fixture rules\n'],
    [path.join(frontend, 'package.json'), '{"name":"fixture"}\n'],
    [path.join(plugin, 'pyproject.toml'), '[project]\nname = "fixture"\n'],
    [vite, '// test fixture only\n'],
    [copy, '// test fixture only\n'],
    [exe, '// test fixture only\n'],
    [builtMain, '// built main fixture\n'],
    [backend, '// packaged backend fixture only\n'],
    [execute, '// existing frontend copy fixture only\n'],
  ]) writeFileSync(file, content)
  return { dir, rootDir, frontend, plugin, exe, vite, copy, builtMain, backend, execute, runtimeDir: path.join(dir, 'runtime') }
}

function setup(t, overrides = {}) {
  const s = scratch(t)
  const { desktopDelay = 0, ...runOverrides } = overrides
  const logs = []
  const spawns = []
  const terminations = []
  const probedUrls = []
  let runner, desktop
  let backendResult = false
  let automatedStartup = true
  const emitRunner = (message) => runner.emit('message', message)
  const options = {
    rootDir: s.rootDir,
    runtimeDir: s.runtimeDir,
    log: (line) => logs.push(String(line)),
    errors: (line) => logs.push(String(line)),
    env: { ELECTRON_RUN_AS_NODE: '1', NODE_ENV: 'production', KEEP_ME: 'yes' },
    timeoutMs: 1000, pollMs: 3,
    getBackendPids: () => [],
    isPortFree: async () => true,
    probe: async (url) => {
      if (!desktop) throw new Error('probe called before desktop startup')
      probedUrls.push(url)
      return backendResult
    },
    copyPlugin: () => ({ status: 0 }),
    terminatePid: async (pid) => {
      terminations.push(pid)
      for (const child of [runner, desktop]) {
        if (child?.pid === pid && child.exitCode === null) {
          child.exitCode = 0
          child.emit('exit', 0, null)
        }
      }
      return true
    },
    spawnChild: (file, args, spawnOptions) => {
      const kind = file === process.execPath ? 'runner' : 'desktop'
      spawns.push({ kind, file, args, options: spawnOptions })
      if (kind === 'runner') {
        runner = fakeChild(4100 + spawns.length)
        if (automatedStartup) setTimeout(() => {
          runner.emit('message', { type: 'vite-listening', url: 'http://localhost:5173/index.html' })
          runner.emit('message', { type: 'built', role: 'main', complete: false })
          runner.emit('message', { type: 'built', role: 'preload', complete: true })
        }, 2)
        return runner
      }
      desktop = fakeChild(4200 + spawns.length)
      if (overrides.superviseRealChildren) {
        // The real Electron app owns a backend child. Only a call rooted at the
        // owned desktop should stop that child and leave an outsider untouched.
        desktop.owned = spawn(process.execPath, ['-e', 'setInterval(()=>{},1000)'], { stdio: 'ignore', windowsHide: true })
        desktop.owned.unref()
        assert.equal(spawnOptions.env.ELECTRON_RUN_AS_NODE, undefined)
      }
      if (desktopDelay !== null) setTimeout(() => { backendResult = true }, desktopDelay)
      return desktop
    },
    ...runOverrides,
  }
  return {
    s, logs, spawns, terminations, probedUrls, options,
    get runner() { return runner }, get desktop() { return desktop },
    set automatedStartup(v) { automatedStartup = v },
    set backendResult(v) { backendResult = v },
    emitRunner,
    async start(signal) {
      try { return await runDev({ ...options, signal }) }
      catch (error) { error.message += `\nlogs: ${logs.join(' | ')}`; throw error }
    },
  }
}

function fakeChild(pid) {
  const child = new EventEmitter()
  child.pid = pid
  child.exitCode = null
  child.signalCode = null
  child.send = () => {}
  return child
}

test('owns one Vite runner and one Electron app, reports readiness, and only exits on abort', async (t) => {
  const h = setup(t)
  const c = new AbortController()
  const pending = h.start(c.signal)
  await waitUntil(() => h.logs.some((line) => line.includes('服务已就绪')) || h.logs.some((line) => line.includes('未完成启动')))
  t.after(() => c.abort())
  if (!h.logs.some((line) => line.includes('服务已就绪'))) return assert.fail(h.logs.join('\n'))
  assert.equal(h.spawns.length, 2)
  const [runner, app] = h.spawns
  assert.equal(runner.kind, 'runner')
  assert.deepEqual(runner.args.slice(1), [h.s.frontend, '5173'])
  assert.equal(runner.options.cwd, h.s.frontend)
  assert.equal(runner.options.stdio[3], 'ipc')
  assert.equal(runner.options.env.NODE_ENV, 'development')
  assert.equal(runner.options.env.ELECTRON_RUN_AS_NODE, undefined)
  assert.equal(runner.options.env.NODE_OPTIONS, undefined)
  assert.equal(runner.options.env.KEEP_ME, 'yes')
  assert.equal(app.kind, 'desktop')
  assert.equal(app.file, h.s.exe)
  assert.equal(app.options.cwd, h.s.frontend)
  assert.equal(app.args[0], h.s.frontend)
  assert.equal(app.args[1], `--user-data-dir=${path.join(h.s.runtimeDir, 'data', 'electron')}`)
  assert.equal(app.options.env.ELECTRON_RUN_AS_NODE, undefined)
  assert.equal(app.options.env.VITE_DEV_SERVER_URL, 'http://localhost:5173/index.html')
  assert.equal(app.options.env.LOG_PATH, path.join(h.s.runtimeDir, 'logs', 'backend'))
  assert.equal(app.options.env.LOG_PREFIX, 'bytecub')
  assert.equal(runner.options.env.VITE_DEV_SERVER_URL, undefined)
  assert.equal(h.options.env.ELECTRON_RUN_AS_NODE, '1', 'must not mutate the parent environment')
  assert.equal(h.options.env.NODE_ENV, 'production')
  assert.equal(h.logs.filter((line) => line.includes('服务已就绪')).length, 1)
  assert.deepEqual([...new Set(h.probedUrls)].sort(), ['http://localhost:8089/pdf/echo', 'http://localhost:5173/index.html'].sort(), 'waits for the backend echo and Vite HTML entry')
  assert.deepEqual(h.options.getBackendPids(), [], 'does not track or stop unrelated backend processes')
  c.abort()
  assert.deepEqual(await pending, { exitCode: 0, ready: true })
  assert.ok(h.probedUrls.includes('http://localhost:5173/index.html'), 'waits for the Vite HTML entry as well as the backend')
  assert.deepEqual(h.terminations, [h.desktop.pid, h.runner.pid])
})

test('refuses an already-running backend without starting or terminating anything', async (t) => {
  const h = setup(t, { getBackendPids: () => [4321, 4321, 9876] })
  const result = await h.start()
  assert.equal(result.exitCode, 1)
  assert.equal(h.spawns.length, 0)
  assert.match(h.logs.join('\n'), /4321, 9876/)
  assert.match(h.logs.join('\n'), /已有|不会关闭/)
})

test('checks both ports before copying or starting frontend', async (t) => {
  for (const port of [5173, 8089]) {
    let copied = false
    const h = setup(t, { isPortFree: async (candidate) => candidate !== port, copyPlugin: () => { copied = true; return { status: 0 } } })
    const result = await h.start()
    assert.equal(result.exitCode, 1)
    assert.match(h.logs.join('\n'), new RegExp(String(port)))
    assert.equal(h.spawns.length, 0)
    assert.equal(copied, false)
  }
})

test('gives tool recovery steps when Vite or Electron dependencies are absent', async (t) => {
  for (const [file, expected] of [['vite', /npm ci/], ['exe', /Electron.*未就绪/]]) {
    const h = setup(t)
    rmSync(h.s[file], { force: true })
    const result = await h.start()
    assert.equal(result.exitCode, 1)
    assert.equal(h.spawns.length, 0)
    assert.match(h.logs.join('\n'), expected)
  }
})

test('refuses malformed process-list response and unavailable ports', async (t) => {
  const noList = setup(t, { getBackendPids: () => null })
  assert.equal((await noList.start()).exitCode, 1)
  assert.equal(noList.spawns.length, 0)
  const unreadable = setup(t, { isPortFree: async () => { throw new Error('permission') } })
  assert.equal((await unreadable.start()).exitCode, 1)
  assert.equal(unreadable.spawns.length, 0)
  assert.match(unreadable.logs.join('\n'), /无法确认/)
})

test('existing copy failure stops before spawning either service', async (t) => {
  const h = setup(t, { copyPlugin: () => ({ status: 7 }) })
  assert.equal((await h.start()).exitCode, 1)
  assert.equal(h.spawns.length, 0)
  assert.match(h.logs.join('\n'), /准备已有后端产物失败/)
})

test('missing packaged backend or missing frontend executable reports path and never compiles backend', async (t) => {
  const missingSource = setup(t)
  rmSync(path.join(missingSource.s.plugin, 'dist', 'bytecubplugin.exe'), { force: true })
  assert.equal((await missingSource.start()).exitCode, 1)
  assert.equal(missingSource.spawns.length, 0)
  assert.match(missingSource.logs.join('\n'), /已打包后端/)
  const missingCopy = setup(t)
  rmSync(path.join(missingCopy.s.frontend, 'execute', 'bytecubplugin.exe'), { force: true })
  assert.equal((await missingCopy.start()).exitCode, 1)
  assert.equal(missingCopy.spawns.length, 0)
  assert.match(missingCopy.logs.join('\n'), /后端入口/)
})

test('starts Electron only after both compiled roles and Vite listener report ready', async (t) => {
  const h = setup(t)
  h.automatedStartup = false
  const pending = h.start()
  await waitUntil(() => h.spawns.length >= 1)
  h.emitRunner({ type: 'built', role: 'main', complete: false })
  await sleep(20)
  assert.equal(h.spawns.length, 1, 'one role alone is insufficient')
  h.emitRunner({ type: 'vite-listening', url: 'http://localhost:5173/' })
  await sleep(20)
  assert.equal(h.spawns.length, 1)
  h.emitRunner({ type: 'built', role: 'preload', complete: true })
  await waitUntil(() => h.spawns.length === 2)
  await waitUntil(() => h.logs.some((line) => line.includes('服务已就绪')))
  h.desktop.exitCode = 0
  h.desktop.emit('exit', 0, null)
  assert.equal((await pending).exitCode, 0)
})

test('stays in startup for a slow backend and accepts delayed success', async (t) => {
  const h = setup(t, { timeoutMs: 400, pollMs: 10, desktopDelay: 90 })
  const abort = new AbortController()
  const pending = h.start(abort.signal)
  await waitUntil(() => h.logs.some((line) => line.includes('服务已就绪')))
  abort.abort()
  assert.deepEqual(await pending, { exitCode: 0, ready: true })
  assert.match(h.logs.join('\n'), /服务已就绪/)
})

test('failed readiness times out and terminates only the owned Electron and runner trees', async (t) => {
  const slow = setup(t, { timeoutMs: 80, pollMs: 10, desktopDelay: null })
  const result = await slow.start()
  assert.equal(result.exitCode, 1)
  assert.equal(result.ready, false)
  assert.match(slow.logs.join('\n'), /未.*就绪|日志/)
  assert.deepEqual(slow.terminations, [slow.desktop.pid, slow.runner.pid])
})

test('Vite early exit reports failure before Electron is launched', async (t) => {
  const h = setup(t)
  h.automatedStartup = false
  const pending = h.start()
  await waitUntil(() => h.spawns.length === 1)
  h.logs.length = 0
  h.runner.exitCode = 17
  h.runner.emit('exit', 17, null)
  assert.equal((await pending).exitCode, 17)
  assert.equal(h.spawns.length, 1)
  assert.deepEqual(h.terminations, [])
})

test('Electron exit returns its code and does not wait for backend timeout', async (t) => {
  for (const code of [0, 9]) {
    const h = setup(t, { timeoutMs: 5000, pollMs: 10 })
    h.backendResult = true
    const pending = h.start()
    await waitUntil(() => h.logs.some((line) => line.includes('服务已就绪')))
    h.desktop.exitCode = code
    h.desktop.emit('exit', code, null)
    assert.equal((await pending).exitCode, code)
  }
})

test('Ctrl+C terminates only this launcher’s exact process trees even while startup or backend is pending', async (t) => {
  for (const when of ['runner-only', 'pending-backend', 'ready']) {
    const h = setup(t, { timeoutMs: 700, desktopDelay: when === 'ready' ? 0 : null })
    h.automatedStartup = false
    h.backendResult = false
    const c = new AbortController()
    const pending = h.start(c.signal)
    await waitUntil(() => Boolean(h.runner))
    if (when !== 'runner-only') {
      h.emitRunner({ type: 'vite-listening', url: 'http://localhost:5173/index.html' })
      h.emitRunner({ type: 'built', role: 'main', complete: false })
      h.emitRunner({ type: 'built', role: 'preload', complete: true })
      await waitUntil(() => Boolean(h.desktop))
    }
    if (when === 'ready') await waitUntil(() => h.logs.some((line) => line.includes('服务已就绪')))
    c.abort()
    assert.deepEqual(await pending, { exitCode: 0, ready: when === 'ready' })
    assert.deepEqual(h.terminations, when === 'runner-only' ? [h.runner.pid] : [h.desktop.pid, h.runner.pid])
  }
})

test('abort before launch is a no-op', async (t) => {
  const h = setup(t)
  const c = new AbortController()
  c.abort()
  assert.deepEqual(await h.start(c.signal), { exitCode: 0, ready: false })
  assert.equal(h.spawns.length, 0)
})

test('probeBackend only recognizes HTTP 200, and handles timeout/non-listening port', async (t) => {
  let status = 200
  let seenPath
  const server = http.createServer((req, res) => { seenPath = req.url; res.writeHead(status).end('{}') })
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve))
  t.after(() => new Promise((resolve) => server.close(resolve)))
  const url = `http://127.0.0.1:${server.address().port}/pdf/echo`
  assert.equal(await probeBackend(url), true)
  assert.equal(seenPath, '/pdf/echo')
  for (const statusCode of [201, 404, 503]) {
    status = statusCode
    assert.equal(await probeBackend(url), false)
  }
  await new Promise((resolve) => server.close(resolve))
  assert.equal(await probeBackend(url, 80), false)
})

test('CLI help does not start anything and documents the wrapper', () => {
  const run = spawnSync(process.execPath, [path.join(root, 'scripts', 'dev.mjs'), '--help'], { encoding: 'utf8', windowsHide: true })
  assert.equal(run.status, 0, run.stderr)
  assert.match(run.stdout, /dev\.cmd/)
  assert.match(run.stdout, /\.dev-runtime/)
})

test('terminateProcessTree stops the requested parent and its child only', { timeout: 12000 }, async (t) => {
  if (process.platform !== 'win32') return t.skip('Windows process-tree check')
  const alive = (pid) => { try { process.kill(pid, 0); return true } catch (error) { if (error.code === 'ESRCH') return false; throw error } }
  const startSleeper = (args) => spawn(process.execPath, args, { stdio: ['ignore', 'pipe', 'ignore'], windowsHide: true })
  const code = "const {spawn}=require('node:child_process');const c=spawn(process.execPath,['-e','setInterval(()=>{},1000)'],{stdio:'ignore',windowsHide:true});process.stdout.write(c.pid+'\\n');setInterval(()=>{},1000)"
  let pid
  try {
    const parent = startSleeper(['-e', code])
    let out = ''
    parent.stdout.on('data', (chunk) => { out += chunk; const m = out.match(/^(\d+)\r?\n/); if (m) pid = Number(m[1]) })
    await waitUntil(() => Number.isInteger(pid), 4000)
    assert.equal(alive(pid), true)
    assert.equal(await terminateProcessTree(parent.pid), true)
    await waitUntil(() => !alive(pid), 3000)
  } finally {
    if (Number.isInteger(pid) && alive(pid)) spawnSync('taskkill.exe', ['/PID', String(pid), '/T', '/F'], { stdio: 'ignore', windowsHide: true })
  }
  const bystander = startSleeper(['-e', 'setInterval(()=>{},1000)'])
  t.after(() => { try { bystander.kill() } catch {} })
  assert.equal(alive(bystander.pid), true)
  assert.equal(await terminateProcessTree(pid), false, 'finished tree does not match another pid')
  assert.equal(alive(bystander.pid), true, 'unrelated process remains alive')
})

test('Windows launcher wrapper is callable from another directory', { timeout: 15000 }, (t) => {
  const wrapper = path.join(root, 'dev.cmd')
  if (!existsSync(wrapper)) return assert.fail('top-level dev.cmd must exist')
  const command = 'call "%BYTECUB_TEST_WRAPPER%" --help'
  const run = spawnSync(process.env.ComSpec ?? 'cmd.exe', ['/d', '/c', command], { cwd: os.tmpdir(), encoding: 'utf8', windowsVerbatimArguments: true, env: { ...process.env, BYTECUB_TEST_WRAPPER: wrapper } })
  assert.equal(run.status, 0, run.stdout + run.stderr)
  assert.match(run.stdout, /一键开发启动/)
})

test('a real parent and descendant are both removed by the owned Windows tree cleanup', { timeout: 12000 }, async (t) => {
  if (process.platform !== 'win32') return t.skip('Windows process-tree check')
  const alive = (pid) => { try { process.kill(pid, 0); return true } catch { return false } }
  const parent = spawn(process.execPath, ['-e', "const {spawn}=require('node:child_process');const c=spawn(process.execPath,['-e','setInterval(()=>{},1000)'],{stdio:'ignore',windowsHide:true});process.stdout.write(c.pid+'\\n');setInterval(()=>{},1000)"], { stdio: ['ignore', 'pipe', 'ignore'], windowsHide: true })
  const bystander = spawn(process.execPath, ['-e', 'setInterval(()=>{},1000)'], { stdio: 'ignore', windowsHide: true })
  t.after(() => {
    for (const child of [parent, bystander]) { if (child.exitCode === null) child.kill() }
  })
  let childPid
  parent.stdout.on('data', (chunk) => { if (!childPid) childPid = Number(chunk.toString().trim()) })
  await waitUntil(() => Number.isInteger(childPid) && childPid > 0, 3000)
  assert.equal(alive(parent.pid), true)
  assert.equal(alive(childPid), true)
  assert.equal(await terminateProcessTree(parent.pid), true)
  await waitUntil(() => !alive(childPid), 3000)
  assert.equal(alive(bystander.pid), true)
})
