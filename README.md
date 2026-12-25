# MimiPlay · Mimi

> 专为 ASMR 打造的本地音频播放器。名字：**MimiPlay**（界面与系统图标里的短名是 **Mimi**）。  
> 轻量、离线、只在本机运行：按声优和标签整理音频，同步显示 VTT / LRC 字幕，并加入 ASMR 场景真正用得上的左右耳平衡、睡眠定时、单句循环和夜间暗度。

![MimiPlay 图标 · 夜蚀光环（Violet Eclipse Halo）](docs/icon-preview.jpg)

图标方案由用户选定为「**4 · 夜蚀光环**」：紫罗兰暗色、无文字、无耳机/耳朵等具象图标，用一圈圈柔和的声晕围绕安静的月蚀。应用背景使用用户提供的插画（`www/icons/mimi-bg.jpg`），整体配色为紫罗兰暗色。

![音频库](docs/screenshots/02-library.jpg)

![沉浸播放页](docs/screenshots/03-player-focus.jpg)

![ASMR 耳边与入睡](docs/screenshots/05-asmr-dialog.jpg)

## 直接可用的成品

| 平台 | 文件 | 说明 |
| --- | --- | --- |
| Windows 10/11 x64 | [`MimiPlay-1.0.1-Windows-x64.zip`](https://github.com/Lazzzy-life/MimiPlay/releases/download/v1.0.1/MimiPlay-1.0.1-Windows-x64.zip) | 解压后双击 `MimiPlay/MimiPlay.exe`；自带 .NET 运行时，需要系统已安装 Microsoft Edge WebView2 Runtime（Win11 通常自带）。 |
| Android 7.0+ | [`MimiPlay-1.0.1.apk`](https://github.com/Lazzzy-life/MimiPlay/releases/download/v1.0.1/MimiPlay-1.0.1.apk) | 自签名 APK，约 2.1 MB。安装时允许“安装未知来源应用”。 |
| 浏览器 / PWA | 运行 `node scripts/serve.mjs`，打开 `http://127.0.0.1:4173/` | 用 Edge / Chrome 可“安装应用”，Service Worker 缓存后离线运行。 |
| 源代码 | [`Lazzzy-life/MimiPlay`](https://github.com/Lazzzy-life/MimiPlay) | 完整源码、脚本、测试、示例与文档；安装包见 [Releases](https://github.com/Lazzzy-life/MimiPlay/releases)。 |

### Windows 便携版注意

- 请保持 `MimiPlay.exe` 与同目录的 `www` 文件夹在一起。
- 书架数据保存在 `MimiPlay.exe` 同目录的 `MimiPlayData` 文件夹里（WebView2 配置、音频、字幕、封面、分类信息）。移动或备份应用时把这个文件夹一起带走。
- 若放在只读目录（如 `Program Files`）中，WebView2 可能无法创建配置目录；移到可写目录或设置环境变量 `MIMIPLAY_DATA_DIR` 指向一个可写文件夹。

### Android 说明

- 应用包名 `com.mimiplay.asmr`，标签 `MimiPlay`，`minSdk 24` / `targetSdk 34`。
- 页面从 APK 内置资源加载，不依赖外部服务器：主路径使用 WebViewAssetLoader 同款的 `https://appassets.androidplatform.net/assets/www/` 安全域；如果某台手机的 WebView 拒绝拦截请求，会自动回退到只监听 `127.0.0.1` 的回环静态服务。两条路径都不需要联网。
- 1.0.1 修复了 1.0.0 在真机上出现“网页无法打开 / net::ERR_HTTP_RESPONSE_CODE_FAILURE”的问题：`appassets.mimi.local` 这种 `.local` 本地网域名在新版 Android 上可能被本地网络策略拦截，现已改用官方形态的本地安全域，并加了回环服务兜底。
- 播放时启动前台服务并显示通知（Android 13+ 首次播放会请求通知权限），通知上的“暂停”按钮会暂停网页中的音频。切到后台/锁屏后是否持续播放取决于系统 WebView 的音频策略和厂商后台限制。
- 左右耳平衡依赖 WebView 的 Web Audio；少数老旧 WebView 不支持时会自动禁用该滑块并给出提示。
- 由于本构建环境无法启动安卓模拟器，1.0.1 的 WebView 修复未能在本机真机复测；错误原因与修复点已在下方“验证记录”说明。若仍显示加载失败，请优先更新“Android System WebView”，并把应用内给出的错误行发给开发者。

## 功能

### ASMR 专属
- **左右耳平衡**：通过 Web Audio 只调整左右声道响度；戴着耳机侧躺时把声音更多送到露出来的一只耳朵，居中即保留原始双耳声场。单耳听 ASMR 很实用。
- **睡眠定时**：15 / 30 / 45 / 60 / 90 分钟，或“播完当前音频”后暂停；当前定时会在播放页顶部显式显示倒计时/“本段结束”。
- **单句循环**：循环播放当前字幕对应的一句，适合反复听耳语、外语台词或触发音；与逐句字幕联动。
- **夜间暗度**：界面固定深色，另外可把整屏亮度压低到 20% / 40%（设置里可在 0–55% 之间调）。侧边栏月亮按钮也可快速循环三种暗度。
- **ASMR 常用标签快捷项**：编辑分类时一键追加“助眠、耳语、轻语、掏耳、清洁、按摩、咀嚼、角色扮演、白噪音、雨声、环境音、陪伴、治愈、学习、日常”。

### 书架与分类
- 按 **声优**、**标签**、**收藏** 筛选；声优和标签支持多选组合（标签之间为“任一匹配”）。
- 搜索标题、声优、标签、专辑、艺人、文件名；多个关键词需同时命中。
- 编辑标题 / 声优 / 标签；支持“管理”模式多选后**批量设置声优、追加标签、收藏、删除**。
- 导入时自动读取 ID3 信息：标题、艺人、专辑、流派、`TXXX CV/声优`、`TXXX TAGS/标签`、内嵌封面、`USLT` 歌词；声优优先取文件名中的 `[CV：xxx]` 标记或 `TXXX CV`，否则回退到音频的艺人标签，随时可以手动修改。
- 封面缺失时按标题生成暗紫色渐变封面；iOS/Android 桌面图标均使用紫罗兰“夜蚀光环”。

### 本地音频与字幕
- 全部保存在浏览器 / WebView 的 IndexedDB 中；音频 Blob 不会上传到任何服务器。
- 导入文件或文件夹；拖拽文件/文件夹即可导入（PWA/桌面浏览器）。
- 自动按**同名文件**匹配 VTT / LRC（忽略 `.zh`、`.ja`、`.chs`、`.en` 等语言后缀和 `[CV：…]` 标记）；语言标签自动识别（中文、中文（繁）、日本語、English、한국어 等）。
- VTT：`WEBVTT` 头、`NOTE` / `STYLE` / `REGION` 块、cue id、cue settings、`<v 讲述者>`、`<i>` / `<b>` 等内联标签、`&amp;` 等实体、多行 cue。
- LRC：`[mm:ss.xx]` / `[mm:ss.xxx]`、一行多个时间戳、同一时间戳的原句+译文合并为双语字幕、`[offset:]`、增强歌词字级时间标签、元数据行忽略、末句结束时间用音频时长推断。
- 自动识别 UTF-8（含 BOM）、UTF-16、GB18030/GBK、Shift_JIS、Big5 等常见旧字幕编码。
- 字幕管理：每个音频可有多条字幕，设为默认、删除、添加；播放页可即时切换。内嵌 `USLT` 时间轴歌词会识别为“内嵌歌词”。
- 逐句高亮、自动滚动字幕列表、专注大字模式、点击任意字幕跳转、单句循环。

### 播放
- 播放/暂停、上一首/下一首、前进/后退 10 秒、拖动进度（迷你条 + 播放页）。
- 倍速 0.5×–2.0×、音量、静音、随机播放、播放全部；队列在播放过程中保持。
- Media Session 系统媒体控制（PWA/桌面浏览器与 Windows WebView2；安卓端另提供前台通知的暂停按钮）。
- 快捷键（焦点不在输入框/按钮上时）：空格播放/暂停，←/→ 后退/前进 5 秒，↑/↓ 音量，`L` 单句循环，`F` 收藏，`/` 聚焦搜索，`Esc` 收起播放页/关闭弹窗。
- 响应式布局：桌面双栏 + 底部迷你播放器，手机为抽屉式分类、两列卡片、全屏沉浸播放页。

![手机音频库](docs/screenshots/06-mobile-library.jpg)

## 快速使用

1. 打开应用，点击“导入音频”，选择 MP3 / M4A / FLAC / WAV / OGG 文件（可多选）。
2. 点击字幕按钮导入 `.vtt` / `.lrc`；最省事的方式是把音频和字幕放同一个文件夹，使用“导入文件夹”或全选后拖进去。
3. 点击封面播放；点击标题进入带字幕的播放页。底部迷你播放器可随时点开播放页。
4. 在播放页点“耳边”打开左右耳平衡与睡眠定时；点“管理”进入多选批量编辑。
5. 想按声优/标签分类：卡片上的声优或标签可点击筛选；也可在卡片的“⋯ → 编辑信息”里手动填写。

示例素材在 [`samples/`](samples/)：8 首 40 秒的**合成音频**（柔和正弦波/粉红噪声，不是真人语音）、8 张暗紫色唱片封面、7 条原创 VTT/LRC 字幕（其中 `海边的信` 是中日双语 LRC，`雨后的耳语` 含 VTT 讲述者标签，`雨后森林` 故意不带字幕）。它们只用于演示导入、匹配和截图，均非版权素材。

## 截图

| 首次打开 | 字幕列表 |
| --- | --- |
| ![首次打开](docs/screenshots/01-onboarding.jpg) | ![字幕列表](docs/screenshots/04-player-transcript.jpg) |

| 手机播放页 | 图标（最终选定的夜蚀光环） |
| --- | --- |
| ![手机播放页](docs/screenshots/07-mobile-player.jpg) | ![图标](docs/app-icon.png) |

> 背景插画由用户提供，仅用于当前应用；如果要把这个应用公开发布或分发，请自行确认插画的授权。图标为原创程序绘制，无外部素材。

## 与“轻量、本地、快”有关的实现

- 前端没有框架、没有打包器、没有外部字体/脚本请求：`index.html` + `styles.css` + 5 个手写 JS 文件，首次加载只拉这些本地文件、背景图与图标。
- IndexedDB 打开时只读取音频元数据（标题、声优、标签、大小、时长等），音频 Blob、字幕时间轴、封面都在真正需要时再读，进入书架不会把所有音频/歌词载入内存；封面用 `IntersectionObserver` 懒加载。
- Service Worker 在首次访问后预缓存全部静态资源，断网也能打开；设置项和书架数据放在本机。
- Android 壳只有约 2.1 MB（没有 AndroidX/Gradle 依赖，直接使用系统 WebView + 平台 API）；Windows 壳是 WebView2 + 一个很小的 WinForms 程序（由于自带 .NET 运行时，压缩包约 64 MB，运行时本身不安装额外依赖）。
- PWA 没有账号、广告、分析和远程 API。

## 技术结构

```
www/                     纯前端应用（同时被 Windows / Android 壳复用）
  index.html, styles.css
  js/utils.js, subtitles.js, id3.js, db.js, app.js
  sw.js, manifest.webmanifest
  icons/                 最终图标 + 背景图
windows/                 WinForms + WebView2 桌面壳（.NET 8）
android/                 原生 Android WebView 壳（Java，无 AndroidX）
  app/src/main/java/...  MainActivity / AssetServer / PlaybackService / MediaActionReceiver
  app/src/main/res/      自适应图标、主题、通知图标
scripts/                 build-windows.mjs / build-android.mjs / serve.mjs
tools/                   资源生成/样例生成脚本；工具链与下载缓存不入库
tests/                   解析单测 + 浏览器端到端测试 + Windows 启动验证
docs/                    截图、图标预览
samples/                 合成示例音频 / VTT / LRC / 封面
dist/                    构建产物
```

### 基本数据模型

- `tracks`：`id, title, voiceActor, tags[], duration, favorite, playCount, addedAt, defaultSubId, hasCover, audioSize, …`
- `subs`：`id, trackId, name, format, label, cueCount, source, addedAt`
- `subData`：`{ id, cues: [{ start, end, text }] }`
- `blobs`：`audio:<trackId>`、`cover:<trackId>`

### 构建

环境要求（构建时）：

- Windows 壳：.NET 8 SDK（项目自带 WebView2 NuGet 包引用）；本仓库用 `tools/dotnet` 缓存 SDK 时脚本会自动使用。
- Android 壳：JDK 17 + Android SDK（platforms/android-35、build-tools/35.0.0）；脚本优先找 `tools/jdk/jdk17` 和 `tools/android-sdk`，否则用 `JAVA_HOME` / `ANDROID_SDK_ROOT`。不需要 Gradle。
- 仅运行 `npm install` 是为了 E2E 测试里的 `playwright-core`（用本机 Edge/Chrome，不下载浏览器）。

```bash
# PWA 本地开发 / 安装
npm start                       # http://127.0.0.1:4173/

# 单元测试（字幕解析、ID3、工具函数）
npm test

# 浏览器端到端测试（导入、播放、字幕、ASMR 功能、离线、删除，并更新截图）
npm run test:e2e

# Windows 成品
npm run build:windows           # → dist/MimiPlay-1.0.1-Windows-x64.zip

# Android 成品
npm run build:android           # → dist/MimiPlay-1.0.1.apk
```

- `scripts/build-android.mjs` 会在系统临时目录里用纯 ASCII 路径暂存输入，因为 Windows 版 `aapt2` 对中文路径有编码限制；签名密钥保存在 `android/keystore/mimi-release.jks`（首次构建生成，更新 APK 必须保留同一个密钥）。**该密钥目录已加入 `.gitignore`，不会提交到仓库**；参与发布构建的人需在本地安全保存它。
- 如果要在离线环境构建 Windows 壳，`tools/nuget-local` 里的 5 个 `.nupkg` 足够；脚本会用 `RestoreSources` 指向它。
- `tools/make_icon_variants_violet.py` 与 `tools/make_final_icons.py` 保留了图标设计生成过程；`tools/make_samples.py` 生成示例素材。

## 验证记录

本次构建中实际执行并通过：

- `npm test`：8 个单元测试通过（LRC/VTT 解析与边界、ID3v2.3/v2.4、ID3v1 回退、TXXX/封面/USLT、文件名与语言标签匹配、GBK 字幕回退等）。
- `npm run test:e2e`：通过。覆盖 8 首音频 + 7 条字幕导入、ID3 声优/标签、LRC 同步、VTT 讲述者标签、字幕列表与点击跳转、单句循环、左右耳平衡（Web Audio 上下文运行且音频继续播放）、睡眠定时 UI 与“播完当前音频”真实暂停、夜间暗度、搜索/声优/标签/收藏/列表/排序、编辑与标签快捷项、批量编辑、Service Worker 离线刷新与数据持久化、删除音频；控制台/页面错误为 0。
- Windows 壳：已实际启动 `dist/windows/MimiPlay/MimiPlay.exe`，通过 WebView2 远程调试确认加载了 `https://app.mimiplay.local/index.html`，页面标题为 `MimiPlay · ASMR 助眠音频播放器`；启动日志显示导航成功。
- Android APK：已用 `apksigner verify` 校验 v2/v3 签名通过；`aapt2 dump badging` 校验包名 `com.mimiplay.asmr`、`minSdk 24`、`targetSdk 34`、`versionCode 2`；资源与 assets 已打包。
- Android 真机反馈：1.0.0 在用户的手机上打开后显示 `位于 https://appassets.mimi.local/index.html 的网页无法加载：net::ERR_HTTP_RESPONSE_CODE_FAILURE`。据此已把本地页面域名改为 WebViewAssetLoader 的标准形态 `appassets.androidplatform.net/assets/www/`，并把响应改成官方同样使用的三参数 `WebResourceResponse`；同时加入主文档加载失败时自动切换到 `127.0.0.1` 回环资源服务的兜底。**本构建环境的安卓模拟器因目录权限限制无法启动，所以 1.0.1 仍未由本机完成真机复测**；APK 本身已重新编译、签名并通过结构校验。

## 已知限制与注意

- WMA、部分 AAC/DRM 音频或系统 WebView 不支持的编码无法播放；以浏览器/WebView 实际解码能力为准。导入时会尝试探测时长，失败则显示 0:00。
- 左右耳平衡是“衰减较弱一侧声道”的平衡，不是重新混音/重录双耳声场；不会改变音高和语速。
- 睡眠定时依赖页面计时器；在安卓上如果系统深度冻结 WebView 或极端省电策略介入，暂停可能会晚于设定时间几秒到几十秒。
- 安卓首次选择文件时系统选择器使用 `*/*`，因此会显示所有文件；应用会按扩展名过滤音频和 VTT/LRC。
- 浏览器版的数据属于当前浏览器配置文件；清除站点数据/卸载 PWA 会删除书架。Windows 版数据在 `MimiPlayData`，备份时请一起备份。
- 安卓 APK 当前使用自签名密钥（本地生成于 `android/keystore/mimi-release.jks`，不提交到仓库，密码在构建脚本默认值里）；只适合自用/测试，不要把这个密钥当作正式发布密钥。
