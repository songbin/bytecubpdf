# 小书芽「论文精读」工程架构评审报告

> 评审目标（Scope gate 已确认）：`docs/product/2026-12-30-paper-reading-design.md`（产品设计方案 v1.0，方案 B 已拍板）  
> 评审时间：2026-12-30 · 评审人：lead（/plan-eng-review 流程，Windows 降级模式）  
> 本报告只做评审与决策记录，不写任何业务代码；`bytecub-plugin/` 保持只读。

## 评审范围记录

- **Target**：产品设计方案 `docs/product/2026-12-30-paper-reading-design.md`（评审期间已完成 Scope Challenge B 的三项复杂度决策，target 不变）。
- **报告文件**：本文件。
- 证据核对均来自对 `bytecubpdf/src` 与 `bytecub-plugin/`（只读）的实际代码阅读，逐条标注 file:line。

## 复杂度选择器记录（Scope Challenge B，post-answer scope record）

```
feature answers: D1=推迟翻译侧入口到 P1 (answer ref: 用户选择「推迟到 P1」); D2=推迟「译文 PDF」第四视图到 P1 (answer ref: 用户选择「推迟到 P1」)
structure: Smaller (answer ref: 用户选择「Smaller」——ReadView 内部列表⇄工作台切换，工作台 1-2 个组件，阅读设置最小弹层; main 侧仍 MineruClient + biz 扩展 + read IPC + read_history 表)
accepted scope: P0 = /read 独立路由 + 列表/工作台（Smaller 组织）+ 底稿/原文/对照三视图 + 四步闭环 + 带锚点问答 + 精读卡保存/导出；翻译侧入口、译文 PDF 第四视图均推迟 P1
pending remedies: R1-R5（见下）
```

Scope Challenge 结果：**scope reduced per recommendation**（两项功能推迟至 P1 + 结构取 Smaller）。进入 Section 1 前无 pending 复杂度问题。

---

## 1. Architecture review（架构评审）

### 关键流（ASCII）

```text
[精读解析链路 P0]
renderer /read 列表页
  │ n-upload 选择 PDF
  ▼
electronAPI.docStage/verify/prepare (biz='read') ──► DocumentAssetService（biz 类型扩展）
  │                                                      │ stage → staging 副本 → originals 资产
  ▼                                                      ▼
docParse (新 IPC, 白名单) ──► MineruClient（主进程新模块）
  │                              │ 读 ConfigService 文档服务配置（token 不出主进程）
  │                              ▼
  │                        MinerU HTTP API（云端 v4 tasks 或自建）
  │                              │ 结果包 zip：markdown.md + middle_json.json + structured_content.json + images/
  ▼                              ▼
状态机复用: running → cancelling → cancelled/failed/unknown
  │ adopt: 结果包解包 → files/read/{task_id}/（新受信根）→ task_outputs 登记(kind='readpkg')
  ▼
docCommitRead (新 IPC) ──► read_history 主记录 + history_asset_refs + 状态 'succeeded'
  ▼
「进入精读」→ /read 工作台（列表⇄工作台切换，keep-alive）

[精读问答链路 P0]
renderer 工作台右栏（复用 MentionSender/SSE 组件模式）
  │ 选块/选章 → 组装上下文（元信息+当前小节+相关块）+ 引用锚点
  ▼
渲染端 LLM 适配器（CustomOpenAI/CustomOllama，同 MainChatContent 链路）──► 模型平台
  │ 回答含锚点引用 → 引用校验（锚点存在且引文来自该块）→ 展示
  ▼
阶段状态 → IndexedDB(readConfigDB) + 精读卡 → 主进程文件存储 + doc:commit-read 三态
```

### Two shapes（design-twice，新模块 MineruClient + ReadService 触发）

**Shape 1（原设计稿隐含）**：渲染层“直接消费文档服务配置”——沿用现有 8089 直连模式，渲染层发 MinerU HTTP，产物落 renderer 可达目录，历史走 renderer SQLite 直写（`TranslateHistoryManager` 模式）。

**Shape 2（评审推荐）**：MinerU 客户端与解析任务全部在主进程；渲染层只经 `docParse/docCommitRead` 白名单 IPC；产物落主进程受信根，读取走 `docReadRecord`/`docReadText` 有界解析；read_history 表由主进程事务提交（`commitPdfHistory` 同模式）。

**深度论证（选 Shape 2）**：Shape 2 把三件事藏在极小接口后面——(a) token 管理（主进程独占，`ConfigService.ts:68-71` 注释明文 token 从不返回渲染层）；(b) 文件生命周期所有权（领养/改名/删除裁决集中在 `DocumentAssetService`，渲染层拿不到任意 unlink）；(c) 状态机与幂等提交（`inTransaction` + `enqueue` 串行队列）。Shape 1 则要求 token 下发渲染层 + 渲染层自行搬文件 + 双写历史，接口更宽、不变量更少。Shape 2 的公共面只有 2 个新 IPC 通道，隐藏的行为（校验、事务、受信根、取消语义）远多于 Shape 1。

**红线检查（八红旗）**：

1. 浅模块 — 通过：`MineruClient` 接口收窄为 `parse(input) → stream<progress> | result`，不暴露 HTTP 阶段细节。
2. 信息泄漏 — **R2**（见发现）：MinerU 协议字段（`middle_json` schema 等）若在渲染层解析会泄漏存储细节；建议在主进程边界转换为领域类型 `PaperBlock`。
3. 时序分解 — 通过：MineruClient（外部协议）与 DocumentAssetService（资产生命周期）按知识分工，非按执行顺序。
4. 直通方法 — 无。
5. 分裂所有权 — **R1 相关**：若渲染层另存一份精读进度而主进程也存 `read_history`，状态双写；见 R1 方案（单一所有者）。
6. 一事两法 — **R3**：历史写出现两条路径（renderer 直写 SQLite vs 主进程 commit）；应只留主进程 commit 一条。
7. 可导入内部件 — 无新 export 内部件计划；实现时应保持 `services/document/` 内部模块不外泄。
8. 手工同步清单 — **R4**：`Biz` 字面量在 6+ 文件重复（`type Biz`、IPC 校验、preload 类型、referencePolicy、settingsSnapshot、SQL `ext1 IN (...)`）；扩展 'read' 时必须同步改全，漏一处即静默拒绝或漏保护。建议收敛为单一 `BIZ_TYPES` 常量导出 + 派生 SQL。

### 架构发现（按严重度）

**[CRITICAL] (confidence: 9/10) bytecubpdf/src/main/services/document/DocumentAssetService.ts:19 — `type Biz = 'pdf' | 'ocr'` 贯穿 6+ 处，设计稿称“完全复用状态机(biz='read')”实际是跨文件类型扩展。**
证据链：`DocumentIpc.ts:19,32,51`（biz 白名单校验）、`preload/index.ts:81,89,97,118,125`（类型声明）、`referencePolicy.ts:11`、`settingsSnapshot.ts:7`、`DocumentAssetService.ts:1544`（`th.ext1 IN ('pdf','ocr')` 删除引用查询）、`readForRecord` 1068-1145 行按 ext1 硬分支。漏改任一处 → 精读任务无法删除保护、无法解析预览或状态机拒绝。**这是 P0 最被低估的工作量与风险点**。

**[CRITICAL] (confidence: 8/10) bytecubpdf/src/main/services/ConfigService.ts:68-71 — MinerU token 只存主进程、快照永不返回明文，渲染层直连 MinerU 会破坏该不变量。**
`getDocumentServicesSnapshot`（`documentServices.ts:93-103`）只给 `hasApiKey`。设计稿 §5.2/§7 说“精读直接消费该配置”但未指进程边界。渲染层直连（模仿 `OcrRec.vue:810` 直连 8089 的模式）必然要求 token 下发。**MineruClient 必须在主进程**（Shape 2 已定）。附带收益：云端出站 consent（设计稿红线 6）可在主进程统一实施。

**[INFORMATIONAL] (confidence: 7/10) bytecubpdf/src/main/DocumentIpc.ts:209-216 — 受信根清单是手工数组，精读产物目录必须注册进去。**
`trustRoots = [originals, translate, upload, ocrMd, ocrDocx, ocrImage]`；新 `files/read/` 根不加入则 `doc:read-record` 一律按越界返回 missing。同时 `BuildPath`/`dfconstants.ts` 需要新目录键（现状 `translatedir: 'translate'` 等已枚举）。属于必须同步的手工清单（红旗 8 同源）。

**[INFORMATIONAL] (confidence: 6/10) bytecubpdf/src/renderer/components/pdftranslate/PdfViewer.vue:13-17 — 原文“页级定位”机制未验证。**
现状是 `file://` iframe。`#page=N` 片段在 Chromium 内嵌 PDF 查看器中通常可用但**未经本项目验证**，且 `PdfViewer.vue:49-53` 对路径有白名单正则、无片段拼接先例。设计稿 §5.2 承诺“引用点击→切原文视图并提示页码（P0 页级）”——需在实现前做一次性 spike 验证（含中文文件名 encodeURIComponent 路径下片段是否仍生效），未通过则 P0 降级为“切视图+显示页码文案、不自动翻页”。中置信：机制大概率可用，但必须先证。

**[INFORMATIONAL] (confidence: 8/10) bytecubpdf/src/renderer/components/pdftranslate/PdfTsMain.vue:994-997 — 同资产重复解析提示（confirmDuplicates/docDuplicateWarnings）在精读设计稿中缺失。**
资产系统按 md5 去重提示是现有 pdf/ocr 流程标配（`docDuplicateWarnings({assetUid, biz})`）。精读重复导入同一 PDF 应复用同款“已有精读记录，是否续读/新建解析”提示，否则用户重复拖入会得到两条 read_history。属于交互遗漏，补齐成本低。

**生产故障演练（每条新路径一个，含处理）**：

| 新路径 | 现实故障 | 计划处理 | 用户所见 |
|---|---|---|---|
| MinerU 云端解析 | 上传后 token 失效/额度耗尽 → 4xx | MineruClient 结构化错误 → docFailed/unknown 状态 | 明确错误文案+可重试；未确认任务保护条 |
| MinerU 云端解析 | SSE/轮询中断，结果未知 | 复用 `doc:unknown` + release-unsettled（现有语义） | 保护条+“确认服务已停止后解除” |
| 结果包领养 | zip 解包半途崩溃 | adopt 幂等重放（`adoptOutput` 846 行允许 adopting 重放） | 重试保存；`readpkg` 原子目录 |
| 问答 SSE | 模型平台 5xx/断流 | 复用 AbortController+错误气泡（MainChatContent 模式） | 可见错误+可重新提问 |
| 精读卡保存 | 主进程写文件失败 | 三态（saving/saved/failed+重试），冻结快照可重放（ocrSave.ts 模式） | 保存失败可重试，不丢已读状态 |

**分布架构**：无新安装包产物（Electron 应用内功能），构建/发布沿用现有 electron-builder 流程；MinerU 云端 API 为运行时外部依赖（用户自带 token），无 CI/CD 新增。

### Dispositions

- R1（状态所有权双写风险）→ 已并入 CRITICAL#1 与测试节 T-R1 决策，pending 决策 D4。
- R2（协议泄漏到渲染层）→ INFORMATIONAL，accepted-by-design（Shape 2 在主进程转换领域类型），落入实现任务 T2。
- 页级定位未验证 → spike 任务 T6，P0 文案按“未证实不承诺”处理。
- 重复解析提示缺失 → 实现任务 T7。
- Dispositions（本节）：accepted 3（Shape 2 主进程客户端、受信根注册、错误演练沿用）、pending 1（D4 状态所有权）、informational 2。

## 2. Code quality review（代码质量评审）

针对**计划**（尚无精读代码），评估组织结构与共享代码机会：

**[INFORMATIONAL] (confidence: 9/10) 设计稿 §7 称“SQLite 新表 read_history 走 dbtable/ 迁移惯例”。**
现状核对：`SqliteDBInit.ts:126-134` 的非关键表清单（SysDict/LlmPlatforms/LlmModels/TranslateHistory/TranslateTerms/Assistant + `createDocumentAssetTables`）是**手工同步清单**（红旗 8 同源）；`DocumentAssetService.initializeTables()` 158-223 行另建文档资产五表。精读新表有两种落点：a) `dbtable/ReadHistory.ts` 进 secondary 清单；b) 进 `createDocumentAssetTables`（与任务表同事务域）。**建议 b**：read_history 与 translation_tasks/history_asset_refs/task_outputs 强关联（提交在 `commitRead` 事务内一起写），与资产域同生命周期；`dbtable/` 清单是渲染侧业务历史（translate_terms 等），精读主记录归资产域更内聚。主记录进度/目标等纯读态字段仍可 JSON 整读整写（文档式），不为每个进度字段建列（符合数据模型偏好：查询字段才建列——列表页要查 progress 概览，故 progress_step/updated_at 建列）。

**共享代码机会（按 rubric 验证 callers）**：

| 机会 | 验证的两个 caller（file:line） | 结论 |
|---|---|---|
| 上传+资产 staging 流程 | `PdfTsMain.vue:1022-1106`、`OcrRec.vue:693-810` | 两处已各自内联 stage/verify/duplicates/prepare；**第三处复制（精读）会把同一编排复制第三遍**。建议抽 `useDocumentTaskFlow(biz)` 组合式（渲染层，非跨进程）：封装 stage→verify→duplicate 确认→prepare→running 上报→结束上报。预计净省 ~150-200 行（三处各 ~60-80 行编排），并让“未确认任务保护条”三页一致。属 P0 合理抽取（3 个真实 caller）。 |
| 结果卡三态 | `TranslationResultCard.vue:50-73`（保存三态 UI）、OCR `OcrRec.vue:147-158` | 精读解析结果卡可复用同结构与 i18n 键模式；抽取组件或复制模式均可，倾向轻组件复用（`ResultSaveCard` 泛化 kind 字段）。 |
| Markdown 渲染 | `MarkdownView.vue`（KaTeX+DOMPurify+受控读取 90 行） | 精读底稿渲染直接复用该组件栈；底稿需要“分块锚点”是新增能力 → 建议包一层而非改内部。 |
| 历史表格 | `TranslateHistory.vue:144-265`（列渲染模式） | 复制模式而非抽公共表格（列语义差异大，抽取会造 option-heavy helper，违背偏好）。 |

**[INFORMATIONAL] (confidence: 7/10) i18n：设计稿 §8 只提 reading.json，但列表页/工作台/结果卡文案量大。**
`shared/i18n/index.ts:9-39` 是手工 import 清单（又一手工同步点）；新增 `reading.json`（zh/en）两文件 + 两处 import 注册。任务量在设计稿中被低估，但非风险。

**错误处理与边界（计划层面必须覆盖的清单，进入测试节细化）**：非 PDF 文件、超 512MiB（`MAX_INPUT_BYTES`）、MinerU 返回非法 zip/非 JSON、`page_idx` 与 PDF 页数不符、token 为空时启用了官方地址（`apiKeyRequired` 语义已有）、同资产已有进行中精读任务（资产租约互斥——`translation_tasks` 状态 IN 查询已支持）。

### Dispositions

- useDocumentTaskFlow 抽取 → pending 决策 D5（独立选择：抽 vs 三处内联）。
- read_history 表落点（资产域）→ accepted（评审结论，无行为争议），落 T3。
- 结果卡/表格复用方式 → accepted（轻组件复用/模式复制），无独立决策需要。
- i18n 工作量低估 → informational，进任务估算。

## 3. Test review（测试评审）

**测试框架检测**：仓库无 `CLAUDE.md` 测试节；`bytecubpdf/package.json` scripts 无 test 命令；测试文件 grep——根级 `tests/dev-launcher.test.mjs`（Node --test，启动器专用），前端**无测试框架、无组件测试**（AGENTS.md 已明示“当前脚本也没有独立测试或类型检查套件”）。框架状态：**前端无可用测试框架（已知现状）**。

按技能规则：不因评审安装框架；框架选型本身不是本评审的决策（除非用户要求）。因此 P0 测试策略基于现状：**可测层 = 纯函数/组合式逻辑（Node --test 或直接 tsc 类型检查+手工走查）+ 真实 Electron 走查（ui-smoke 路径）**。

### 覆盖图（计划路径 × 现有覆盖）

```text
CODE PATHS（计划新增）                              USER FLOWS
[+] main/services/document/MineruClient              [+] 精读创建
  ├── parse(): token/URL 校验                          ├── [GAP] 拖入非 PDF → 明确拒绝文案
  │   └── [GAP] 错误分类(4xx/5xx/超时/断流)             ├── [GAP] 同资产重复导入 → duplicates 提示
  ├── 结果包下载/校验(zip 结构)                         ├── [GAP] 文档服务未启用 → 警示条+去设置
  │   └── [GAP] 非法 zip/缺 middle_json                 ├── [GAP] [→E2E](browser) 上传→解析→进工作台全链路
  └── Biz→kind 映射                                     └── [GAP] 解析取消 → 保护条
[+] DocumentAssetService biz='read' 扩展             [+] 工作台精读
  ├── adopt readpkg (幂等重放)                          ├── [GAP] 续读不丢状态(keep-alive+IndexedDB)
  │   └── [GAP] 半途崩溃重放                            ├── [GAP] 引用点击→底稿高亮→回原文
  ├── commitReadHistory 事务                            ├── [GAP] 划词→工具条四动作
  │   └── [GAP] 双写不一致(见 R1)                        ├── [GAP] 定位降级页提示文案
  └── 删除: read 引用计入 source 保留裁决                ├── [GAP] 精读卡保存失败→重试
  │   └── [GAP] ext1 IN ('pdf','ocr') 漏 'read'         └── [GAP] 删除精读含底稿/卡的二选一
[+] renderer PaperBlock 转换(主进程→领域类型)          [+] 状态机
  ├── page_idx→PDF页码(0/1-based)                       ├── [GAP] [→E2E](headless) unknown→release 流程
  └── [GAP] 页数不符/锚点缺失降级                        └── [GAP] adopting 重放幂等
[+] renderer 阅读进度/精读卡持久化
  └── [GAP] 冻结快照重放

LLM integration: [GAP] [→EVAL] 引用校验规则(锚点+引文匹配) — 属确定性校验代码，可用单元断言而非模型 eval

COVERAGE: 0/16 paths tested (0%)  |  Code paths: 0/8 (0%)  |  User flows: 0/8 (0%)
QUALITY: 全部 GAP（新功能无现存测试可承继）  |  GAPS: 16 (2 E2E, 0 eval)
```

### 回归规则（IRON RULE）检查

计划对**现有行为的风险点**：

1. **Biz 扩展触碰删除/引用裁决 SQL**（`DocumentAssetService.ts:1544`、`readForRecord`）——现有 pdf/ocr 删除与预览行为必须有回归保障：改 `IN ('pdf','ocr')` → `IN ('pdf','ocr','read')` 后，旧 pdf 历史删除语义不变。现状前端无自动化测试 → 该回归目前只能靠走查（现有测试债务，非本计划引入，但本计划**加码**触碰面）。回归契约：改 Biz 后，pdf 历史删除含 source 保留裁决、ocr 历史预览、unsettled 释放三流程走查通过（ui-smoke + 手工清单）。
2. **trustRoots 数组追加**不改现有根行为，风险低。
3. **FuncSide 加图标**不改现有路由，风险低。

### 测试任务要求（计划须包含，测试计划工件见下）

| # | 测试 | 类型 | 价值卡 |
|---|---|---|---|
| PT1 | Biz 常量收敛后 6 处同步（R4 手工清单→派生）防漏改 | 单元/静态 | protects=6 处 biz 字面量同步; fails_when=只改 type 漏改 SQL; why_new=无任何现存覆盖; seam=none; no_claim=运行时行为（静态断言） |
| PT2 | commitReadHistory 事务：read_history+refs+task 同事务，重复提交幂等返回同 historyId | 单元（可 Node --test 纯逻辑层） | protects=无重复历史行; fails_when=双写或去事务; why_new=新路径; seam=none; no_claim=SQLite 并发崩溃恢复 |
| PT3 | readpkg adopt 幂等重放（半途崩溃后重试只补剩余步骤） | 单元 | protects=重放不重复产物; fails_when=adopt 非幂等; why_new=新 kind; seam=none; no_claim=zip 内容正确性（mock 包） |
| PT4 | page_idx→页码转换+锚点降级（页数不符/缺锚点） | 单元（纯函数） | protects=引用不显示假页码; fails_when=越界 page_idx 直接展示; why_new=新转换; seam=none; no_claim=MinerU 输出质量（fixture 替身） |
| PT5 | pdf/ocr 删除与预览回归走查（Biz 改动后） | E2E 走查（browser，ui-smoke 扩展） | protects=现有功能不回归; fails_when=ext1 SQL 漏改; why_new=触碰共享 SQL; seam=none; no_claim=全覆盖（清单式） |
| PT6 | 上传→解析→工作台→保存卡全链路 | E2E 走查（browser） | protects=主用户流; fails_when=任何链路断裂; why_new=新功能; seam=none; no_claim=模型回答质量（真实模型走查一次） |
| PT7 | iframe `#page=N` 页级定位 spike | 一次性验证（非测试） | protects=设计承诺可实现; fails_when=片段不生效→降级文案; why_new=机制未证; seam=none; no_claim=跨平台一致性（本机验证） |

### 测试计划工件（Test Plan Artifact，保存至本报告内）

```markdown
# Test Plan
Generated by /plan-eng-review on 2026-12-30
Branch: master (local-only repo)

## Affected Pages/Routes
- /read（新路由）— 精读列表、上传解析、工作台全链路
- /pdf 翻译历史（回归）— Biz 扩展后删除/预览/释放不回归

## Key Interactions to Verify
- 拖入 PDF → stage/verify → duplicates 提示 → 解析（进度/取消）→ 结果卡三态 → 进入工作台
- 工作台：底稿/原文/对照切换、划词工具条、引用点击定位、四步推进、精读卡保存/导出
- 续读：列表 ⇄ 工作台往返 + 重启应用后状态恢复
- 未确认任务：解析中断 → 保护条 → 解除

## Edge Cases
- 非 PDF / >512MiB / MinerU 4xx(token/额度) / 非法结果包 / page_idx 越界 / 同资产已有精读
- Value: protects=每条边界有明确文案与状态; fails_when=静默失败或假页码; why_new=全新路径; seam=none; no_claim=MinerU 服务质量

## Critical Paths
- 上传→解析→commit→工作台（PT6）
  Value: protects=主流程可完成; fails_when=任一环节断裂; why_new=无既有覆盖; seam=none; no_claim=模型输出质量
- Biz 扩展不破坏 pdf/ocr（PT5）
  Value: protects=既有用户零回归; fails_when=SQL/白名单漏改; why_new=触碰共享代码; seam=none; no_claim=清单外路径

## Tests to Retire
- none

## Pending Decisions
- D4（状态所有权）、D5（抽取 useDocumentTaskFlow）
```

### Dispositions

- 7 项测试要求（PT1-PT7）→ accepted 作为计划要求（评审产出，写入任务）。
- 回归契约（Biz 改动后 pdf/ocr 走查）→ accepted（IRON RULE：触碰即要求，已并入 PT5）。
- 框架问题 → 无需决策（现状无框架，不因评审引入；P0 验证靠走查+纯函数断言，与 AGENTS.md 验证边界一致）。

## 4. Performance review（性能评审）

**[INFORMATIONAL] (confidence: 8/10) MinerU 结果包体积与解析阻塞。**
middle_json + structured_content + images（论文含图时可达数十 MB，扫描件切图为 WebP）。主进程解包/转换应避免在 IPC 同步句柄内做全量解析——`doc:parse` 应返回任务句柄、转换在 `MineruClient` 异步流内完成（与现有 SSE 模式一致）。渲染层首次进工作台才做 `PaperBlock` 转换（分页惰性），避免一次性渲染数百块。规模：典型论文 8-40 页、200-800 块——前端渲染需虚拟滚动或按页分块渲染（`n-data-table` 已用 virtual-scroll 先例，`TranslateHistory.vue:100`）。

**[INFORMATIONAL] (confidence: 7/10) 问答上下文组装。**
设计稿 §5.3/上下文策略（当前小节+相关块）本身是性能保护；实现红线：不做“全文拼接”（`MessageConvert.ts:96-113` 的模式正是反面教材——全部文件内容拼 prompt）。单次问答上下文目标 < 30K tokens（当前小节 ~3-8K + 元信息），超限时截断并提示。N+1 风险：底稿按页查询应一次批量取块，不要逐块 IPC。

**[INFORMATIONAL] (confidence: 6/10) keep-alive 内存。**
工作台 keep-alive（设计稿 §3.2）持有完整工作台状态+底稿数据；多论文同时打开（keep-alive include 列表）会叠加。P0 单工作台实例（列表⇄工作台切换只有一个实例）可控；P1 多开再议。中置信：Electron 渲染进程内存充裕，但扫描件大图需注意 `URL.createObjectURL` 回收（`MainChatContent.vue:146` 有泄漏先例模式——chat 附件用后未 revoke 的路径存在）。

### Dispositions

- 结果包异步处理+惰性转换+虚拟滚动 → accepted（写入任务 T2/T4 约束）。
- 上下文上限 → accepted（红线并入问答实现）。
- keep-alive 内存 → informational（P0 单实例可控，标注 P1 复查点）。

---

## NOT in scope（本评审明确推迟项）

- 翻译侧入口（翻译历史行+结果卡「开始精读」）→ D1 推迟 P1：联动验收后置，P0 聚焦解析链路风险。
- 「译文 PDF」第四视图 → D2 推迟 P1：依赖翻译产物存在，非闭环必需。
- 块级 bbox 高亮（P0 只做页级）→ 调研稿已定，待 12 篇验证。
- 多篇对比/复习/精读卡库 → P2（设计稿 §9）。
- 段落级翻译对齐 → P1+（设计稿 §6.5）。
- bytecub-plugin 后端改动 → 无授权，未评审改动方案（只确认了 8089 契约现状：翻译/OCR 均渲染层直连，精读不走 8089）。

## What already exists（可复用既有件）

- 文档资产状态机全套（stage/verify/prepare/running/cancelling/unknown/release/adopt/commit/删除裁决）：`DocumentAssetService.ts` 2063 行，精读 biz 扩展即接入（需同步 6 处）。
- 受控读取（`doc:read-record`/`doc:read-text` 有界解析）：精读底稿/原文读取直接复用模式，新增 read 根注册。
- `MarkdownView`（KaTeX+DOMPurify+受控读取）、`PdfPreviewModal`、`PdfViewer`（iframe）：中栏三视图的现成件。
- 聊天 SSE 组件栈（BubbleList/MentionSender/思考开关/取消）：右栏助教直接复用。
- 文档服务配置（MinerU enabled/baseUrl/token，主进程独占 token）：MineruClient 的现成配置源。
- ocrSave 冻结快照重放模式：精读卡保存失败重试的样板。
- ui-smoke 截图验收（memory/ui-smoke.md）：PT5/PT6 走查载体。
- 不重建：翻译引擎（「翻译整篇」直接复用现有任务流）、术语库（P1 挂接）、更新器。

## Failure modes 汇总

见架构节表格；**critical gap 计数：0**（每条新路径都有错误处理方案与用户可见文案计划；唯一未证实项是 iframe 页级定位，已通过 PT7 spike+降级文案闭环，不构成“无处理+无测试+静默”三连缺失）。

## Worktree parallelization strategy

| Step | Modules touched | Depends on |
|---|---|---|
| S1 主进程：Biz 扩展 + read_history 表 + commit/adopt/read IPC | `main/services/document/`、`main/DocumentIpc.ts`、`preload` | — |
| S2 主进程：MineruClient（HTTP/结果包/错误分类） | `main/services/document/`（新文件） | S1（biz/kind 就位） |
| S3 渲染层：/read 路由 + 列表页 + 上传编排 | `renderer/views`、`router`、`FuncSide/Home` | S1（IPC 可调） |
| S4 渲染层：工作台（底稿/原文/对照 + 四步 + 助教） | `renderer/components/read/` | S3（路由/列表就位）+ S2（真实解析联调） |
| S5 精读卡持久化 + 导出 | `renderer` + 复用 S1 commit | S4 |
| S6 走查与回归（PT5/PT6/PT7） | — | S1-S5 |

Sequential implementation（S1→S2→S3 可部分并行：S3 依赖 S1 的 IPC 契约即可 mock 推进；S4 依赖 S2 联调；总体 2 条弱并行 lane，主轴串行）。规模不大，worktree 并行收益有限，默认顺序执行。

## Implementation Tasks

```markdown
## Implementation Tasks
Synthesized from this review's findings. Each task derives from a specific
finding above. Run with Claude Code or Codex; checkbox as you ship.

- [ ] **T1 (P1, human: ~6h / CC: ~40min)** — main/services/document — Biz 常量收敛与 'read' 扩展
  - Surfaced by: Architecture CRITICAL#1（Biz 6 处贯穿）
  - Files: DocumentAssetService.ts、DocumentIpc.ts、preload/index.ts、referencePolicy.ts、settingsSnapshot.ts、renderer/types/global.d.ts
  - Verify: PT1 静态断言 + PT5 走查（pdf/ocr 删除/预览/释放不回归）
- [ ] **T2 (P1, human: ~16h / CC: ~2h)** — main/services/document — MineruClient 主进程模块
  - Surfaced by: Architecture CRITICAL#2（token 不出主进程）+ Shape 2
  - Files: 新 main/services/document/MineruClient.ts、BuildPath/dfconstants（read 目录）、DocumentIpc.ts（doc:parse 新通道+白名单）
  - Verify: PT7 相关（结果包校验）+ 错误分类单测 + 走查 4xx/断流
- [ ] **T3 (P1, human: ~4h / CC: ~30min)** — main — read_history 表 + commitRead/adopt readpkg
  - Surfaced by: Code Quality（表落点资产域）+ Test PT2/PT3
  - Files: DocumentAssetService.ts（createDocumentAssetTables + commit/adopt 扩展）
  - Verify: PT2/PT3 幂等单测
- [ ] **T4 (P1, human: ~24h / CC: ~3h)** — renderer — /read 路由 + 列表 + 工作台（Smaller 组织）
  - Surfaced by: 结构决策 Smaller + Architecture R2（主进程领域类型转换）
  - Files: views/ReadView.vue、components/read/*（2-3 个组件）、router、FuncSide/Home、i18n reading.json
  - Verify: PT6 全链路走查 + 惰性渲染/虚拟滚动约束
- [ ] **T5 (P2, human: ~6h / CC: ~45min)** — renderer — 精读卡持久化 + 导出
  - Surfaced by: 设计稿 §5.3/§7（三态+冻结快照）
  - Files: components/read/、复用 ocrSave 模式
  - Verify: 保存失败→重试走查
- [ ] **T6 (P2, human: ~1h / CC: ~10min)** — spike — iframe #page=N 页级定位验证
  - Surfaced by: Architecture（页级定位未证实）
  - Verify: 本机 PDF 打开+片段定位；失败则 T4 降级文案
- [ ] **T7 (P2, human: ~1h / CC: ~10min)** — renderer — 精读重复解析提示
  - Surfaced by: Architecture（duplicates 缺失）
  - Files: 列表页接入 docDuplicateWarnings
  - Verify: 同资产二次导入提示
```

（P1 = blocks ship；P2 = should land same branch。估算假设：CC 效率按 feature ~30x、spike ~3x 类型比例。）

## Unresolved decisions（可能回头咬人的未决项）

- 无。D4（状态所有权=主进程 read_history 单写）、D5（抽取 useDocumentTaskFlow）均已于 2026-12-30 按推荐拍板，见 Decision ledger。

## Decision ledger

### R1: 精读状态所有权（渲染层 vs 主进程）
Finding: CRITICAL#1 衍生（confidence 8/10, DocumentAssetService.ts:19 + 设计稿 §7）
Plan baseline: 设计稿 §7——阶段状态 IndexedDB（渲染层）+ read_history 主进程主记录（进度/目标列）→ 隐含双写
Runtime evidence: 现有 OCR 配置用 IndexedDB（OcrRecIndexDb），翻译历史 renderer 直写 SQLite（TranslateHistoryManager）与主进程 commitPdfHistory **并存**（`PdfTranslationResult.ts:83-118` saver 可替换说明两路径已并存过）——两写不一致风险在翻译保存失败重试场景已被 saver 注释承认
Comparison grid:

| 选择 | 当前（设计稿） | A 单写渲染层 IndexedDB | B 单写主进程 read_history |
|---|---|---|---|
| 进度/目标读写 | 双写 | 渲染层唯一 | 主进程唯一 |
| 列表页进度列 | 查 SQLite | 查 IndexedDB（跨进程 IPC） | 查 SQLite（同库） |
| 提交时机 | 阶段切换双写 | 本地即时，批量同步可选 | IPC 每次 |
| 不一致风险 | 有（R1） | 无 | 无 |

Question D4:
**D4 — 精读进度/目标状态的所有权放哪一层？**
Project: 小书芽 论文精读 P0
ELI10: 你读到第 3 节、目标选了「能讲清楚」，这些状态存谁那？存渲染层（浏览器那侧）或主进程（Node 那侧）。存错层会导致列表页进度和实际进度对不上。
Stakes if we pick wrong: 双写不同步 → 列表显示「无卡」但卡已保存；单写选错侧 → 每次翻页都跨进程或列表查询绕远。
Recommendation: B（主进程单写），因为 read_history 与资产/任务表同库同事务域，列表页进度列直接 SQL 查询；渲染层只持易失 UI 态（滚动位置等不入库）。
Pros / cons:
A) 渲染层 IndexedDB 单写
  ✅ 本地即时、无 IPC 延迟；沿用 OcrRecIndexDb 熟模式
  ❌ 列表页进度要跨进程查询或批量同步；与资产域表割裂
B) 主进程 read_history 单写（推荐）
  ✅ 同库事务、列表进度直查、删除联动一致
  ❌ 阶段每次推进需 IPC；高频写入需节流策略
Net: 事务一致性与列表查询的确定性，胜过每次推进一条 IPC 的成本（可节流批量）。
Header: 精读状态所有权
Options:
A) 渲染层 IndexedDB 单写
（描述同上）
B) 主进程 read_history 单写
（描述同上）

State: approved
Actual answer: B（主进程 read_history 单写）——answer ref: 用户 2026-12-30「按推荐」（推荐项为 B）
Accepted scope: 精读进度/目标/四步状态/精读卡元数据唯一落主进程 read_history（与资产/任务表同库同事务域）；渲染层只持易失 UI 态（滚动位置、当前视图标签等不入库）；高频进度推进做节流批量 IPC（阶段切换必写，页内滚动不写）；列表页进度列直接 SQL 查询。设计稿 §7「IndexedDB 阶段状态持久化」据此修订：易失 UI 态仅内存/会话级，不再为精读新建 IndexedDB 状态库。
History: 无

### R5: 上传编排组合式抽取（useDocumentTaskFlow）
Finding: Code Quality 共享机会表（confidence 8/10, PdfTsMain.vue:1022-1106 + OcrRec.vue:693-810 双 caller 已验证）
Plan baseline: 设计稿未提抽取；精读将是第三处内联
Runtime evidence: 两处 caller 均为真实 authored 源码；编排结构高度相似（stage→verify→duplicates→prepare→running→结束上报）
Comparison grid:

| 选择 | 当前 | A 抽取组合式 | B 精读内联第三份 |
|---|---|---|---|
| 三页行为一致性 | 各自维护 | 统一 | 精读独立漂移 |
| 未确认任务保护条 | 两处内联 | 一处实现 | 第三处复制 |
| 代码量 | — | 净省约 150-200 行 | 增 ~70 行 |
| 改动半径 | — | 触碰 pdf/ocr 两稳定页 | 只加精读 |

Question D5:
**D5 — 上传→任务编排是否抽成共享组合式（useDocumentTaskFlow）？**
Project: 小书芽 论文精读 P0
ELI10: 现在翻译页和 OCR 页各写了一遍“选文件→登记→防重复→开跑→上报状态”的流程。精读是第三个要用同样流程的页面。抽成公共函数三页共用，还是精读自己再抄一份？
Stakes: 抽取要动两个已稳定页面（有回归面）；不抽则同样逻辑第三份拷贝，以后改一处漏两处。
Recommendation: A（抽取），因为已有 2 个真实 caller + 精读第 3 个，3 caller 满足共享门槛；且保护条行为统一是用户可感知的一致性收益。
Pros / cons:
A) 抽取 useDocumentTaskFlow（推荐）
  ✅ 三页一致、净省 ~150-200 行；保护条一处实现
  ❌ 触碰 pdf/ocr 稳定页面，需 PT5 回归走查护航
B) 精读内联第三份
  ✅ 不碰现有页面，P0 面积最小
  ❌ 第三份拷贝；后续维护漏改风险
Net: 3 个真实 caller 的共享收益明确，回归走查本来就要做（PT5）。
Header: 上传编排抽取
Options:
A) 抽取 useDocumentTaskFlow（推荐）
（描述同上）
B) 精读内联第三份
（描述同上）

State: approved
Actual answer: A（抽取 useDocumentTaskFlow）——answer ref: 用户 2026-12-30「按推荐」（推荐项为 A）
Accepted scope: 新建渲染层共享组合式 useDocumentTaskFlow(biz)（封装 stage→verify→duplicate 确认→prepare→running 上报→结束上报，含未确认任务保护条交互）；三个 caller（PdfTsMain、OcrRec、精读列表页）迁移到该组合式；迁移与 PT5 回归走查（pdf/ocr 两页不回归）同批完成方可合入。净省约 150-200 行；保护条行为一处实现。
History: 无

## Completion summary

- Step 0: Scope Challenge — scope reduced per recommendation（D1、D2 推迟 P1；结构取 Smaller）
- Reality rows: 7/7 tier-1 行人工执行（gstack-plan-reality 脚本在 Windows 不可用，逐行以代码证据核对：premise-table=设计稿前提已由用户确认；already-done=无重复实现（grep MinerU 主进程零命中）；surface-check=MinerU API/输出格式来自官方文档已核对；binding-decisions=B 方案+五前提已拍板未推翻；numbers=任务估算已标注假设；deferred-asks=D1/D2/P1 项已显式列出；pr-count=1 个合入单元无拆分）——PLAN_REALITY: pass（人工降级执行）
- Architecture Review: 5 issues found（2 CRITICAL、3 INFORMATIONAL）
- Code Quality Review: 3 issues found（含表落点/共享机会/i18n）
- Test Review: diagram produced, 16 gaps identified（7 项测试要求 PT1-PT7）
- Performance Review: 3 issues found
- NOT in scope: written
- What already exists: written
- TODOS.md updates: 0 items（无新 TODO 需求；两项 P1 裁剪已在 NOT in scope 记录，用户已拍板）
- Failure modes: 0 critical gaps flagged
- Unresolved decisions: 0 in this review（D4、D5 已按推荐拍板）
- Outside voice: 未运行（Codex CLI 在本机不可用；按降级规则记录 outside coverage 缺失，非阻塞）
- Parallelization: 2 弱并行 lane，主轴串行（S1→S2 / S3 mock 推进）
- Lake Score: 3/3（D1/D2/D3 均选了推荐项）

## GSTACK REVIEW REPORT

| Review | Trigger | Why | Runs | Status | Findings |
|--------|---------|-----|------|--------|----------|
| CEO Review | /office-hours（内联完成） | Scope & strategy | 1 | CLEAR（设计定稿+决策齐备） | 方案 B 拍板、五前提确认 |
| Outside Review | codex-plan-review | Independent 2nd opinion | 0 | UNAVAILABLE（Windows 无 Codex CLI） | — |
| Eng Review | /plan-eng-review | Architecture & tests (required) | 1 | CLEAR (PLAN) | 11 issues, 0 critical gaps |

- **OUTSIDE COVERAGE:** provider codex, phase plan-review, unavailable（本机无 Codex CLI；按降级规则记缺失，非阻塞）
- **VERDICT:** ENG REVIEW CLEARED — 全部决策已拍板（D4 主进程单写、D5 抽取组合式），可进入实现计划编写；在用户明确授权前仍不写业务代码

NO UNRESOLVED DECISIONS
