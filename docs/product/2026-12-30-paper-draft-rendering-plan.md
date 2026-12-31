# 论文精读底稿渲染方案（Markdown + 大量公式）

> 调研稿 v1.0 · 2026-12-30 · 只调研不写代码，等用户确认后实施  
> 背景：精读底稿是 MinerU 解析的 `full.md`——学术论文，含大量 LaTeX 公式（行内 + 块级 amsmath 环境）、HTML 表格（GFM 管道表格表达不了合并单元格）、`images/` 相对路径图片。

## 一、现状盘点（逐项实测验证）

### 现有渲染管线（两条）

| 管线 | 位置 | 现状 |
|---|---|---|
| **A. OCR 结果查看器** | `MarkdownView.vue` | `marked.parse(gfm)` → **正则替换** `$$…$$`/`$…$` 为 katex HTML → DOMPurify → `XMarkdown` 组件二次渲染 |
| **B. 精读底稿（我实现的）** | `ReadReader.vue` | content_list 分块：text 块纯文本 `{{ }}`，equation 块单独 `katex.renderToString(tex)`，table 块 `table_body` HTML 直插 |

### 实测发现的问题（全部有证据）

| # | 问题 | 证据 | 严重度 |
|---|---|---|---|
| 1 | **text 块里的行内公式不渲染** | ReadReader 的 text 块用 `{{ block.text }}` 纯文本插值——MinerU 的 content_list 把行内公式嵌在文本块里（`$…$`），全显示为美元符号原文 | 🔴 |
| 2 | **货币符号误伤（管线 A）** | 实测：`cost $5 and $10 total` 被 `$…$` 正则命中，"5 and " 渲染成了公式 | 🔴 |
| 3 | **`\( \)` `\[…\]` 定界符不渲染（管线 A）** | 实测：marked 先把 `\(` 转义成了字面 `(`，$-正则永远匹配不到 | 🟡（MinerU vlm 输出主要用 `$$`，但不可依赖） |
| 4 | **XMarkdown 双重渲染浪费** | 管线 A 先用 marked+正则产 HTML，再交给 XMarkdown（内部 markdown-it-async）再解析一遍 HTML——既慢又有二次转义风险 | 🟡 |
| 5 | **equation 块缺 `tex` 字段时兜底混乱** | content_list 的 equation 块：`text` 是 LaTeX 源码、`tex`（老版本字段）可能为空 | 🟡 |

### 关键能力验证（好消息）

**KaTeX 0.16.22（已在依赖树）实测全部通过**：

| 环境 | 结果 |
|---|---|
| 行内 `E=mc^2` | ✅ OK |
| `\begin{aligned} a &= b \\ c &= d \end{aligned}` | ✅ OK（2442 bytes） |
| `\begin{cases}` | ✅ OK |
| `\begin{bmatrix}` | ✅ OK |
| `\mathbf{L}_{\mathcal{S}}`（粗体+花体下标） | ✅ OK |
| `\begin{subarray}` | ✅ OK |

**结论：KaTeX 引擎本身完全够用，问题全在「定界符识别与渲染编排」层。**

### offerlieren 参照（另一系统怎么做的）

- **PC 官网**：`md-editor-v3` 的 `MdPreview`（内部 markdown-it），`html:false` 防存储型 XSS——但它消费的是**简历/报告**（用户可控文本），**没有公式**。
- **小程序**：手写 `md.js`——markdown-it 14.1.0 + `html:true`（注释明确写了：**MinerU 表格是 HTML `<table>`，GFM 管道表格表达不了合并单元格，关掉会整体转义成裸标签文本**）+ 手写 sanitize + inline style 注入。
- **关键启示**：offerlieren 已踩过「MinerU 表格必须是 html:true」这个坑，方案可信；但它没有公式需求，公式层需要我们自己补。

## 二、方案对比（三个候选）

### 方案 A：修旧管线（marked + 正则修补）❌ 不推荐

把 ReadReader 的 text 块也套用 MarkdownView 的正则替换。
- ✅ 改动最小
- ❌ 货币误伤无解（正则无法区分 `$5` 和 `$x^2$`）
- ❌ `\( \)` 定界符在 marked 转义后已死，救不回来
- ❌ 双重渲染浪费保留
- **结论：正则做公式定界是所有问题之源，这条路修不干净。**

### 方案 B：markdown-it + remark-math/rehype-katex 管线 ✅ 推荐

**统一一条管线**：`markdown-it(html:true, GFM)` 解析 → **AST 层**处理（remark-math 数学定界 / 图片路径重写 / 表格直通）→ rehype-katex 渲染公式 → DOMPurify → v-html 输出。

- ✅ **AST 层定界，无正则误伤**：`$5` 是文本节点不是 math 节点；`\( \)` 由 remark-math 识别
- ✅ `html:true` 让 MinerU 的 HTML 表格直通（offerlieren 验证过的决策）
- ✅ 单次渲染，无双重解析
- ✅ 依赖全部就位：markdown-it 14.1.0 ✅（树内）、rehype-katex 7.0.1 ✅（树内）、remark-math ✅（树内）、katex 0.16.22 ✅（树内）——**零新增依赖**
- ✅ 与 ReadReader 的分块结构兼容：每块的 text 仍然可以走这条管线（块级锚点、页码徽标、划词工具条全部保留）
- ❌ 需要把 content_list 分块数据「拼回带定界符的 markdown 片段」或改用整篇 md 渲染 + 块级锚点注入（见下文实施细节）
- ❌ rehype-katex 走 unified 生态，链路比 marked 长，包体稍增（但都在树内）

### 方案 C：换 XMarkdown 自带管线 ❌ 不推荐

直接用 vue-element-plus-x 的 XMarkdown 渲染整篇 full.md（它已依赖 markdown-it-async + rehype-katex）。
- ✅ 零代码量，聊天页在用
- ❌ **锚点丢失**：XMarkdown 整篇渲染，content_list 的块索引/页码锚点/划词工具条全部失效——精读的核心交互（引用跳转、划词解释）没了
- ❌ 图片相对路径需要 XMarkdown 内部钩子，不可控
- **结论：聊天场景可用，精读场景锚点刚需，不可用。**

## 三、定稿方案（B）详细设计

### 3.1 渲染管线

```text
content_list 块数组（现有）
  │ 每块分类处理
  ├─ text 块: markdown-it.parse → 行内 token 流
  │    ├─ math_inline token（$…$）→ katex inline
  │    ├─ 普通 token → 文本
  │    └─ 内嵌 HTML 表格 → 直通（html:true）
  ├─ equation 块: katex.renderToString(text, displayMode:true)
  │    └─ text 即 LaTeX 源（tex 字段为空时的正确兜底）
  ├─ table 块: img_path 优先（MinerU vlm 档输出表格图片）
  │    └─ 无图时 table_body HTML 直通
  └─ image 块: <img src=assetBase+img_path>（现有逻辑）
  → 全部输出过 DOMPurify（KaTeX 白名单 class 保留）
  → v-html 渲染，块级 div 保留锚点 id / data-page
```

### 3.2 关键决策点

| 决策 | 选择 | 理由 |
|---|---|---|
| markdown 引擎 | **markdown-it 14.1.0**（树内） | offerlieren 同版本踩过坑；marked 的转义行为已实测坑（`\( \)` 被吃） |
| 公式渲染 | **rehype-katex 7.0.1**（树内） | AST 层定界，无正则误伤；内部就是 katex 0.16（实测全环境通过） |
| 原始 HTML | **html:true + DOMPurify** | MinerU 表格是 HTML table（offerlieren 实证）；DOMPurify 清 script/on*/javascript: |
| 货币防误伤 | remark-math 的 AST 判定 | `$5` 前后无配对定界即文本节点（AST 层天然区分） |
| DOMPurify 配置 | **允许 KaTeX class**（`katex*`）+ MathML 标签 | 现有管线 A 也在 sanitize 后保留 katex，口径一致 |
| 错误兜底 | katex `throwOnError:false` + 解析异常时原文降级 | 单个公式失败不毁整篇（管线 A 现行为，保留） |
| 图片路径 | 主进程 IPC 已给 `assetBase`（file:// 受信目录） | 现有逻辑不变 |

### 3.3 分块结构与整篇渲染的取舍

**保留分块**（content_list 块级渲染），不做整篇渲染：
- 锚点（`blk-{index}`）、页码徽标、划词工具条、逐块翻译——精读核心交互全部依赖块级 DOM
- 对照视图逐块「译」按钮也依赖块结构
- text 块内部用 markdown-it 渲染（行内公式+粗体+链接+内嵌 HTML），块外壳保持现有结构

### 3.4 依赖清单（零新增）

| 包 | 版本 | 状态 |
|---|---|---|
| markdown-it | 14.1.0 | ✅ 树内已有（vue-element-plus-x 依赖） |
| remark-math | (树内) | ✅ 树内已有 |
| rehype-katex | 7.0.1 | ✅ 树内已有 |
| katex | 0.16.22 | ✅ 树内已有（package.json 已声明） |

### 3.5 风险与边界

| 风险 | 处置 |
|---|---|
| rehype-katex 链路复杂度（unified 生态） | 若集成不顺，降级为：markdown-it + 自写 inline 规则（rule 而非正则——token 层吃 `$…$` 定界，同样无货币误伤） |
| 极长公式性能（200+ 块论文） | 块级渲染天然分批；katex renderToString 单公式 <1ms（实测），整篇无压力 |
| MinerU 旧版无 content_list | 现有兜底：整篇 md 走同管线渲染（失去锚点但不崩） |
| DOMPurify 误杀 katex class | 配置 `ALLOW_TAGS`/`ALLOW_ATTR` 白名单含 math/ml 系标签与 katex class |

## 四、实施清单（确认后执行）

| # | 任务 | 文件 | 量级 |
|---|---|---|---|
| 1 | 新建 `renderPaperMarkdown` 工具（markdown-it + remark-math/rehype-katex + DOMPurify 封装，单测友好纯函数） | `renderer/utils/paperMarkdown.ts`（新） | ~150 行 |
| 2 | ReadReader text 块改走管线（`{{ text }}` → v-html 管线输出） | `ReadReader.vue` | 小改 |
| 3 | equation 块兜底修正（tex 为空用 text） | `ReadReader.vue` | 一行 |
| 4 | MarkdownView（OCR 查看器）同步迁移，消除货币误伤 | `MarkdownView.vue` | 中改（独立，可后置） |
| 5 | 极端公式样本走查（aligned/cases/matrix/花体/货币混排） | 手动验收 | — |

**任务 1-3 是精读底稿的刚需；任务 4 是顺手修 OCR 页的老问题（货币误伤同源），建议同批但可拆。**

---

### 附：调研实测记录

- KaTeX 环境测试：本机 node 直接调用 `katex.renderToString`，6 组环境全部 OK（见上文表格）
- 货币误伤复现：`marked.parse('cost $5 and $10 total')` + `$…$` 正则 → "5 and " 变公式
- `\( \)` 死因：`marked.parse('value \\(E=mc^2\\)')` → 输出 `value (E=mc^2)`（反斜杠被转义吃掉）
- 依赖树核查：markdown-it/rehype-katex/remark-math/katex 四包均已在 `node_modules`（vue-element-plus-x 传递依赖 + 已声明）
- offerlieren 参照：PC 用 md-editor-v3（html:false，无公式）；小程序手写 markdown-it + html:true（注释明确说明 MinerU 表格必须 html:true）
