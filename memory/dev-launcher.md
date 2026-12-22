# 顶层开发与产物

## 何时读

修改根 `dev.cmd`、`scripts/dev.mjs`、`scripts/vite-dev-runner.mjs`，排查“启动器起了但界面没就绪 / 启动被拒绝 / 为什么改了 Python 却没有新效果”，或检查前端开发到底运行哪份后端。

## 直接可用的入口

- Windows 推荐顶层双击 `dev.cmd` 或 `.\dev.cmd`，说明与隔离目录见 [README 的 Windows 开发环境一键启动](../README.md#windows-开发环境一键启动)。`scripts/dev.mjs` 为真实脚本，`scripts/vite-dev-runner.mjs` 承担页面热更新与 Electron 主进程/preload 构建编排；不是后端编译器。
- 前置：前端安装依赖已就绪、`bytecub-plugin/dist/bytecubplugin.exe` 已有。缺少时拒绝启动并提示，不会替你安装依赖、编译、重新打包或改保护目录。
- 启动前发现已有 `bytecubplugin.exe` 或 5173 / 8089 被占用会拒绝复用/回收。不要同时运行会争用这两个端口的 `npm run dev`；遇到旧实例先只读确认所有权，按用户已有的正常退出方式处理。

## 启动器实际做什么

1. 先查依赖和已有后端产物，准备 `.dev-runtime/data/electron` 与 `.dev-runtime/logs/backend`（位于根目录，已 gitignore）。
2. 调用前端既有的 `scripts/copy-plugin.js`：从 `bytecub-plugin/dist/` **只读**已有产物，准备到 `bytecubpdf/execute/`；产品或大小/时间接近相同可跳过复制。不是编译、健康验证或后端维护授权。以后端源改过为由重建或覆盖后端也不允许。
3. 启动一个 Vite/构建编排进程、一个 Electron 进程；Electron 主进程再正常拉起自己的后端。应用自身诊断日志仍可能写前端 `execute/logs`，与 `.dev-runtime/logs/backend` 不是一回事；不因开发隔离就删除真实用户数据。
4. 等待页面入口和 `/pdf/echo` 返回 200 才报就绪；不能把“进程还活着”或“某个端口能连”当作完整成功。健康就绪不代表界面交互和模型任务已验证。
5. 正常关窗走 Electron 的退出流程；Ctrl+C 或启动超时时，启动器仅清理本次已知 PID/tree，不用按进程名全杀或 sleep 作正常清理。

具体路径、超时和权限以 [scripts/dev.mjs](../scripts/dev.mjs)、[scripts/vite-dev-runner.mjs](../scripts/vite-dev-runner.mjs) 及 [copy-plugin.js](../bytecubpdf/scripts/copy-plugin.js) 当前版本为准。根 README 是用户入口；不要只凭旧日志、旧注释或某次本地运行推断最新版本。

## 重复拉后端与验证

前端 `src/main/index.ts` 的 `createWindow` 用 `ready-to-show` 的 `once`：同窗口的生命周期可能多次发该事件，改成 `on` 会有重复启动风险。排障区分 Vite 构建、Electron 主进程和它创建的后端子进程，查阅实际路由/初始化状态，别放宽健康探针或改产物体来掩盖。

只改根启动编排时，在根目录运行 `node --test tests/dev-launcher.test.mjs`。测试含编排替身，不等同真机给出一份完整视觉验收；涉及实际启动时在授权范围内核对仍只有一个 Electron 主进程、一个由它托管的后端，不杀用户已有进程。后端打包/启动本身默认只读，见[受保护后端](protected-backend.md)。
