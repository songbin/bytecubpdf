// Use the existing Vite config in-process without modifying project source.
// vite-plugin-electron still watches main/preload; only its automatic Electron
// spawn is replaced in memory so dev.mjs owns that one desktop instance.
import { createRequire } from 'node:module'
import { pathToFileURL } from 'node:url'
import path from 'node:path'

const frontend = process.argv[2]
if (!frontend) throw new Error('Frontend directory is required')
const requireFromFrontend = createRequire(path.join(frontend, 'package.json'))
const send = (message) => { if (typeof process.send === 'function') process.send(message) }
let shuttingDown = false
let server
let vite

async function shutdown(code = 0) {
  if (shuttingDown) return
  shuttingDown = true
  try { await Promise.race([server?.close(), new Promise((resolve) => setTimeout(resolve, 800))]) } finally { process.exit(code) }
}

try {
  const pluginEntry = requireFromFrontend.resolve('vite-plugin-electron')
  const pluginModule = requireFromFrontend(pluginEntry)
  const originalElectron = typeof pluginModule.electron === 'function' ? pluginModule.electron : pluginModule.default
  if (typeof originalElectron !== 'function') throw new Error('vite-plugin-electron does not expose electron()')
  const built = new Set()
  const expected = new Set()
  const controlledElectron = (configOrArray) => {
    const entries = Array.isArray(configOrArray) ? configOrArray : [configOrArray]
    for (const entry of entries) {
      const role = String(entry.entry ?? '').includes('preload') ? 'preload' : 'main'
      expected.add(role)
      entry.onstart = () => {
        built.add(role)
        send({ type: 'built', role, complete: expected.size === 2 && built.size === 2 })
        // Intentionally no automatic Electron startup: dev.mjs does it once.
      }
    }
    return originalElectron(configOrArray)
  }
  pluginModule.electron = controlledElectron
  if (Object.prototype.hasOwnProperty.call(pluginModule, 'default')) pluginModule.default = controlledElectron
  vite = requireFromFrontend('vite')
  // argv: [node, runner.mjs, frontendDir, port]
  const port = Number(process.argv[3]) || 5173
  server = await vite.createServer({
    root: frontend,
    configFile: path.join(frontend, 'vite.config.ts'),
    mode: 'development',
    server: { host: '127.0.0.1', port, strictPort: true },
    appType: 'spa',
  })
  // server.listen() resolves after Vite has prepared its HTTP listener.
  await server.listen()
  // Use the concrete HTML entry. Vite 4 on this Windows setup returns 404 for
  // "/" but serves this transformed page (with HMR client) at /index.html.
  const origin = server.resolvedUrls?.local?.[0]
  const url = origin ? new URL('/index.html', origin).toString() : `http://127.0.0.1:${port}/index.html`
  send({ type: 'vite-listening', url })
  process.on('message', (message) => { if (message === 'shutdown') shutdown(0) })
  process.on('disconnect', () => shutdown(0))
} catch (error) {
  console.error(`[dev:vite] ${error?.stack ?? error}`)
  send({ type: 'vite-failed', message: String(error?.message ?? error) })
  await shutdown(1)
}
