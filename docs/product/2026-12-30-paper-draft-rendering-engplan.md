# 方案 B 工程规划：论文底稿 markdown-it + remark/rehype-katex 渲染管线

> 工程规划 v1.0 · 2026-12-30 · 基于已确认的方案 B（见 `2026-12-30-paper-draft-rendering-plan.md`）  
> 本稿为实施计划，等用户说"开工"再写代码。

## 0. 管线冒烟结论（规划前实测，全部通过）

完整链路 `remark-parse → remark-math → remark-rehype(allowDangerousHtml) → rehype-raw → rehype-katex` 在本仓库依赖树内**真实可跑**：

| 用例 | 结果 |
|---|---|
| 行内 `$L=\alpha x^2$` | ✅ katex 渲染 |
| 块级 `$$\begin{aligned}…$$` | ✅ katex 渲染 |
| HTML `<table>` 直通 | ✅ 原样保留（MinerU 表格刚需） |
| `![fig](images/abc.jpg)` 相对路径 | ✅ 可在渲染前重写为 assetBase |
| **货币 `cost $5 and $10 total`** | ⚠️ 默认误伤（AST 判为 inlineMath "5 and "）→ **解已实测**：`remarkMath({ singleDollarTextMath: false })` 后货币不误伤、`$$`（行内+块级）仍正常渲染 |

**关键配置定稿**：`singleDollarTextMath: false`（关闭单美元定界）。MinerU 输出行内公式既用 `$…$` 也用 `$$…$$`——单美元关闭后，content_list 块渲染路径下 MinerU 的行内公式实际由 **equation 块**承载（已单写 katex），text 块只需处理偶发 `$$…$$` 行内；这与"防货币误伤"正确交换。整篇 md 兜底路径（无 content_list 时）同样受益。

## 1. 架构（Two shapes 已选）

```text
renderer/utils/paperMarkdown.ts（新，纯函数层，无 Vue 依赖）
  renderBlockContent(block, assetBase) → string (HTML)
    ├─ text 块: remark 管线（single$=false, html 直通, img 重写）
    ├─ equation 块: katex.renderToString(text, displayMode) + 错误降级原文
    └─ table/image 块: 维持现有 ReadReader 逻辑（img_path 优先 / table_body HTML）
  renderFullMarkdown(md, assetBase) → string (HTML)   // 无 content_list 兜底
  共用: buildPipeline(assetBase) 内部缓存 unified 实例（每 assetBase 一个）

renderer/components/read/ReadReader.vue（改）
  - 删: text 块的 `{{ block.text }}` 纯文本插值 → v-html 管线输出
  - 删: 自写 renderTex/katex 直调（equation 块走 utils 统一出口，含降级）
  - 保: 块级 div 锚点(id)/页码徽标/划词工具条/compare 视图结构（全部不动）
```

**design-twice 记录**：Shape 2（utils 纯函数 + 组件薄壳）优于 Shape 1（组件内联管线）——纯函数层可独立用 node 冒烟脚本验收（本次冒烟即其雏形），组件只做编排。

## 2. 任务分解（依赖序）

| # | 任务 | 文件 | 规模 | 依赖 |
|---|---|---|---|---|
| T1 | 新建 `paperMarkdown.ts`：管线封装（unified 5 插件 + singleDollarTextMath:false + throwOnError:false + img src 重写 + katex 白名单 sanitize） | `renderer/utils/paperMarkdown.ts`（新） | ~120 行 | — |
| T2 | DOMPurify 配置：ALLOW katex class/MathML 标签（math/mrow/mi/mo/mn/ms/mtext/mspace/mfrac/msqrt/msub/msup/msubsup/munder/mover/munderover/mtable/mtr/mtd/semantics/annotation）+ on* 剥离 | 同 T1 文件 | T1 | |
| T3 | ReadReader 接入：text 块 v-html 管线输出；equation 块走 utils（tex 为空时用 text——当前 bug：`renderTex(block.tex || block.text)` 已对，但无降级）；删本地 renderTex | `ReadReader.vue` | 小改 | T1 |
| T4 | MarkdownView（OCR 页）同源迁移：删 marked+正则管线（货币误伤修复），走 `renderFullMarkdown` | `MarkdownView.vue` | 中改 | T1 |
| T5 | 冒烟验收脚本（node --test 形式或纯脚本）：8 用例——行内/块级/aligned/cases/matrix/货币/HTML 表格/img 路径重写 | `tests/` 或临时脚本 | — | T1-T3 |

## 3. 关键技术决策（已实测背书）

| 决策 | 值 | 证据 |
|---|---|---|
| 单美元定界 | **false** | 实测：关掉后货币不误伤、`$$` 全正常 |
| katex 错误处理 | `throwOnError: false` + 单公式 catch 降级为 `<code>原文</code>` | 管线 A 现行为，保留；实测 katex 6 环境全过 |
| HTML 直通 | remarkRehype `allowDangerousHtml: true` + rehype-raw + **DOMPurify 终审** | MinerU 表格刚需（offerlieren 实证）；DOMPurify 清 script/on*/javascript: |
| 图片 | 管线前正则重写 `](images/` → `](file:///assetBase/images/` | 冒烟：img 路径可重写 |
| ESM interop | `unwrap(fn.default)`（rehype-katex 7/remark-* 均为 ESM-only 包，Vite 下正常，node 冒烟需解包） | 冒烟踩过：不解包报 "empty preset" |
| 依赖 | **零新增**（unified 11/remark-parse/remark-math/remark-rehype/rehype-raw/rehype-katex 7.0.1/katex 0.16.22 全在树内） | 逐一 Test-Path 验证 |

## 4. 风险与边界

| 风险 | 处置 |
|---|---|
| Vite 对 ESM-only 包的 require 互操作 | 前端打包走 import（非 require），冒烟脚本已验证互操作模式；如 Vite 报错则改 dynamic import |
| DOMPurify 白名单漏 katex 标签 | 冒烟脚本对比 sanitize 前后 HTML 长度，白名单不全会掉公式 |
| 旧版 MinerU 无 content_list | renderFullMarkdown 兜底（无锚点但不崩——现行为保留） |
| ReadWorkbench 的 buildContext 仍用 block.text 原文 | 不动（问答上下文要 LaTeX 源码，非 HTML——当前正确） |

## 5. 验收标准

- [ ] T5 冒烟 8 用例全绿（含货币不误伤）
- [ ] 真实论文解析后在底稿视图看到：行内公式渲染、块级 aligned 多行推导渲染、HTML 合并单元格表格、图片显示
- [ ] `cost $5 and $10` 类文本显示为原样文字
- [ ] tsc EXIT 0 + build:renderer EXIT 0
- [ ] OCR 结果查看器（MarkdownView）货币同样不误伤

## 6. 明确不做

- 不改 ReadWorkbench 的问答上下文组装（LaTeX 源码是正确输入，非 HTML）
- 不做整篇渲染替换分块（锚点刚需）
- 不动 offerlieren/bytecub-plugin（零关联）
- 不引入 MathJax（KaTeX 实测全过，体积减半）

## 7. 实施完成记录（2026-12-30）

| 任务 | 状态 | 交付 |
|---|---|---|
| T1 管线封装 | ✅ | 新建 `bytecubpdf/src/renderer/utils/paperMarkdown.ts`：动态 import 惰性初始化（ESM-only 包 default 解包）、singleDollarTextMath:false、allowDangerousHtml+rehype-raw、极简 hast 序列化、img 路径重写、单公式降级 `<code>` |
| T2 sanitize 白名单 | ✅ | ALLOWED_TAGS 含 mathml 全系标签 + katex span 结构；ALLOWED_ATTR 含 mathml 属性；DOMPurify 终审 |
| T3 ReadReader 接入 | ✅ | text/other 块走 `renderBlockText`（v-html），equation 块走 `renderEquationTex`（tex 空→text），块级锚点/页码徽标/划词工具条/compare 全部保留；本地 renderTex/DOMPurify 直调删除 |
| T4 OCR 页同源迁移 | ✅ | `MarkdownView.vue` 删 marked+正则管线（货币误伤源头），改走 `renderFullMarkdown`；XMarkdown 双重渲染一并移除 |
| T5 冒烟验收 | ✅ | 新建 `tests/paper-markdown.smoke.cjs`（node 脚本，依赖经 paths 解析 bytecubpdf/node_modules）：**8/8 PASS**——含货币防误伤、aligned 多行推导、cases/bmatrix、HTML 合并单元格（hast colSpan camelCase，Vue DOM 接受）、img 路径重写 |
| 终验 | ✅ | tsc EXIT 0、build:renderer EXIT 0 |

**实施中发现并解决的问题**：
- `on*/javascript:` 注释写法触发 TS1127（注释里含 `*/` 截断注释）→ 改写注释措辞
- unified 泛型对动态 import unknown 插件收窄困难 → 受控 `as any` 断言（运行时形状已由冒烟验证）
- smoke 脚本依赖解析：根目录 tests/ 下 require 找不到 bytecubpdf/node_modules → `require.resolve(name, { paths })` 指向子目录
- hast 属性 camelCase（colSpan）非原样 colspan → 冒烟断言放宽为正则（Vue/浏览器 DOM 均接受 camelCase）
