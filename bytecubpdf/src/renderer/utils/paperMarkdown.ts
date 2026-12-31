/**
 * 论文底稿 Markdown 渲染管线（方案 B，规划见 docs/product/2026-12-30-paper-draft-rendering-engplan.md）。
 *
 * 纯函数层：无 Vue 依赖，可独立用 node 冒烟脚本验收。
 * 链路：remark-parse → remark-math(single$=false) → remark-rehype(allowDangerousHtml)
 *       → rehype-raw → rehype-katex(throwOnError:false) → 极简 hast 序列化 → DOMPurify
 *
 * 关键决策（全部实测背书，见规划文档）：
 * - singleDollarTextMath:false：关掉单美元定界，防货币误伤（$5 and $10 不再判为公式）；
 *   $$（行内+块级）仍正常渲染。
 * - remark-rehype allowDangerousHtml + rehype-raw：MinerU 表格是 HTML <table>（GFM
 *   管道表格表达不了合并单元格），必须直通；最终由 DOMPurify 清洗。
 * - katex throwOnError:false：单个公式失败不毁整篇；解析仍可能抛错的场景在调用处 catch。
 * - rehype-katex 7 等包为 ESM-only：Vite 前端用 import 正常；本文件用动态 import 惰性
 *   初始化管线（首次调用后缓存），避免 CJS 互操作问题。
 */
import DOMPurify from 'dompurify'

/** KaTeX/DOMPurify 白名单：保留公式输出所需标签与 class，剥离 script、on* 事件属性与 javascript: 链接。 */
const KATEX_ALLOWED_TAGS = [
  // mathml
  'math', 'semantics', 'annotation', 'mrow', 'mi', 'mo', 'mn', 'ms', 'mtext', 'mspace',
  'mfrac', 'msqrt', 'msub', 'msup', 'msubsup', 'munder', 'mover', 'munderover',
  'mtable', 'mtr', 'mtd', 'mstyle', 'mpadded', 'mphantom', 'mroot', 'msubsup',
  // katex span 结构与常规排版
  'span', 'div', 'p', 'br', 'strong', 'em', 'code', 'pre', 'blockquote',
  'h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'ul', 'ol', 'li', 'table', 'thead', 'tbody',
  'tr', 'th', 'td', 'a', 'img', 'hr', 'sup', 'sub',
]

const KATEX_ALLOWED_ATTR = [
  'class', 'style', 'href', 'src', 'alt', 'title', 'id',
  // mathml 属性（katex 输出）
  'encoding', 'mathvariant', 'stretchy', 'fence', 'lspace', 'rspace', 'width', 'height',
  'valign', 'columnalign', 'rowalign', 'columnlines', 'rowlines', 'rowspacing', 'columnspacing',
  'displaystyle', 'scriptlevel', 'depth', 'aria-hidden', 'role',
]

let pipelinePromise: Promise<((md: string) => Promise<string>) | null> | null = null

/** 极简 hast 序列化（冒烟验证过的 Compiler，替代 rehype-stringify 减少依赖面）。 */
function serializeHast(tree: any): string {
  const VOID = new Set(['br', 'hr', 'img', 'input'])
  const serialize = (node: any): string => {
    if (!node) return ''
    if (node.type === 'text') return node.value
    if (node.type === 'raw') return node.value
    const tag = node.tagName
    if (!tag) return (node.children || []).map(serialize).join('')
    const props = node.properties || {}
    const attrs = Object.entries(props)
      .filter(([, v]) => v !== null && v !== undefined && v !== false)
      .map(([k, v]) => ` ${k}="${String(v)}"`)
      .join('')
    const inner = (node.children || []).map(serialize).join('')
    return VOID.has(tag) ? `<${tag}${attrs}/>` : `<${tag}${attrs}>${inner}</${tag}>`
  }
  return (tree.children || []).map(serialize).join('')
}

type AnyPlugin = unknown

/** 构建并缓存 unified 管线（ESM-only 包经动态 import + default 解包）。 */
async function buildPipeline(): Promise<((md: string) => Promise<string>) | null> {
  if (pipelinePromise) return pipelinePromise
  pipelinePromise = (async () => {
    try {
      const [{ unified }, remarkParseMod, remarkMathMod, remarkRehypeMod, rehypeRawMod, rehypeKatexMod] = await Promise.all([
        import('unified'),
        import('remark-parse'),
        import('remark-math'),
        import('remark-rehype'),
        import('rehype-raw'),
        import('rehype-katex'),
      ])
      const unwrap = (m: unknown): AnyPlugin => {
        const mod = m as { default?: unknown }
        return mod && typeof mod === 'object' && typeof mod.default === 'function'
          ? mod.default
          : (mod as AnyPlugin)
      }
      const unifiedFn = unwrap(unified) as typeof unified
      const katexOptions = { throwOnError: false }
      // unified 的 use 泛型在动态 import 的 unknown 插件上收窄困难，
      // 此处用受控断言（运行时形状已由冒烟脚本验证）。
      const proc = (unifiedFn as any)()
        .use(unwrap(remarkParseMod))
        .use(unwrap(remarkMathMod), { singleDollarTextMath: false })
        .use(unwrap(remarkRehypeMod), { allowDangerousHtml: true })
        .use(unwrap(rehypeRawMod))
        .use(unwrap(rehypeKatexMod), katexOptions)
        .use(function (this: any) {
          this.Compiler = (tree: any) => serializeHast(tree)
        })
      return (md: string) => proc.process(md).then((r: { toString(): string }) => String(r))
    } catch (error) {
      console.error('paperMarkdown 管线初始化失败:', error instanceof Error ? error.message : String(error))
      return null
    }
  })()
  return pipelinePromise
}

/** 相对 images/ 路径重写为受信 assetBase（file:// 受控目录）。 */
function rewriteImagePaths(md: string, assetBase: string): string {
  if (!assetBase) return md
  return md
    .replace(/(!\[[^\]]*\]\()(images\/[^)]+\))/g, `$1${assetBase}$2`)
    .replace(/(src=["'])(images\/[^"']+)(["'])/gi, `$1${assetBase}$2$3`)
}

/** katex 白名单清洗。失败时保守返回原文（不静默丢内容）。 */
function sanitizeHtml(html: string): string {
  try {
    return DOMPurify.sanitize(html, {
      ALLOWED_TAGS: KATEX_ALLOWED_TAGS,
      ALLOWED_ATTR: KATEX_ALLOWED_ATTR,
      // katex 的 aria-hidden / role 属性在 ALLOWED_ATTR 内显式声明
    })
  } catch {
    return html
  }
}

/** 单个 LaTeX 公式 → katex HTML；失败降级为 <code> 原文（不毁整块）。 */
function renderSingleTex(tex: string, displayMode: boolean): string {
  // 动态 import katex 保持与管线一致的加载方式；katex 是 CJS 双格式包，同步可用
  // 但统一走异步初始化缓存，简化调用方心智。
  return wrapKatex(tex, displayMode)
}

let katexFn: typeof import('katex').default | null = null
async function ensureKatex() {
  if (katexFn) return katexFn
  const mod = await import('katex')
  katexFn = ((mod as unknown as { default?: unknown }).default ?? mod) as typeof import('katex').default
  return katexFn
}

function wrapKatexSync(katexLib: typeof import('katex').default, tex: string, displayMode: boolean): string {
  try {
    return katexLib.renderToString(tex, { displayMode, throwOnError: false, strict: false })
  } catch (error) {
    const escaped = String(tex).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
    return `<code class="katex-fallback">${escaped}</code>`
  }
}

function wrapKatex(tex: string, displayMode: boolean): string {
  if (katexFn) return wrapKatexSync(katexFn, tex, displayMode)
  // 未初始化：同步降级为 code，待 ensureKatex 完成后由调用方重渲
  const escaped = String(tex).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
  return `<code class="katex-pending">${escaped}</code>`
}

/** 预热：模块加载后异步初始化 katex 与管线（不阻塞渲染首帧）。 */
export function warmupPaperMarkdown(): void {
  void ensureKatex()
  void buildPipeline()
}

/**
 * content_list text 块内容 → HTML。
 * remark-math single$=false：$5 and $10 货币安全；$$…$$ 行内公式仍渲染。
 */
export async function renderBlockText(md: string, assetBase: string): Promise<string> {
  const pipeline = await buildPipeline()
  if (!pipeline) {
    // 管线初始化失败：保守降级为转义文本（不丢内容）
    return sanitizePlain(md)
  }
  const rewritten = rewriteImagePaths(md, assetBase)
  try {
    const html = await pipeline(rewritten)
    return sanitizeHtml(html)
  } catch (error) {
    console.error('renderBlockText 管线渲染失败，降级为纯文本:', error instanceof Error ? error.message : String(error))
    return sanitizePlain(md)
  }
}

function sanitizePlain(text: string): string {
  const escaped = String(text).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
  return `<p class="block-text">${escaped.replace(/\n/g, '<br/>')}</p>`
}

/** equation 块：LaTeX 源码 → katex HTML（displayMode）。tex 为空时调用方传 text。 */
export async function renderEquationTex(tex: string): Promise<string> {
  await ensureKatex()
  if (!katexFn) return wrapKatex(tex, true)
  return wrapKatexSync(katexFn, tex, true)
}

/**
 * 整篇 markdown 兜底渲染（无 content_list 的旧记录）：与块渲染同管线。
 * 输出经 DOMPurify 白名单清洗，img 路径已重写为受信 assetBase。
 */
export async function renderFullMarkdown(md: string, assetBase: string): Promise<string> {
  return renderBlockText(md, assetBase)
}
