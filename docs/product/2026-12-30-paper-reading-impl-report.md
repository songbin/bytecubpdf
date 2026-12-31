# 论文精读 P0 实现交付报告

> 2026-12-30 · 对应评审：`2026-12-30-paper-reading-eng-review.md`（决策 D1-D5 已全部拍板）  
> 本报告记录已实现内容、验证凭据、未验证边界与遗留事项。

## 已实现（对照评审任务 T1-T7）

| 任务 | 状态 | 实现位置 |
|---|---|---|
| T1 Biz 收敛 + 'read' 扩展 | ✅ | 新建 `src/shared/bizTypes.ts`（`BIZ_TYPES` 单一来源 + `isBiz`）；`DocumentAssetService` re-export；IPC 8 处校验改用 `isBiz`；preload/global.d.ts/ocrRecovery 类型同步；删除 SQL `ext1 IN ('pdf','ocr','read')`；`releaseUnsettledTask` 接受 read；stage/verify/prepare 对 read 按 PDF 语义处理 |
| T3 read_progress + 读取/提交/删除 | ✅ | `read_progress` 表（initializeTables）；`commitReadHistory`（领养 zip → zip-slip 安全解包 md/content_list/images → 事务写 translate_history(ext1='read') + refs + read_progress + succeeded）；`readForRecord` read 分支（md/readzip/source）；`deleteHistory` 集成（readzip 落地文件 + extract 目录清理 + read_progress 删除）；`listReadHistories`/`readHistoryMeta`/`getReadProgress`/`updateReadProgress`（D4 主进程单写，字段白名单校验） |
| T2 MinerU 客户端 + 解析编排 | ✅ | `MineruClient.ts`（云端 v4：申请上传 URL → PUT → extract/task/batch → 轮询 → 下载 zip；错误分类：401/403/429/5xx/超时/取消；非官方 baseUrl 显式拒绝）；`ReadParseService.ts`（主进程编排：markRunning → parse → adopt readzip → commit → broadcast 进度/完成；取消语义：shouldCancel 轮询任务状态，cancelling 不变由用户显式结束）；`doc:read-parse` IPC；信任根注册 `readRoot()`；目录 `files/read/`（dfconstants + BuildPath）；token 仅主进程（`getMineruRuntimeConfig`，快照契约不变） |
| T4a /read 列表页 | ✅ | `views/ReadView.vue`（sider 记录列表 + 上传 stage/verify/防重复/prepare/docReadParse + 进度广播监听 + 删除 + 服务未配置警示条）；路由 `/read`；FuncSide 第 4 图标（Book）；Home 第三卡替换为精读卡；i18n `reading.json` 双语注册 |
| T4b 工作台三视图 | ✅ | `components/read/ReadReader.vue`（底稿：content_list 块渲染 + 页码徽标 + 锚点 id + 划词工具条[解释/翻译/作用/举例]；原文：PdfViewer+page 片段；对照：逐块「译」）；`ReadWorkbench.vue`（论文地图：目标/四步步骤/页面导航/精读卡入口；平台-模型选择持久化；buildContext 以当前页块组装）；`ReadAssistant.vue`（流式问答；系统提示强制【p.N】出处与「论文未报告」；引用校验渲染为可点击跳转 chip） |
| T5 精读卡 | ✅ | 读卡/保存经 `doc:read-get/update-progress`（reading_card JSON 整存）；导出 `doc:read-export-card`：主进程保存对话框 + 结构化 Markdown（只写用户显式选择路径） |
| T6 spike 页级定位 | ⚠️ 部分 | `PdfViewer` 增加 `page` prop → `#page=N` 片段 + iframe :key 重载；**机制生效性未在运行中的应用里实测**，不支持时仅忽略片段不影响打开（降级安全） |
| T7 重复解析提示 | ✅ | ReadView 上传流程接 `docDuplicateWarnings(biz='read')`，同原件已有精读记录时确认后继续 |

**新增运行时依赖**：`jszip@3.10.1`（`--save-exact --ignore-scripts`；该包此前已作为 docxtemplater 传递依赖存在于依赖树，本次显式声明，lockfile 变更 8 行）。

## 有意偏离评审结论的一处（如实记录）

评审 Code Quality 建议**新建 read_history 表**。实读完整删除/恢复链路后发现：deleteHistory、duplicateWarnings、relatedHistories、historyKind、recoveryScan 全部以 `translate_history`（ext1 业务位）+ `history_asset_refs` 为轴。若另建主表，需要在删除事务、启动恢复重放、重复提醒等最危险的路径上逐处改 JOIN——回归面远大于收益。因此采用 **`translate_history` + `ext1='read'`**（与 OCR 同模式），精读专有状态（goal/progress/reading_card）按 D4 放入资产域新表 `read_progress`（history_id 主键，同库同事务）。这与评审「read_history 落点资产域、与任务表同事务域」的**理由**一致，仅落点形态不同；已在此如实说明供复核。

## 验证凭据

| 检查 | 命令 | 结果 |
|---|---|---|
| 全库类型检查（含全部新文件） | `node_modules/.bin/tsc.cmd --noEmit -p tsconfig.json` | **EXIT 0**（两次全量运行） |
| 渲染端真实构建（SFC 模板编译） | `npm run build:renderer` | **EXIT 0**，`dist/index.html` + 205 个 js 产物 |
| 依赖声明核对 | `node -e package.json` | `jszip: 3.10.1` |
| 变更范围核对 | `git status/diff --stat` | 20 文件 +688/-124；**`bytecub-plugin/` 零改动** |
| 目标 lint | `eslint <files>` | **未通过——预存在坏门禁**：`.eslintrc.js` env `vue/setup-compiler-macros` 与已装 ESLint 8.57.1 不兼容（与本次改动无关，未修复以免扩scope） |

## 未验证边界（必须由可运行环境确认后才能算完成）

1. **MinerU 云端真实联调**：v4 接口契约（/file-urls/batch → PUT → /extract/task/batch → 轮询 → full_zip_url）按官方文档实现并集中常量化，但**未用真实 Token 实测**；响应结构不符时只需改 `MineruClient.ts` 顶部契约。
2. **应用内端到端走查**（PT6/PT5）：上传→解析→工作台→精读卡全链路、以及 Biz 改动后 pdf/ocr 删除/预览/释放回归，均需 `.\dev.cmd` 运行真实应用走查——本会话无法启动 GUI。
3. **T6 `#page=N`**：片段在 Electron iframe 内嵌查看器的实际生效性待实测（已做降级：不生效则仅忽略片段）。
4. **D5 组合式抽取未开始**：`useDocumentTaskFlow` 及 PdfTsMain/OcrRec 两个 caller 迁移**有意未做**——评审要求迁移与 PT5 回归走查同批合入，PT5 无法在本环境执行；当前精读上传流程为第三份内联（约 80 行），待 PT5 可执行时再抽取迁移。
5. 解析串行约束：read 与 ocr 共用 prepareTask 的保守串行 guard，多论文并发解析为有意不做（P0）。

## 遗留观察（未修改，供后续核查）

- `DocumentAssetService.adoptOutput` 重放校验 `relative_path.startsWith(task_id + '-')`：对 md/docx 的 `{taskId}.md` 命名该前缀以 `.` 而非 `-` 结尾，疑似使 OCR「保存失败重试」的重放路径抛错。属预存在行为、未验证、超出本任务范围，未改动；建议单独核查。

## 2026-12-30 运行反馈修复（二）——token 异常误报

- **现象**：version 修复后，真实上传报「api token 异常」类错误（Token 在其它系统可用且实测有效）。
- **定位**：对照官方 SSR 文档全文（mineru.net/apiManage/docs 内容在 HTML 里可直接抓取）+ 真实 Token 全流程探测，确认三处契约偏差：
  1. **PUT 上传携带 `Content-Type: application/octet-stream` → 预签名 URL 返回 403**（官方明示「无须设置 Content-Type」），403 被错误映射成「鉴权失败」→ 即用户看到的 token 异常；
  2. **上传完成后系统自动提交解析，无须调用 `extract/task/batch`**（多调属协议外行为）；
  3. **查询接口为 `GET /extract-results/batch/{batch_id}`**（原实现的 `/extract/task/batch/{id}` 404），响应 `extract_result[]` 含 `state/full_zip_url/err_msg/extract_progress`。
- **修复**：MineruClient 移除 PUT 的 Content-Type、删除提交调用、改用正确的查询端点并利用 `extract_progress` 上报页级进度；新增 `onBatch` 回调让主流程在批次创建后 `markRunning`（修复状态机 prepared 无法领养的次生 bug）；上传失败报「MinerU 文件上传失败（HTTP xxx）」不再误报 token。
- **端到端实测**：申请→上传→自动提交→轮询全链路打通（探测用非法最小 PDF 得到预期 `failed` + err_msg，证明失败路径可用）；tsc EXIT 0、build:renderer EXIT 0。

## 2026-12-30 运行反馈修复（三）——403 根因（offerlieren 参照排查）

- **现象**：修掉 Content-Type 后仍报「MinerU 文件上传失败（HTTP 403）」。
- **定位**（参照 offerlieren 的 `MinerUClientService.java`——它走 OSS URL 直传模式无此环节，无直接可抄代码，但确认了两个流程的分工）：用 Node 复刻应用 axios 请求 + adapter 头捕获，**抓到 axios 把创建批次的 `Authorization: Bearer …` 与 `Content-Type: application/json` 头合并进了预签名 PUT**（axios 默认头继承机制），预签名 URL 的签名校验不容这些头 → 一律 403；原生 `https.request` 不带这些头则 200。
- **修复**：PUT 请求显式传 `headers: { Authorization: null, 'Content-Type': null, Accept: null }` 清空继承头。
- **验证**：修复后同代码路径 PUT 返回 **200**，随后轮询正常进入解析状态机（探测 PDF 非法得到预期 failed；真实论文将走完 pending→running→done）。tsc EXIT 0。

## 2026-12-30 运行反馈修复（四）——进度 UI 不显示

- **现象**：上传后提示「可在左侧查看进度」，但左侧无任何显示。
- **根因**（UI 逻辑缺陷）：进度条原来渲染在历史记录行的循环里，条件是「taskId 匹配且文件名等于记录名」——但解析中的任务**还没有历史记录行**（commitReadHistory 成功才建行），条件永远不成立。
- **修复**（ReadView.vue）：解析中任务渲染为独立条目（虚线框 + 进度条 + 消息 + 取消按钮），置于记录列表顶部；空态判断加 `!parsingTaskId`；取消按钮接 `docCancelling`（cancelling 状态 → shouldCancel 探测 → 停止轮询 → broadcast cancelled）；补「未知任务保护条」（挂载时查 `docUnsettledBizTasks('read')`，unknown/cancelling 任务显示解除保护入口）；i18n 补 `cancel` 键。
- **验证**：tsc EXIT 0、build:renderer EXIT 0。

## 2026-12-30 功能增量——侧边栏双 Tab（精读 / 解析，与 PDF 翻译页同构重构）

- **需求**：与 PDF 翻译页**完全同构**（`PdfTranslateView` + `PdfTsLeftSide` 模式）：侧栏顶部 segment 选项卡 + 选项卡下菜单按钮，主区按菜单切换面板。Tab 命名按用户指定：**「精读」「解析」**。
- **重构**（推翻上一版"Tab 内嵌内容"的错误结构）：
  - 新 `ReadLeftSide.vue`（照抄 PdfTsLeftSide 结构）：segment tabs 两页——精读（我要精读 / 精读记录）、解析（解析记录）。
  - 新 `ReadView.vue`（照抄 PdfTranslateView 结构）：`functionComponents` 映射 + `keep-alive` + `handleSidebarSelect` 切换；主区渲染 `ReadMainPanel` 或 `ReadParsePanel`。
  - 新 `ReadMainPanel.vue`（原上传/警示/保护条/进度/重复提示逻辑，从 ReadView 抽出）：上传卡片 + 解析进度 + 服务警示 + 未确认任务保护条 + 重复解析确认（文案改为「该 PDF 已解析过，重复解析将再次消耗 MinerU 额度」）。
  - 新 `ReadParsePanel.vue`：解析记录数据表格（文件/状态 Tag/时间/失败原因/操作：打开+删除），刷新按钮；成功记录可打开工作台（经 `read-open-workbench` 事件），失败记录点击弹出 lastError。
  - 工作台改为主区替换态（`showWorkbench`）：从任何面板打开，关闭回列表。
- **验证**：tsc EXIT 0、build:renderer EXIT 0。

## 2026-12-30 修复（六）——i18n 键名失配 + 补齐精读记录面板

- **现象**（用户截图反馈）：侧栏显示原始 i18n 键（`reading.leftside.readTab` 等）、Tab 错位溢出、精读记录菜单无内容。
- **根因**：①组件引用 `reading.leftside.*` 但 JSON 命名空间写成 `sider`（tsc 查不出字符串键，键名凭印象未回头对 JSON）；②重构拆分时遗漏了 `readList` 的组件映射（精读记录列表页面丢失）。
- **修复**（先设计后动手，按用户确认方案）：
  - 双语 JSON 键 `sider`→`leftside`（与 `pdfts.leftside` 平行命名，规范：组件引用前缀 = JSON 顶层键）；
  - 新增 `ReadListPanel.vue`（精读记录表格：文件/页数/目标/进度 Tag/最近阅读/操作[续读·删除]，点行开工作台）并接入 ReadView 映射；
  - 补 i18n `list.resume`/`list.colUpdatedAt` 双语；工作台关闭按钮箭头方向修正（‹ 前置）。
- **验证**：tsc EXIT 0、build:renderer EXIT 0。

## 2026-12-31 运行反馈修复（七）——精读记录/解析记录表格「删除」按钮被遮挡

- **现象**（用户截图反馈）：默认窗口尺寸（1080×670，`minWidth: 1080`）下，精读记录表格最右侧「操作」列的「删除」按钮被裁掉右半。
- **根因**（按方案 2 执行前先调研，逐层算账）：
  - 窗口 1080 − 图标栏 55 − main-content padding 40 − 精读侧栏 201 − layout-content padding 32 − 面板 padding 16 ≈ **736px 可用宽度**；
  - 精读记录 6 列固定宽度合计 `220+70+120+100+150+130 = 790px`，**溢出约 50px**；
  - `n-data-table` 未传 `scroll-x`，且 `max-height` 使 tableLayout 固定为 `fixed` → Naive UI 不启用横向滚动，溢出部分被静默裁切；操作列起点 660px、列宽 130px，只露出约 80px，「删除」正好落在裁切线外。
  - **同类波及**：解析记录 `ReadParsePanel` 列宽合计同为 790px，同样缺 `scroll-x`，最右「打开/删除」也会被裁。全站其他表格（TranslateHistory/OcrHistory/两个弹窗）均采用「`scroll-x` + 操作列 `fixed: 'right'`」写法，精读这两个表格漏了。
- **修复（方案 2，用户确认）**：
  - 精读记录 `ReadListPanel.vue`：列宽 文件 190 / 页 56 / 目标 100 / 状态 90 / 最近阅读 150 / 操作 134，合计 **720**；加 `:scroll-x="720"`；操作列 `fixed: 'right'`。
  - 解析记录 `ReadParsePanel.vue`：列宽 文件 170 / 状态 90 / 时间 150 / 失败原因 190 / 操作 130，合计 **730**；加 `:scroll-x="730"`；操作列 `fixed: 'right'`。
  - 效果：默认窗口下总列宽 ≤ 可用宽度，六列完整显示、无横向滚动条；容器更窄时才出横向滚动条且操作列固定右侧始终可见；容器更宽时表格按 `min-width: scrollX + width: 100%` 自动拉伸铺满。
- **验证**：`tsc --noEmit` EXIT 0、`build:renderer` EXIT 0。**未做真实 Electron 窗口截图验收**，待重启应用在默认尺寸下确认。

## 2026-12-30 运行反馈修复（五）——解包 ENOENT

- **现象**：MinerU 云端解析**全链路成功**（用户确认"已经解析完成了"，云端任务 done 并返回结果包），但本地提交阶段报 `ENOENT ...-extract\images\xxx.jpg`。- **根因**：解包写图片时未先创建 `images/` 子目录（`fs.writeFile` 不会自动建父目录），第一张图片写入即失败，整任务转 failed。
- **修复**：`extractReadPackage` 在写图片前 `mkdir(extractDir/images, { recursive: true })`。tsc EXIT 0。
- **说明**：failed 任务不在串行 guard 的拦截列表（guard 只拦 preparing/prepared/running/adopting/cancelling/unknown），重新上传不受影响；MinerU 侧 MD5 无缓存，会重新消耗一次解析额度。
- **好消息**：本次运行证实了 vlm 档全链路（申请→上传→自动提交→轮询→done→下载 zip→落盘）已打通，剩余问题均在本地域内。

