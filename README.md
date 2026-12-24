# Edge Reader

复刻 Classic Microsoft Edge（EdgeHTML 时代，2015–2020）内置 **EPUB / PDF / TXT 阅读体验** 的桌面阅读器。

目前已支持 **EPUB**（连续纸面、自适应双栏、翻页动效、排版主题、书签/高亮/墨迹、朗读、搜索、书架）、**PDF**（单页 / 双页 / 连续三种视图、缩放、墨迹与文字高亮、朗读、全文搜索、内嵌目录）以及 **TXT**（编码识别、章节提取、自动分段排版，并复用完整的 EPUB 阅读体验）。

![阅读器](shots/182-typo.png)

![EPUB 双页](shots/320-epub-margins.png)

![PDF 阅读器](shots/264-pdf-spread2.png)

![PDF 连续滚动](shots/271-pdf-continuous-100.png)

![PDF 划词高亮](shots/268-pdf-highlight.png)

![PDF 目录与书签](shots/291-bookmarks.png)

## 快速开始

### 1. 直接当桌面应用打开（浏览器外壳）

#### Windows

双击 **`Edge Reader.vbs`**（或 `Edge Reader.cmd`）：

- 用 Node 在 `127.0.0.1:5199` 起一个静态服务（隐藏窗口）
- 用 Edge 的 `--app` 模式打开无地址栏窗口，独立配置目录 `%LOCALAPPDATA%\EdgeReader\Window`
- 书架数据存在该窗口的 IndexedDB 里，和日常浏览器隔离

前提：本机有 Node.js 与 Microsoft Edge。

#### macOS

双击 **`Edge Reader.command`**：

- 优先启动已构建的原生应用 `src-tauri/target/release/bundle/macos/Edge Reader.app`
- 没有原生应用时，用 Node 启动本地静态服务，并优先用 Microsoft Edge 的 `--app` 模式打开无地址栏窗口
- 未安装 Edge 时自动尝试 Chrome、Chromium、Brave 或 Vivaldi；都没有则用默认浏览器打开
- 浏览器外壳的独立配置目录为 `~/Library/Application Support/EdgeReader/Window`

首次启动若还没有 `dist/`，脚本会尝试用 pnpm（或 npm）构建前端；前提是已安装 Node.js。找不到命令行工具时，直接运行 `pnpm install && pnpm build`，或使用下面的 Tauri 原生打包。

### 2. 开发模式

```bash
pnpm install
pnpm dev          # http://127.0.0.1:5183
```

### 3. Tauri 原生打包

工程已包含标准 Tauri 2 配置（`src-tauri/`）。平台差异放在 `tauri.macos.conf.json` 中，因此同一条命令即可在对应系统上产出原生安装包：

```bash
pnpm tauri dev
pnpm tauri build
```

- **Windows**：产出 NSIS 安装包，需要 Rust 与 VS Build Tools 的「使用 C++ 的桌面开发」工作负载。
- **macOS**：产出 `.app` 与 `.dmg`，需要 Xcode Command Line Tools 与 Rust。可先运行 `xcode-select --install`，再用 Homebrew 安装 `rustup` 与稳定版工具链（见下文 macOS 打包）。
- 打包好的应用不依赖 Node.js；macOS 使用系统自带的 WKWebView。

## 复刻对照

| Classic Edge 的体验 | 这里的实现 |
| --- | --- |
| 连续书卷 | 阅读区铺成一张连续纸面，双栏只是正文排版，不再渲染独立纸卡或桌面书缝 |
| 翻页动效 | 像 macOS「图书」一样让正文在连续纸面上横向滑过，520ms ease-in-out；换章时文字淡出/淡入；按住方向键则瞬时翻页 |
| 阅读栏自动隐藏 | 鼠标静止 3.2s 后上下栏淡出，移动即回 |
| 主题（浅色 / 护眼 / 深色） | 三套配色，正文与外壳同步换色 |
| 设置作用域 | 全局默认 + 每书可选覆盖；排版来源支持「出版商版式 / 出版商字体+阅读器字号 / 阅读器版式」；可一键恢复默认 |
| 字号 / 行距 / 字体 / 版心 | 实时重排，字号 15–30px、行距 1.4–2.4、宋/黑/楷、三档版心 |
| 窗口自适应 | 自动模式在正文宽度不足 820px 时切为单页，窗口恢复宽度后自动回到双页 |
| 墨迹批注 | 钢笔 / 荧光笔 / 橡皮，按段落 CFI 锚定，改字号/重排后会跟随，可撤销、清空 |
| 文本高亮 / 阅读笔记 | 选中即浮出四色荧光笔，CFI 锚定；高亮末尾可打开编辑器写下理解与感悟，重排后笔记仍跟随原文 |
| Read Aloud | 系统 TTS 逐句朗读 + 当前句高亮，可调语速与音色，读完自动翻页 |
| 目录 / 书签 / 进度 / 搜索 | 右侧合并的「目录与书签」面板可直接切换，阅读笔记面板、全书搜索（章节内定位） |
| EPUB 内部链接 | 正文中的跨章节链接和同章节锚点由阅读器接管，按当前文档位置解析并跳转 |
| 大目录导航 | 目录支持即时筛选；打开时自动滚到当前章节，3198 条的大目录也能快速定位；目录与书签在右侧面板内直接切换，与 PDF 一致 |
| 书架 | 导入 EPUB / PDF / TXT，支持 Finder / Explorer / 文件管理器原生拖入，封面网格、继续阅读、进度条、移除 |
| 安全移除 | 应用内确认框；确认后删除书籍文件、阅读进度、书签、高亮与墨迹，不依赖 WKWebView 原生 confirm |

> 翻页动效依据：基础层次来自 2018 年 Edge Legacy EPUB 阅读器实机录屏（[How to sideload EPUB Books on Microsoft Edge](https://www.youtube.com/watch?v=YzG0l2rNYIA)）的逐帧分析；最终以 macOS「图书」为准：一张连续纸面、正文整体横向滑过，不使用左右纸卡或可见书缝。

## TXT 阅读器

| 能力 | 实现 |
| --- | --- |
| 编码识别 | UTF-8 / UTF-16（含 BOM 与无 BOM 探测）/ GB18030 / GBK / Big5 |
| 章节提取 | 第 X 章 / 回 / 卷 / 篇 / 部 / 集、序章、楔子、番外，以及短篇标题启发式识别 |
| 自动排版 | 空行分段、硬换行合并、首行缩进交给阅读主题、超长章节自动拆分 |
| 阅读体验 | 导入时生成标准 EPUB，自动获得分页、双页自适应、主题字体、书签、高亮、墨迹、朗读、搜索和 TXT 内部目录 |

> 已用桌面素材验证：UTF-8 长篇合集可自动识别 42 个章节/短篇；GB18030、UTF-16 与无章节标题文本均可正确导入和排版。

## PDF 阅读器

| Classic Edge 的体验 | 这里的实现 |
| --- | --- |
| 横向翻页、像书一样左右翻 | 整屏宽横向分页器；整条页面轨道平滑滑动，520ms 缓动 |
| 双页并排 | 封面单独一屏，之后 2–3、4–5… 成对显示；可切单页 |
| 双页自适应 | 舞台宽度放不下两张同比例页面时自动变单页，不把双页压小 |
| 连续滚动 | 单页纵向长卷，滚轮自由浏览；三种视图切换时保持当前页 |
| 缩放 | −/+ 步进（20%–500%）、百分比可直接输入、输入框旁箭头展开预设（适合页面/适合宽度/50–200%）；新 PDF 默认双页 + 适合页面 |
| 绘制与高亮 | 钢笔 / 荧光笔 / 橡皮，按页保存，重开 PDF 自动恢复 |
| 文本选择 | pdf.js 文字层，划词浮出四色荧光笔，按页存矩形坐标；高亮末尾可写阅读笔记 |
| 朗读 | 系统 TTS 逐句朗读，读完自动翻页，可调语速与音色 |
| 搜索 | 全文搜索（并发 4 路），结果带上下文，点击跳页并高亮 |
| 目录 | 读取 PDF 内嵌书签，树形目录点击跳转 |
| 用户书签 | 顶部书签按钮或 `B` 键标记当前页；「目录与书签」面板分目录 / 书签两个页签，可跳转、删除，随书持久化 |

> 608 页、15.8 MB 的《天幕红尘》实测：导入 0.4 s，打开 0.9 s，搜索 42 页命中。
> 该书的嵌入字体把汉字映射成康熙部首（如 `⽬`），阅读器做了 NFKC 归一化，搜索与朗读才可用。

## 打包成桌面应用（Tauri）

### Windows

`release/` 下是打好包的成品：

| 文件 | 说明 |
| --- | --- |
| `Edge Reader.exe` | 绿色版，双击直接运行，无需安装 |
| `Edge Reader_0.1.14_x64-setup.exe` | NSIS 安装包（当前用户安装，开始菜单创建快捷方式） |

依赖 **WebView2 Runtime**：Windows 11 自带；Windows 10 1809+ 如果没有，安装包会自动下载安装。

重新构建（需要 Rust 与 VS Build Tools 的 C++ 工作负载）：

```bash
pnpm tauri build
```

产物在 `src-tauri/target/release/`（`app.exe` 与 `bundle/nsis/`）。应用数据（WebView2 profile、IndexedDB）在 `%LOCALAPPDATA%\com.edgereader.desktop`，与浏览器版是两套独立的书架。

### macOS

GitHub Release 提供 `Edge Reader_0.1.14_universal.dmg`（Universal，Apple Silicon 与 Intel 通用，ad-hoc 签名、未公证；首次启动请右键「打开」，或在「系统设置 → 隐私与安全性」中允许）。

`tauri.macos.conf.json` 会把 macOS 打包目标设为 `.app` + `.dmg`，最低系统版本为 macOS 11。

```bash
xcode-select --install

# Rust 工具链（Homebrew 安装 rustup，再装 stable）
brew install rustup
export PATH="$(brew --prefix rustup)/bin:$PATH"   # 建议写入 ~/.zshenv 持久化
rustup toolchain install stable
rustup default stable

pnpm install
pnpm tauri build
```

产物：

- `src-tauri/target/release/bundle/macos/Edge Reader.app`
- `src-tauri/target/release/bundle/dmg/` 下的 `.dmg`

需要同时兼容 Intel 与 Apple Silicon 时，可构建 Universal 应用：

```bash
rustup target add aarch64-apple-darwin x86_64-apple-darwin
pnpm tauri build --target universal-apple-darwin
```

macOS 的 IndexedDB 由 WKWebView 管理，通常位于 `~/Library/WebKit/com.edgereader.desktop`，与浏览器版是两套独立的书架。若从网络下载未签名的 `.app`，首次启动请右键应用选择「打开」，或在「系统设置 → 隐私与安全性」中允许。

> 当前配置使用 ad-hoc 签名（`signingIdentity: "-"`），适合本机开发与自用。若要公开分发，需要换成 Apple Developer ID 证书并完成 notarization。


启动失败排查：WebView2 需要一个可写的 profile 目录。程序会依次尝试 `%LOCALAPPDATA%`、`%APPDATA%`、exe 旁的 `data/`、临时目录，取第一个可写的；如果双击后没有窗口，查看 exe 同目录的 `startup.log`（记录了选中的目录或窗口创建错误）。

## 快捷键

| 按键 | 功能 |
| --- | --- |
| `←` / `→`、`PageUp` / `PageDown`、`Space` | 翻页（PDF 为上一页 / 下一页） |
| `Home` / `End` | PDF 跳到首 / 末页 |
| `+` / `-`（macOS 也支持 `⌘+` / `⌘-`） | PDF 放大 / 缩小 |
| `B` | 加 / 删书签（EPUB 与 PDF） |
| `T` | 目录（EPUB） |
| `Ctrl+F` / `⌘F` | 全书搜索 |
| `F` | 全屏 |
| `Esc` | 关闭面板 / 退出墨迹 |

## 实现说明

- **渲染**：`epubjs` 负责解包、排版、CFI、高亮锚点；书页在沙箱 iframe 中渲染，样式由父页面注入（正文排版统一、主题即时切换）。
- **字号归一**：很多中文 EPUB 会给 `p` 设 0.8em 之类的字号，导致「设置 19px 实际只有 15px」。这里把正文块级元素的字号统一到 1em，字号滑杆才真正等于屏幕上的字号。
- **中文排版**：两端对齐（`text-justify: inter-ideograph`）、`line-break: strict` 避免标点出现在行首、0.012em 字距、2em 首行缩进、图片居中限高、`break-inside: avoid` 防止图被分页切断。
- **翻页**：EPUB 阅读区采用一张连续纸面，正文视口按版心设置居中；双栏是同一张纸上的排版，而不是两张独立纸卡。同一章节内用 `requestAnimationFrame` 直接驱动 `.epub-container.scrollLeft`，在 520ms 内以 ease-in-out 曲线滑过一页。纸张本身连续且没有可移动的分页边界，因此正文滑动时视觉上就是整页横向滑动，同时正文始终走 WebKit 的正常滚动渲染路径，不会出现 iframe 大图层 transform 导致的白页或掉帧。章节边界会替换 iframe，无法连续滑动，于是纸面保持不动、正文用 150ms 淡出，下一章渲染后再用 240ms 淡入。原先的临时纸张轨道、书缝遮罩和整页快照层已全部移除。PDF 分页视图继续使用 520ms 的轨道滑动。按住方向键连续翻页仍是瞬时切换。
- **进度**：优先用 epub.js 的 locations 百分比；未生成完时用「章节序号 + 章内页占比」估算，生成完成后自动校正。
- **连续纸面**：EPUB 阅读区直接把窗口背景铺成页色，不渲染任何独立纸卡；正文 `.viewer-wrap` 按「版心」宽度居中。左右两栏只由 epub.js 的 column 排版产生，因此正常阅读和翻页过程中都不存在纸页接缝、外框或临时补丁结构。
- **窗口自适应**：监听窗口宽度变化，自动模式在正文视口不足 820px 时调用 epub.js 的 `spread('none')` 切成单页，恢复后回到 `spread('auto')`；resize 做 120ms 防抖，并保留当前 CFI 重新分页，避免拖动窗口时反复重排。
- **EPUB 内部链接**：在每章 iframe 的 content hook 里用捕获阶段接管 `a[href]` 点击，先按当前章节路径解析目标，再兼容 OPF 根相对写法和编码路径，最后调用 `rendition.display()`。跨章节链接和同章节 `#锚点` 都走阅读器跳转，不再依赖 iframe 默认导航。macOS WKWebView 的 sandbox 会阻止只带 `allow-same-origin` 的 iframe 执行父页面挂载的点击监听，因此 EPUB iframe 需要短暂开放 `allow-scripts`；同时在每个章节头部注入 `Content-Security-Policy: script-src 'none'; object-src 'none'`，阻止 EPUB 自带脚本执行，只运行阅读器自己的交互逻辑。
- **目录与 iframe 交互**：目录面板支持章节筛选，打开时会把当前 `.active` 章节滚到可视区；正文 iframe 内的指针、滚轮和导航快捷键会转发给阅读器外层，确保工具栏能唤醒、方向键/空格与搜索快捷键在正文获得焦点时仍然有效。
- **墨迹锚定**：每笔记录所在段落的 CFI 与段落框，重排或改字号后按新段落框重新投影；0.1.4 之前保存的无锚点笔迹仍按旧页 CFI 显示。
- **阅读笔记**：文字高亮继续以 CFI（EPUB）或归一化矩形（PDF）锚定原文，笔记作为高亮的可选字段保存，不改变正文、搜索或朗读内容。EPUB 使用父层覆盖的小笔记图标定位在高亮末尾，悬停普通高亮才显示图标；带笔记的高亮图标常驻。PDF 的笔记图标直接跟随页面矩形坐标，并随缩放/连续滚动定位。右侧「阅读笔记」面板提供书签、高亮、笔记三个视图，以及编辑、改色、删除和跳回原文。
- **设置分层**：`settings:global` 保存默认值，每本书的 `settingsOverride` 为空时跟随全局；旧书的每书设置自动迁移为独立设置，不会突然变化。排版来源三档：出版商版式（只换配色）、出版商字体+阅读器字号（保留嵌入字体，覆盖字号/行距/缩进）、阅读器版式（全部由阅读器决定）。
- **存储与移除**：书籍二进制、书签、高亮、墨迹、阅读设置全部在本机 IndexedDB（`edge-reader` 库），不上传任何数据。书架移除使用应用内确认框而不是 `window.confirm()`；删除时同时清理书籍文件、阅读状态、书签、高亮和墨迹。
- **TXT 导入**：先按 BOM、零字节分布和严格编码解码识别 UTF-8 / UTF-16 / GB18030 / GBK / Big5；再用章节标题规则和短篇标题启发式切章，按空行恢复段落，超长章节按段落二次拆分。最后生成带 OPF、nav 和 XHTML 章节的标准 EPUB 存入 IndexedDB，后续阅读完全复用 EPUB 阅读器。
- **原生拖放**：Tauri 窗口保留原生 drag/drop handler，前端通过 `onDragDropEvent` 接收 Finder / Explorer / Linux 文件管理器拖入的路径；Rust 命令 `read_dropped_file` 校验扩展名和 512 MB 上限后，用 Tauri 的原始二进制 IPC 把内容读回 WebView，避免 base64/JSON 膨胀。浏览器开发模式仍保留 HTML5 拖放回退。
- **PDF 渲染**：`pdfjs-dist` 6 在 Worker 中解析，逐页渲染到 canvas（按 devicePixelRatio 2× 出图，再按 CSS 尺寸显示）。页面排成一条横向长轨，每屏一个「视图」（单页或双页），只渲染当前视图与相邻视图的页面。
- **PDF 文字层**：pdf.js 的 TextLayer 负责选择与搜索高亮；文本提取做 NFKC 归一化，解决嵌入字体把汉字映射成康熙部首导致搜不到的问题。
- **PDF 交互**：分页视图使用 520ms 的轨道滑动过渡，与 EPUB 的节奏保持一致；双页模式会先用与单页相同的页面比例测算两张并排所需的宽度，舞台不足时自动切为单页，而不是把双页横向压小；缩放、切换单双页即时重排；跨两屏以上的跳转（目录、搜索）直接落位，不做长距离滑动。连续滚动模式把所有页排成纵向长卷，滚动位置实时映射页码，切回分页模式时停在同一页。
- **PDF 选区与高亮**：PDF 阅读器完全关闭 WebKit 原生文本选择，改用 `caretRangeFromPoint` 从鼠标位置解析起止字符并构造内部 `Range`；选区预览、复制文本、最终高亮都来自这个 Range，因此不会再触发原生选区在透明 PDF.js 文字层或页码状态栏上的重绘闪烁。开始新选区时立即收起旧颜色菜单，松开鼠标后才显示工具栏；纵向拖选触发连续模式滚动时暂停页码更新。canvas 与文字层使用独立稳定的合成层；选区矩形会去重并移除被包含的重复框，高亮透明度应用在整组标记上，避免多个矩形叠加产生深色色块。
- **图标提示**：所有带 `title` 的按钮共用同一个自定义 tooltip（悬停 220ms 出现，跟随按钮居中，避免原生 title 的延迟与不可控样式）。
- **macOS 适配**：Tauri 在 macOS 上使用 WKWebView；全屏改走原生窗口 API，避免 WKWebView 对元素级 Fullscreen API 支持不完整的问题。字体栈优先使用苹方、宋体与楷体，快捷键提示按平台显示 `Ctrl` / `⌘`。朗读时不再在每句入队前调用 `speechSynthesis.cancel()`，以规避 WebKit 丢弃同一事件循环中新语音的问题。
- **已知取舍**：扫描版 PDF 没有文字层，无法划词与搜索（墨迹仍可用）；PDF 表单填写暂未实现。

## 目录结构

```
src/
  components/
    Library.tsx            书架
    reader/Reader.tsx      阅读器主视图（渲染、翻页、面板编排）
    reader/TocPanel.tsx    目录
    reader/SearchPanel.tsx 全书搜索
    reader/SettingsPanel.tsx 排版设置
    reader/NotesPanel.tsx  书签、高亮与笔记面板
    reader/NoteEditor.tsx  高亮笔记编辑器
    reader/InkLayer.tsx    墨迹画布
    reader/InkToolbar.tsx  墨迹工具条
    reader/ReadAloudBar.tsx 朗读控制条
    reader/SelectionToolbar.tsx 划词工具条
    pdf/PdfReader.tsx      PDF 阅读器主视图
    pdf/PdfPageView.tsx    PDF 单页（canvas + 文字层 + 墨迹 + 高亮）
  lib/
    db.ts                  IndexedDB
    epubMeta.ts            导入时读取元数据与封面
    pdf.ts                 pdf.js 封装、PDF 元数据与封面、文本提取
    txt.ts                 TXT 编码识别、章节提取、EPUB 生成
    nativeDrop.ts          Tauri 原生拖放监听与二进制文件读取
    theme.ts               配色、字体栈、正文样式注入
    useReadAloud.ts        TTS 引擎
    platform.ts            平台检测与快捷键文案
    fullscreen.ts          Tauri 原生 / 浏览器全屏适配
    pageTransition.ts      图书式横向滑动与换章淡入淡出
server.cjs                 生产静态服务
Edge Reader.command        macOS 一键启动脚本
src-tauri/                 Tauri 2 工程
  tauri.macos.conf.json    macOS 打包配置（.app + .dmg）
```

## 用真实书验证

把桌面上的 EPUB / PDF / TXT 拖进书架即可。样例测试使用了：

- 《共济会：世界的隐形操控者》（0.4 MB，84 章，繁体中文竖排段落）
- 更大体量的合集（27 MB）也能导入，首次打开会多花几秒生成进度索引。
