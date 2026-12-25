// Runs the dependency-free node --test suite without installing anything.
// Uses the repository's own TypeScript compiler to build the pure modules
// into tests/.build and then executes node --test against the emitted
// .test.js files explicitly (a directory arg is treated as a module path by
// node --test, which produced MODULE_NOT_FOUND).
// Usage: node tests/run-tests.cjs
// Optional: BCB_CLEAN=0 skips removing tests/.build afterwards.
const { spawnSync } = require('child_process')
const fs = require('fs')
const path = require('path')

const root = path.resolve(__dirname, '..')
const tsc = path.join(root, 'node_modules', 'typescript', 'bin', 'tsc')
const node = process.execPath
const buildDir = path.join(__dirname, '.build')
const keepBuild = process.env.BCB_CLEAN === '0'

function run(cmd, args, label) {
  console.log(`\n== ${label} ==`)
  const result = spawnSync(cmd, args, { cwd: root, stdio: 'inherit', shell: false })
  if (result.error) throw result.error
  return result.status ?? 1
}

let code = run(node, [tsc, '-p', 'tests/tsconfig.test.json'], 'build test modules (tsc)')
if (code !== 0) {
  console.error('tsc failed; aborting test run')
  process.exit(code)
}

const testsDir = path.join(buildDir, 'tests', 'document-assets')
// Compile the document-store and pure-recovery regressions. The existing PDF
// result/flow files are run separately with Node's native TypeScript support.
const testFiles = fs.existsSync(testsDir)
  ? fs.readdirSync(testsDir)
    .filter(name => name.endsWith('.test.js'))
    .map(name => path.join(testsDir, name))
    .sort()
  : []
if (testFiles.length === 0) {
  console.error('no compiled .test.js files found; aborting')
  process.exit(1)
}
code = run(node, ['--test', ...testFiles], `node --test (${testFiles.length} files)`)
if (!keepBuild && fs.existsSync(buildDir)) {
  try { fs.rmSync(buildDir, { recursive: true, force: true }) } catch { /* 保留失败不影响结果 */ }
}
process.exit(code)
