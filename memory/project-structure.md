# 项目结构与源码地图

> 最后更新：2026-12-30。本文件是**活文档**：只在有已证实职责、文件布局或边界变化的范围内更新。它帮助定位，不接替当前符号与调用链；受保护后端只读，后端细节以[后端说明](../bytecub-plugin/AGENTS.md)为准。

## 顶层仓库

| 位置 | 责任与入口 |
|---|---|
| [根说明](../AGENTS.md) / [README](../README.md) | 协作约定、用户环境与启动说明；[Memory 索引](../memory/README.md)只用于按场景查找工程事实。 |
| [bytecubpdf/](../bytecubpdf/AGENTS.md) | Electron 主进程、preload 和 Vue 前端；前端依赖、Vite、Electron、SQLite 与更新。常规前端任务先读这里的子说明。 |
| [bytecub-plugin/](../bytecub-plugin/AGENTS.md) | 本地 Python 后端，含翻译引擎与打包。**默认保护目录，见[禁令速查](protected-backend.md)。** |
| [scripts/](../scripts/) | 仓库顶层 Windows 开发启动编排，见[顶层开发与产物](dev-launcher.md)。 |
| [tests/dev-launcher.test.mjs](../tests/dev-launcher.test.mjs) | 启动编排的 Node 测试，不覆盖真实 Electron UI 或后端算法。 |
| `images/`、`.screenshots/`、许可证 | README 图片、仓库内截图与授权信息，不是运行时代码或测试夹具来源。 |

前端、后端依赖与锁各自维护。根目录的 Node 测试或开发脚本不等于后端的可执行门禁；不要在根说明里靠记忆填写版本号，核对相关清单与已安装环境。

## 前端：Electron / Vue

这里仅保留根级地图；模块细节、改动前必读内容以[前端说明](../bytecubpdf/AGENTS.md)为准。

- `bytecubpdf/src/main/`：Electron 生命周期、主窗口、IPC 与本地进程；`core/` 管初始化、路径、SQLite、资源和更新，`services/` 有桌面端配置与聊天等主进程服务。
- `bytecubpdf/src/preload/`：向渲染层暴露窄桥接，调用方和类型声明需对齐；不是 Node 能力通用入口。
- `bytecubpdf/src/renderer/`：Vue 页面、路由、组件、Pinia store、i18n 与前端业务服务。PDF/OCR 的界面链接在 `components/pdftranslate/`，数据读写还分布在 `service/`、`stores/`、`llm/`；不要由一个组件或类名推断归属。设置的“文档服务”入口在 `components/settings/DocumentServiceSettings.vue`，服务卡片注册在 `components/settings/documentservices/registry.ts`，当前只注册 MinerU。
- `bytecubpdf/src/shared/` 与 `src/types/`：共享结果、工具、常量及类型。桌面端和渲染端有几套 i18n / 配置入口，改动时核对实际调用，不假定一套替换另一套。
- `bytecubpdf/scripts/copy-plugin.js`：复制已有后端产物到前端运行位置的前置钩子；边界见[顶层开发与产物](dev-launcher.md)和[跨端契约](cross-boundary-contracts.md)。

## 后端：Python 本地服务（默认只读）

完整模块表、命令与高风险点在[后端说明](../bytecub-plugin/AGENTS.md)。常见任务先识别：FastAPI 控制器、`pdf2zh`/`babeldoc` 两套 PDF 路径、OCR/图文转写、模型协议与冻结打包是不同职责，不能因名字相似而替换或统一。

## 维护

新增顶层目录或职责、前/后端入口变化时同步修改本文档，并更新“最后更新”日期。不把临时计划、个人配置、产物文件名清单和未经核验的模块说明长期写在这里；受保护目录的文档只在明确授权范围内调整。
