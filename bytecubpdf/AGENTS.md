# AGENTS.md · Electron / Vue 前端

本说明补充仓库根目录 [AGENTS.md](../AGENTS.md)；跨端边界、安全和交付要求继续适用。以下命令从 `bytecubpdf/` 执行。

> **铁律：不得修改 `../bytecub-plugin/`。** 用户常称的 `bytecubpdf-plugin` 就是这个目录，它源自开源项目并已由用户手工修改定型。除非用户在当前任务中明确点名允许修改后端或其中具体文件，否则不得为修复问题、适配前端、联调、更新产物或同步文档而改动它。完整禁令和例外条件以[根说明第 0 节](../AGENTS.md)为准：允许只读查看；需要后端改动时只报告原因、拟改位置与方案，不越界实施。

## 责任与源码地图

| 位置 | 职责与常见入口 |
| --- | --- |
| `src/main/index.ts` | Electron 生命周期、主窗口、开发/生产资源加载、启动 Python 子进程；退出时处理本地子进程。 |
| `src/main/ipc.ts`、`src/main/FileIpc.ts` | Electron 主进程 IPC：窗口、文件、SQLite、配置路径、资源/升级等。修改通道需同步 preload 与渲染端声明、调用方。 |
| `src/main/core/` | `Initialize.ts` 分阶段初始化、`BuildPath.ts` 路径与数据根目录、`SqliteDBInit.ts`、`dbtable/` 表结构与数据变更、`assets.ts` 资源下载/校验、`updateManager.ts` 更新；诊断问题要区分初始化阶段和连接生命周期。 |
| `src/main/services/ConfigService.ts` | 主进程配置服务，不等同于浏览器或后端的配置。 |
| `src/preload/index.ts` | `contextBridge` 暴露 `window.electronAPI`。`src/renderer/types/global.d.ts` 是渲染侧的声明，应保持一致；新增 API 时最小暴露，不给渲染端任意收发或宽泛 Node 能力。 |
| `src/renderer/main.ts`、`App.vue`、`router/index.ts` | 挂载 Vue、Pinia、i18n、hash 路由。主要页面是主页 `/`、聊天 `/chat`、PDF `/pdf`、设置 `/settings/*` 和关于 `/about`。 |
| `src/renderer/views/`、`layout/`、`components/` | 页面、跨页布局及功能组件。PDF/OCR 的关键在 `components/pdftranslate/`，`PdfTsMain.vue` 直接串联上传、校验、翻译、取消；`ocr/OcrRec.vue` 单独处理 OCR。它们与 `stores/modules/PdfTranslateStore.ts`、`stores/index.ts` 一起看，不要由一个组件名推断另一流程。 |
| `src/renderer/service/`、`model/`、`stores/` | 设置、术语、历史、助手、文件和索引存储以及后端状态。`ChatService.ts` 负责普通聊天调用链；`indexdb/` 与本地聊天数据库的职责不同。定位数据读写时同时检查 `manager/` 与 `db/`。 |
| `src/renderer/llm/` | LLM 适配，包括 OpenAI 兼容客户端、Ollama 和 SSE；平台配置与模型能力/思考开关在调用处结合判断，不假设所有模型支持相同参数。 |
| `src/renderer/constants/`、`assets/`、`src/shared/` | 常量/API、静态资源与样式；共享格式化/i18n/升级相关代码。`src/shared/i18n/locales/` 目前有 `zh-cn`、`en-us`，改动文案时检查对应键和缺省回退，避免只在单一界面写死文本。 |
| `scripts/copy-plugin.js` | 开发启动前置钩子：只读上级 `bytecub-plugin/dist/bytecubplugin.exe`，复制到本目录 `execute/bytecubplugin.exe`，按大小与时间近似去重，找不到只警告。不是 Python 编译器，不会替你重启服务，也不得反向改动后端来生成或更新它。 |
| `electron-builder.yml`、`build/`、`vite.config.ts`、`tsconfig.json` | 构建/打包/安装配置与别名。源码树、Vite 中间产物和安装包不是同一层；不要改动发布地址、自动更新行为或签名策略来解决普通开发问题。 |

## 命令：已有入口与边界

| 目的 | 命令 | 说明 |
| --- | --- | --- |
| 安装/复现前端依赖 | `npm ci`；日常明确安装用 `npm install` | 使用 npm 与现有 `package-lock.json`，不要用 pnpm，也不要随意重写或删除锁文件。`postinstall` 会做 Electron 原生模块重建，可能访问网络/编译工具链；只读检查不要为它重装依赖。 |
| 桌面开发 | `npm run dev` | 等价于 `electron:dev`；先 `preelectron:dev` 钩子，然后 `concurrently` 启动 Vite 与 Electron，默认开发地址 5173，调试端口 9222。已有本机实例、端口占用和缓存问题需要单独诊断。 |
| 只构建渲染端 | `npm run build:renderer` | 在 `vite.config.ts` 中同时配置主进程和 preload 输出，且 `emptyOutDir` 为 false；不是只调用一次无插件的纯网页编译。仅用于快速检查，不保证 `dist-electron/` 或安装包完整。检查产物不等于打包测试。 |
| 完整应用打包 | `npm run build` | `prebuild` 清掉 `dist`/`dist-electron`/`release`；随后 Vite 和 electron-builder。可能需要 native rebuild、资源文件和 bundler 网络下载。不要把它当作快速单元测试；需要完整打包的改动应明确验证实际产物。 |
| 清理构建产物 | `npm run clean` | 删除上述生成目录，不可和正在构建/运行的开发实例并行；清理前确认没有需要保留的本地产物。 |

其余脚本见 `package.json`，但不都是独立可用的门禁：`build:main` / `build:preload` 引用的独立配置文件当前不存在；`postinstall`/`rebuild` 针对原生依赖而不是业务代码。依赖、平台或 lockfile 变更后再确认这些脚本，不直接套用旧 README 的版本号。

**版本和检查现状。** [package.json](package.json) 是声明范围，实际以安装环境与锁文件为准。本次盘点时本机已安装的是 `electron@32.3.3`、`vue@3.5.17`、`typescript@5.8.2`、`vite@4.5.11`；这些是环境快照，不是要求借此升级版本。根 README 的框架介绍和旧子 README 的版本不能替代实际核对。`tsconfig.json` 开启 `strict` 不代表历史代码已经全量通过类型检查，当前脚本也没有独立测试或类型检查套件。

`npm run lint` 实际为 `eslint . --ext .vue,.js,.jsx,.ts,.tsx --fix`，会改写文件；`npm run format` 会用 Prettier 改写全仓。两者都不应未经范围检查直接执行，也不能因脚本存在就宣称它们已经通过。可先对本次涉及的文件做定向静态检查或构建；例如在依赖可用时运行 `node_modules/.bin/tsc.cmd --noEmit -p tsconfig.json` 检查类型，或 `npx eslint <精确文件路径>` 检查单文件，历史报错和依赖缺口需如实记录。Ruff 不负责 TypeScript/Vue。

## 此目录内的高风险点

- **开发/生产资源与生命周期不同。** `build:renderer` 后直接看 `dist-electron` 不说明桌面端实际选中了哪份资源。开发子进程路径、打包资源路径以及启动/退出的清理逻辑涉及进程所有权和用户实例；不要为了排障删改这些路径或对全局进程名执行强制清理。开始/结束调试时先确认自己启动的进程边界。
- **一个窗口只拉起一次后端。** `createWindow` 对 `ready-to-show` 用 `once`；Electron 在首次绘制/开发工具打开等场景可能多次发出该事件，改回 `on` 会让同一窗口重复拉起 `bytecubplugin.exe` 并使用户的本机环境发生端口冲突。顶层 `dev.cmd` 的开发编排也不重复启动 Electron；排障时先看实际进程与路由状态，不靠放宽健康探针或删日志掩盖重复启动。
- **网络边界是混合的。** `renderer/components/pdftranslate/` 与 `backendStatus.ts` 当前有直接本地 HTTP/SSE 请求；普通 LLM 请求由渲染端适配器发起。不要把 BrowserWindow 的宽松设置当作新增任意远程请求的依据，排障时也不要顺手削弱已有校验或代理边界。读取用户提供的文档、解析出来的 Markdown、模型输出或远程 URL 时，避免引入新的 HTML 注入、任意路径读取/删除或凭据转交。新的 IPC 应有对应调用方和失败反馈。若联调问题来自后端，默认只在前端侧做好契约核对和错误呈现并报告后端证据；不得为了通过联调而改后端代码、文档、配置或打包产物。
- **数据变动与格式输出要可验证。** 术语导入导出（Excel）、聊天/OCR/PDF 历史、设置模型和 SQLite 的关键表、写入与升级逻辑各有权责。以当前表/存储代码为事实，考虑旧数据迁移、空值、失败/取消与部分写入。不要把 `OUT_DIR`、`bytecubdata` 或开发目录中的历史数据库当测试夹具提交。渲染/交互问题需要真实 Electron 或组件证据时，应记录实际环境，不用 HTTP 200 代替视觉与行为验证。

本文件只记录可复用的工程约束；个人路径、私有模型配置、未完成计划与一次性诊断结论不要写进来。
