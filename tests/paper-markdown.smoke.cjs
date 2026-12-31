/**
 * T5 冒烟验收：方案 B 渲染管线八用例。
 * 运行：bytecubpdf 目录下 `node tests/paper-markdown.smoke.cjs`
 * 纯 node 脚本（无 Vue），验证 utils/paperMarkdown 的同款管线逻辑。
 * 注意：渲染逻辑在 TS 源码里（Vite 前端），本脚本复制其管线配置做等价验证；
 * 若管线配置改动，两处需同步（差异会在真实验收中暴露）。
 */
// 依赖解析：node_modules 在 bytecubpdf/ 子目录
const path = require('path')
const resolveFrom = (name) => require.resolve(name, { paths: [path.join(__dirname, '..', 'bytecubpdf')] })
const { unified } = require(resolveFrom('unified'))
const remarkParse = require(resolveFrom('remark-parse'))
const remarkMath = require(resolveFrom('remark-math'))
const remarkRehype = require(resolveFrom('remark-rehype'))
const rehypeRaw = require(resolveFrom('rehype-raw'))
const rehypeKatex = require(resolveFrom('rehype-katex'))

const unwrap = (m) => (m && m.default && typeof m.default === 'function' ? m.default : m)
const html = String.raw

async function render(md, assetBase) {
  const base = assetBase || 'file:///C:/fake/extract/'
  const rewritten = md
    .replace(/(!\[[^\]]*\]\()(images\/[^)]+\))/g, `$1${base}$2`)
    .replace(/(src=["'])(images\/[^"']+)(["'])/gi, `$1${base}$2$3`)
  const proc = unified()
    .use(unwrap(remarkParse))
    .use(unwrap(remarkMath), { singleDollarTextMath: false })
    .use(unwrap(remarkRehype), { allowDangerousHtml: true })
    .use(unwrap(rehypeRaw))
    .use(unwrap(rehypeKatex), { throwOnError: false })
    .use(function () {
      this.Compiler = (tree) => {
        const VOID = new Set(['br', 'hr', 'img', 'input'])
        const serialize = (node) => {
          if (!node) return ''
          if (node.type === 'text') return node.value
          if (node.type === 'raw') return node.value
          const tag = node.tagName
          if (!tag) return (node.children || []).map(serialize).join('')
          const props = node.properties || {}
          const attrs = Object.entries(props).map(([k, v]) => ` ${k}="${String(v)}"`).join('')
          const inner = (node.children || []).map(serialize).join('')
          return VOID.has(tag) ? `<${tag}${attrs}/>` : `<${tag}${attrs}>${inner}</${tag}>`
        }
        return (tree.children || []).map(serialize).join('')
      }
    })
  return String(await proc.process(rewritten))
}

const CASES = [
  {
    name: '1 行内公式（$…$ 双美元内嵌）',
    md: 'The loss $$L = \\alpha x^2$$ is minimized',
    pass: (out) => out.includes('katex'),
  },
  {
    name: '2 货币防误伤',
    md: 'cost $5 and $10 total',
    pass: (out) => !out.includes('katex') && out.includes('$5 and $10'),
  },
  {
    name: '3 块级 aligned 多行推导',
    md: html`$$\n\begin{aligned}\na &= b \\\\\nc &= d \\\\\ne &= f\n\end{aligned}\n$$`,
    pass: (out) => out.includes('katex') && out.includes('mtable'),
  },
  {
    name: '4 cases 分段函数',
    md: html`$$\n\begin{cases} x > 0 \\\\ x \\le 0 \end{cases}\n$$`,
    pass: (out) => out.includes('katex'),
  },
  {
    name: '5 bmatrix 矩阵',
    md: html`$$\n\begin{bmatrix} a & b \\\\ c & d \end{bmatrix}\n$$`,
    pass: (out) => out.includes('katex'),
  },
  {
    name: '6 粗体+花体下标',
    md: '$$\\mathbf{L}_{\\mathcal{S}}$$',
    pass: (out) => out.includes('katex'),
  },
  {
    name: '7 HTML 表格直通（MinerU 合并单元格）',
    md: '<table><tr><td colspan="2">merged</td></tr><tr><td>a</td><td>b</td></tr></table>',
    // hast 属性名 camelCase（colSpan）——Vue/浏览器 DOM 均接受
    pass: (out) => out.includes('<table>') && /colSpan|colspan/.test(out),
  },
  {
    name: '8 图片相对路径重写',
    md: '![fig](images/abc.jpg)',
    assetBase: 'file:///C:/fake/extract/',
    pass: (out) => out.includes('file:///C:/fake/extract/images/abc.jpg'),
  },
]

;(async () => {
  let failed = 0
  for (const c of CASES) {
    try {
      const out = await render(c.md, c.assetBase)
      const ok = c.pass(out)
      console.log(`${ok ? 'PASS' : 'FAIL'}  ${c.name}`)
      if (!ok) { failed++; console.log('   output:', out.slice(0, 200)) }
    } catch (e) {
      failed++
      console.log(`CRASH ${c.name}: ${e.message.split('\n')[0].slice(0, 100)}`)
    }
  }
  console.log(failed === 0 ? `\nALL ${CASES.length} CASES PASS` : `\n${failed}/${CASES.length} FAILED`)
  process.exit(failed === 0 ? 0 : 1)
})()
