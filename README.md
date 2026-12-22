# 小书芽 - PDF翻译工具
小书芽原名字节立方。
更新主力在gitcode上，github的更新会有延迟   
- [gitcode地址 https://gitcode.com/songbinsky/bytecubpdf](https://gitcode.com/songbinsky/bytecubpdf)
- [github地址 https://github.com/songbin/bytecubpdf](hhttps://github.com/songbin/bytecubpdf)
## 环境要求
- **操作系统**: Windows 10/11 64位
- **Python**: 3.11.9 (推荐使用Miniconda管理环境)
- **Node.js**: 20.9.0 (推荐使用nvm管理版本)

## 安装指南

### Windows 开发环境一键启动

前端依赖已安装、且已有后端打包产物 `bytecub-plugin/dist/bytecubplugin.exe` 时，可以直接在项目顶层：

- 双击 `dev.cmd`，或在终端执行 `.\dev.cmd`。
- 脚本会准备已有后端副本、启动 Vite 热更新和 Electron 桌面端，由 Electron 主进程拉起本地后端；Vite 页面入口 `/index.html` 与后端 `/pdf/echo` 均返回 200 时提示就绪。首次启动可能较慢，最多等待约 4 分钟。
- 不安装依赖、不编译后端，也不修改 `bytecub-plugin/`。缺少前端依赖或后端打包产物时会给出处理提示并退出；若已有 `bytecubplugin.exe` 或 5173/8089 端口被占用，不会强行结束已有进程。
- Electron 的用户数据隔离在顶层 `.dev-runtime/data/electron`，后端开发日志在 `.dev-runtime/logs/backend`（应用自身诊断日志仍按现有代码写到前端 `execute/logs`）。按 Ctrl+C 退出本次启动的 Electron、Vite 及其启动的后端；正常关闭窗口也会结束桌面端并停止本次 Vite。
- 启动器自测（仓库顶层，Node.js 18+）：`node --test tests/dev-launcher.test.mjs`。

下面的手动命令仍可用于单独运行各组件。

### 1. 后端服务

后端使用 [uv](https://github.com/astral-sh/uv) 管理依赖，Python 版本锁定为 **3.11.9**。以下命令在仓库顶层依次执行。

#### 1.1 安装依赖

```powershell
# 安装 uv（已安装可跳过）
powershell -c "irm https://astral.sh/uv/install.ps1 | iex"

cd bytecub-plugin

# 安装 Python 3.11.9，并按 uv.lock 创建 .venv、安装全部依赖
# uv.toml 已配置清华/阿里镜像源，无需手动设置 UV_INDEX_URL
uv python install 3.11.9
uv sync --python 3.11.9
```

首次 `uv sync` 会下载 torch 2.5.1、onnxruntime、opencv、doclayout-yolo 等大包，磁盘预留 5–10GB。
日常只调代码、需要重新补齐依赖时，重复 `uv sync --python 3.11.9` 即可。

#### 1.2 开发模式运行（源码调试）

不打包，直接用虚拟环境启动 FastAPI 服务：

```powershell
cd bytecub-plugin

# --basedir 指定缓存/输出根目录，默认是当前目录（.）
uv run python main.py --basedir .
```

- 服务监听 `http://127.0.0.1:8089`，接口文档在 `http://127.0.0.1:8089/api/docs`。
- 端口固定 8089，前后端契约依赖该端口，不要改成别的值。
- 需在 `bytecub-plugin/` 目录下启动：配置、缓存和模型资源按相对路径解析。
- 首次启动会按 `--basedir` 下载模型/字体，耗时较长属正常现象。
- 必须用 `uv run`，不要用系统 `python main.py`（缺少依赖）。

#### 1.3 打包成 exe

```powershell
cd bytecub-plugin

# 不要加 --no-dev：dev 依赖组里包含 pyinstaller，否则打包会失败
uv sync --python 3.11.9

# 必须用 uv run（使用上一步的 .venv）
uv run python build_exe.py
```

产物位置：`bytecub-plugin/dist/bytecubplugin.exe`（PyInstaller `--onefile` 单文件，约 1GB+，已含 torch / onnxruntime / opencv 等依赖；模型与字体等运行时资源在首次启动时下载，不打进包）。

`build_exe.py` 会先清理旧的 `build/`、`dist/` 和 `bytecubplugin.spec`，再以 `--onefile --name=bytecubplugin` 打包，并附带 `.env`、`hooks/`（torch）以及 torchvision、pikepdf、rapidocr 等 hidden-import。

常见坑：

- 不要裸跑 `python build_exe.py`——系统解释器里没有 PyInstaller 和项目依赖，必须走 `uv sync` / `uv run`。
- 打包前确保没有 `bytecubplugin.exe` 正在运行，否则一键启动器会拒绝拉起已有实例。

### 2. 前端开发环境

```bash
cd bytecubpdf

# 安装依赖（日常用 install；按锁文件精确复现用 npm ci）
npm install

# 启动桌面开发环境（= npm run dev = electron:dev）
npm run dev
```

`npm run dev` 的实际行为：

1. `preelectron:dev` 钩子执行 `scripts/copy-plugin.js`，只读取并复制 `bytecub-plugin/dist/bytecubplugin.exe` 到 `bytecubpdf/execute/`（找不到只告警，不编译后端）。
2. 并行启动 Vite 开发服务器（5173）与 Electron（调试端口 9222）。
3. Electron 主进程负责拉起本地后端 `bytecubplugin.exe`，前端连 8089。

因此**前端联调依赖已打包的后端产物**：先完成 1.3 的打包，再跑 `npm run dev`；若只想调试后端源码，用 1.2 单独启动，但不要同时再让 Electron 拉起 exe，避免 8089 端口冲突。

### 3. 前后端一起开发

仓库顶层已提供一键入口 `dev.cmd`（详见上文「Windows 开发环境一键启动」）：它复用已有的 `bytecub-plugin/dist/bytecubplugin.exe`，启动 Vite + Electron 并拉起后端，不安装依赖、不编译后端。

```powershell
# 仓库顶层
.\dev.cmd
```

注意 `dev.cmd` 与 `npm run dev` 不要同时运行，二者会争用 5173 / 8089 端口。

## 生产环境打包
```bash
# 完整打包(包含前后端)
npm run build
```

## 快速开始
1. 双击运行 `小书芽.exe`
2. 首次启动需等待服务初始化(约1-3分钟)
3. 主界面加载完成后即可使用

## 常见问题
### 环境验证
```bash
# 验证Python版本
python --version

# 验证Node.js版本 
node --version
```

### 依赖安装问题
```bash
# 清除缓存后重试
npm store prune
npm install --force
```

### 防火墙设置
首次运行时请允许程序通过防火墙，以确保网络功能正常。

## 下载
最新版本可从官网下载:  
[小书芽下载中心](https://www.docfable.com/docs/introduction/download.html)

## 致谢
本项目基于以下开源项目二次开发:
- [PDFMathTranslate](https://github.com/Byaidu/PDFMathTranslate)
- [BabelDOC](https://github.com/funstory-ai/BabelDOC)

感谢原作者的杰出贡献！
## 界面截图
![1.png](images/assistant.png)
![2.png](images/assiatant2.png)
![1.png](images/1.png)
![2.png](images/2.png) 
![3.png](images/3.png)
![4.png](images/4.png)
![5.png](images/5.png)
![6.png](images/6.png)
![7.png](images/7.png)
```
