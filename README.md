# Edge Reader

复刻 Classic Microsoft Edge（EdgeHTML 时代，2015–2020）内置 **EPUB / PDF 阅读体验** 的桌面阅读器。

目前已支持 **EPUB**（双页书卷、翻页动效、排版主题、书签/高亮/墨迹、朗读、搜索、书架）与 **PDF**（单页 / 双页 / 连续三种视图、缩放旋转、墨迹与文字高亮、朗读、全文搜索、内嵌目录）。

![阅读器](shots/182-typo.png)

![EPUB 双页](shots/320-epub-margins.png)

![PDF 阅读器](shots/264-pdf-spread2.png)

![PDF 连续滚动](shots/271-pdf-continuous-100.png)

![PDF 划词高亮](shots/268-pdf-highlight.png)

![PDF 目录与书签](shots/291-bookmarks.png)

## 快速开始

### 1. 直接当桌面应用打开（无需任何工具链）

双击 **`Edge Reader.vbs`**（或 `Edge Reader.cmd`）：

- 用 Node 在 `127.0.0.1:5199` 起一个静态服务（隐藏窗口）
- 用 Edge 的 `--app` 模式打开无地址栏窗口，独立配置目录 `%LOCALAPPDATA%\EdgeReader\Window`
- 书架数据存在该窗口的 IndexedDB 里，和日常浏览器隔离

前提：本机有 Node.js 与 Microsoft Edge。

### 2. 开发模式

```powershell
pnpm install
pnpm dev          # http://127.0.0.1:5183
```

### 3. Tauri 原生打包

工程已包含标准 Tauri 2 配置（`src-tauri/`）：

```powershell
pnpm tauri dev
pnpm tauri build  # 产出 NSIS 安装包
```

> ⚠️ 本机目前缺少 **Rust 工具链 + MSVC Build Tools**，所以尚未编译出 `.exe`。
> 安装方式见 <https://tauri.app/start/prerequisites/>（`rustup` + VS Build Tools 的「使用 C++ 的桌面开发」）。
> 装好后 `pnpm tauri build` 即可，无需改代码。

## 复刻对照

| Classic Edge 的体验 | 这里的实现 |
| --- | --- |
| 双页书卷 | 两张独立纸页，之间留 18px 桌面间隙（和 PDF 一致，不再画中缝渐变） |
| 翻页动效 | 整屏纸页自右侧滑入（260ms）；按住方向键则瞬时翻页保持节奏 |
| 阅读栏自动隐藏 | 鼠标静止 3.2s 后上下栏淡出，移动即回 |
| 主题（浅色 / 护眼 / 深色） | 三套配色，正文与外壳同步换色 |
| 字号 / 行距 / 字体 / 版心 | 实时重排，字号 15–30px、行距 1.4–2.4、宋/黑/楷、三档版心 |
| 墨迹批注 | 钢笔 / 荧光笔 / 橡皮，按页保存，可撤销、清空 |
| 文本高亮 | 选中即浮出四色荧光笔，CFI 锚定，重排后仍跟随文字 |
| Read Aloud | 系统 TTS 逐句朗读 + 当前句高亮，可调语速与音色，读完自动翻页 |
| 目录 / 书签 / 进度 / 搜索 | 侧边目录、书签与高亮面板、全书搜索（章节内定位） |
| 书架 | 导入、封面网格、继续阅读、进度条、移除 |

## PDF 阅读器

| Classic Edge 的体验 | 这里的实现 |
| --- | --- |
| 横向翻页、像书一样左右翻 | 整屏宽的横向分页器，翻页时整页滑出，300ms 缓动 |
| 双页并排 | 封面单独一屏，之后 2–3、4–5… 成对显示；可切单页 |
| 连续滚动 | 单页纵向长卷，滚轮自由浏览；三种视图切换时保持当前页 |
| 缩放 / 旋转 | −/+ 缩放（20%–500%）、适合宽度 / 适合页面、旋转 90° |
| 绘制与高亮 | 钢笔 / 荧光笔 / 橡皮，按页保存，重开 PDF 自动恢复 |
| 文本选择 | pdf.js 文字层，划词浮出四色荧光笔，按页存矩形坐标 |
| 朗读 | 系统 TTS 逐句朗读，读完自动翻页，可调语速与音色 |
| 搜索 | 全文搜索（并发 4 路），结果带上下文，点击跳页并高亮 |
| 目录 | 读取 PDF 内嵌书签，树形目录点击跳转 |
| 用户书签 | 顶部书签按钮或 `B` 键标记当前页；「目录与书签」面板分目录 / 书签两个页签，可跳转、删除，随书持久化 |

> 608 页、15.8 MB 的《天幕红尘》实测：导入 0.4 s，打开 0.9 s，搜索 42 页命中。
> 该书的嵌入字体把汉字映射成康熙部首（如 `⽬`），阅读器做了 NFKC 归一化，搜索与朗读才可用。

## 打包成 Windows 应用（Tauri）

`release/` 下是打好包的成品：

| 文件 | 说明 |
| --- | --- |
| `Edge Reader.exe` | 绿色版，双击直接运行，无需安装 |
| `Edge Reader_0.1.0_x64-setup.exe` | NSIS 安装包（当前用户安装，开始菜单创建快捷方式） |

依赖 **WebView2 Runtime**：Windows 11 自带；Windows 10 1809+ 如果没有，安装包会自动下载安装。

重新构建（需要 Rust 与 VS Build Tools 的 C++ 工作负载）：

```bash
pnpm tauri build
```

产物在 `src-tauri/target/release/`（`app.exe` 与 `bundle/nsis/`）。应用数据（WebView2 profile、IndexedDB）在 `%LOCALAPPDATA%\com.edgereader.desktop`，与浏览器版是两套独立的书架。

## 快捷键

| 按键 | 功能 |
| --- | --- |
| `←` / `→`、`PageUp` / `PageDown`、`Space` | 翻页（PDF 为上一页 / 下一页） |
| `Home` / `End` | PDF 跳到首 / 末页 |
| `+` / `-` | PDF 放大 / 缩小 |
| `B` | 加 / 删书签（EPUB 与 PDF） |
| `T` | 目录（EPUB） |
| `Ctrl+F` | 全书搜索 |
| `F` | 全屏 |
| `Esc` | 关闭面板 / 退出墨迹 |

## 实现说明

- **渲染**：`epubjs` 负责解包、排版、CFI、高亮锚点；书页在沙箱 iframe 中渲染，样式由父页面注入（正文排版统一、主题即时切换）。
- **字号归一**：很多中文 EPUB 会给 `p` 设 0.8em 之类的字号，导致「设置 19px 实际只有 15px」。这里把正文块级元素的字号统一到 1em，字号滑杆才真正等于屏幕上的字号。
- **中文排版**：两端对齐（`text-justify: inter-ideograph`）、`line-break: strict` 避免标点出现在行首、0.012em 字距、2em 首行缩进、图片居中限高、`break-inside: avoid` 防止图被分页切断。
- **翻页**：epub.js 在换章时会重建 iframe，没有可动画的滚动量。翻页时整屏纸页（两张纸页 + 正文）一起从右侧滑入 260ms；按住方向键连续翻页时改为瞬时切换，实测 10 次按键 10 页（约 60ms/页）。翻页前会预热相邻章节，换章不再等解压。
- **进度**：优先用 epub.js 的 locations 百分比；未生成完时用「章节序号 + 章内页占比」估算，生成完成后自动校正。
- **双页纸面**：两张 `page-sheet` 提供纸色与投影，正文 iframe 在中缝处用 CSS mask 切掉 18px 露出桌面——所以两页之间没有渐变阴影，只剩干净的桌面色；切单页时只留一张纸面，投影只落在纸页下方，不会把间隙染暗。
- **存储**：书籍二进制、书签、高亮、墨迹、阅读设置全部在本机 IndexedDB（`edge-reader` 库），不上传任何数据。
- **PDF 渲染**：`pdfjs-dist` 6 在 Worker 中解析，逐页渲染到 canvas（按 devicePixelRatio 2× 出图，再按 CSS 尺寸显示）。页面排成一条横向长轨，每屏一个「视图」（单页或双页），只渲染当前视图与相邻视图的页面。
- **PDF 文字层**：pdf.js 的 TextLayer 负责选择与搜索高亮；文本提取做 NFKC 归一化，解决嵌入字体把汉字映射成康熙部首导致搜不到的问题。
- **PDF 交互**：翻页时整条轨道平移 300ms（真实的两页滑出/滑入）；缩放、旋转、切换单双页即时重排；跨两屏以上的跳转（目录、搜索）直接落位，不做长距离滑动。连续滚动模式把所有页排成纵向长卷，滚动位置实时映射页码，切回分页模式时停在同一页。
- **图标提示**：所有带 `title` 的按钮共用同一个自定义 tooltip（悬停 220ms 出现，跟随按钮居中，避免原生 title 的延迟与不可控样式）。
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
    reader/NotesPanel.tsx  书签与高亮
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
    theme.ts               配色、字体栈、正文样式注入
    useReadAloud.ts        TTS 引擎
server.cjs                 生产静态服务
src-tauri/                 Tauri 2 工程
```

## 用真实书验证

把桌面上的 EPUB 拖进书架即可。样例测试使用了：

- 《共济会：世界的隐形操控者》（0.4 MB，84 章，繁体中文竖排段落）
- 更大体量的合集（27 MB）也能导入，首次打开会多花几秒生成进度索引。
