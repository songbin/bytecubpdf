# 前端命令与边界

## 何时读

需要安装/还原前端依赖、构建、打包、清理构建目录，或判断“lint / typecheck 跑不跑得过”。以下命令从 `bytecubpdf/` 执行；完整模块与高风险点仍读[前端说明](../bytecubpdf/AGENTS.md)。

## 命令快表

以下为 2026-12-22 对 [package.json](../bytecubpdf/package.json) 与前端说明的只读核对结果；不表示本次实际运行了这些命令。

| 目的 | 命令 | 已核对的边界 |
|---|---|---|
| 还原/安装 | `npm ci`（按锁文件复现）；日常明确安装用 `npm install` | 用 npm 和现有锁文件，不用 pnpm / yarn。`postinstall` 做 Electron 原生模块重建，可能联网/编译；只读检查不为此重装。 |
| 桌面开发 | `npm run dev` | 等价 `electron:dev`；`preelectron:dev` 钩子先复制已有后端产物，再由 `concurrently` 起 Vite 与 Electron（5173/9222）。已有实例与端口要另查。 |
| 快速 Vite 构建 | `npm run build:renderer` | 实为 `vite build`；配置含主进程/preload 输出，且不会清空输出目录。只能当快速检查，不代表完整生产资源或安装包已验证。 |
| 完整应用打包 | `npm run build` | `prebuild` 先清生成目录，然后 Vite 与 electron-builder。可能涉及 native rebuild、资源、下载与发布配置；不是快速单测，不能只以编译通过冒充打包产物通过。 |
| 清理 | `npm run clean` | 删除 `dist`、`dist-electron`、`release`（脚本以 rimraf）；确认没有本次需要保留的本地构建产物，不与运行中开发/构建并行。 |

## 检查脚本不是全绿保证

- `build:main` / `build:preload` 对应的独立配置可能不存在；`postinstall`/`rebuild` 针对原生依赖而不是业务判断。先核当前脚本、文件和配置再选用，不把其余脚本统称门禁。
- `npm run lint` 带 `--fix`，`npm run format` 用 Prettier 写文件。未确认涉及范围，不随意全仓运行；允许范围内可先定向检查单文件或单项目，不拿自动修复顺带改无关代码。
- 声明了 TypeScript 或 `strict` 不代表历史代码全量通过；脚本没有独立 typecheck/test。不要照搬样例的 `pnpm typecheck && pnpm test` 或 `pnpm smoke` 命令。可用性在安装环境核对，版本以实际安装/锁为准，不沿用旧前端 README 的框架版本。

打包失败追溯原生依赖、资源、Electron 二进制或下载环境时，先分清缺失依赖、历史问题和本次回归，不擅自重装或清理全仓。只记录实际证据，见[验证与证据](verification.md)与[界面验收](ui-smoke.md)。
