# personal-website

一个使用 HTML5、CSS3 和原生 JavaScript 的个人展示网站。首页保留项目展示、AI 工具箱和联系方式，并链接到独立的个人介绍与工作经历页面。

## 文件说明

| 文件 | 作用 |
| --- | --- |
| `index.html` | 管理网页的文字和结构，包括各个栏目、项目卡片和链接。 |
| `styles.css` | 管理纸艺主题、排版、胶带纸卡和手机布局。 |
| `paper-headphones.jpg` | 首页的原创纸艺耳机和波形插画，作为本地静态资源加载。 |
| `script.js` | 共用手机导航、键盘关闭、首页定位提示和项目分类筛选。 |
| `about.html`、`about.js` | 个人介绍、专业能力和教育资料。本机教育编辑器可保存学校、学历和毕业时间。 |
| `experience.html` | 用五张工作经历卡片记录各方向的业务背景、职责与方法。 |
| `profile-edit.js`、`resume.html`、`resume.pdf` | 逐字段本机编辑、可维护的简历排版源文件和可下载的站点 PDF。 |
| `audio-lab.html`、`audio-lab.js` | 本地音频播放器、波形、带权人工评分、时间点记录及 CSV 导出。 |
| `video-lab.html`、`video-lab.js` | 双视频对比、共同进度、关键帧记录、人工评分和报告导出。 |
| `av-quality.html`、`av-quality.css`、`av-quality.js` | 独立声质工作台，提供视频上传、全轨与选区检测、试听、人工复核和报告。 |
| `av-quality-worker.js`、`av-quality-dsp.js`、`av-quality-charts.js` | 分别负责离线解码、分块信号分析和图表绘制。 |
| `av-quality.test.mjs`、`av-quality-fixtures.cjs` | 信号算法测试及可复现的合成视频生成脚本。 |
| `annotation-data.js`、`annotation-workbench.js`、`annotation.css` | 三个现有工作台共用的三级标签、规则模板、绝对时间轴、复核编辑与导出。 |
| `annotation-model-worker.js`、`annotation-vision-worker.js`、`annotation-models.js` | 在 Worker 内执行音频与视觉模型，按需下载固定版本权重。 |
| `annotation-video.js`、`annotation-comparison.js`、`annotation-reporting.js` | 视频采样帧指标、A/B 证据汇总、现有质量中心与 Benchmark 的标注统计。 |
| `quality.html`、`quality.js` | 数据质量仪表盘、批次趋势、Bad Case 库、CSV 导入和质量报告。 |
| `benchmark.html`、`benchmark.js` | 评测设置、人工评分记录、Good/Bad Case、同条件模型对比和 Benchmark 报告。 |
| `toolbox.html`、`toolbox.js` | 评分计算器、Bad Case 分类工具及已有工作台入口。 |
| `lab.css`、`lab.js` | 工作台共用的界面样式、本地保存、文件检查和导出工具。 |
| `README.md` | 介绍项目并记录如何预览、编辑和发布。 |

## 在本机预览

1. 登录有仓库访问权限的 GitHub 账号，打开仓库主页。
2. 点击 **Code → Download ZIP**，下载并解压到一个文件夹。
3. 双击解压后文件夹里的 `index.html`，它会在浏览器里打开。请将 `styles.css` 和 `script.js` 与它放在同一目录。
4. 缩窄浏览器窗口，试试手机菜单。点击项目区的分类和各卡片的「查看项目摘要」。

声质工作台需要 HTTP 本地服务器或 HTTPS。已安装 Python 时，可在解压后的站点目录运行 `python -m http.server 8000 --bind 127.0.0.1`，再访问 [本机预览](http://127.0.0.1:8000/)。站点仍可直接部署到静态托管，无需 npm 构建。

## 纸艺界面

界面借鉴了参考图的撕纸边缘、暖白底色和胶带卡片。首页耳机插画使用内置 ImageGen 生成，项目中使用压缩后的 JPEG。各工作台继续共用可读性优先的表格、表单与图表样式。[设计参考](https://www.pinterest.com/pin/588775351333447608/)

<details><summary>主视觉生成提示词</summary>

> Generate an ORIGINAL editorial paper-collage illustration for the hero background of a Chinese personal AI audio and data evaluation portfolio. Wide landscape 3:2 framing. Full edge-to-edge torn handmade paper layers, tactile visible pulp fibers, matte, flat-lit photographed craft paper. Color palette warm unbleached ivory #f5ead4, ink cobalt and denim blue #214e7a and #3f72a2, muted ochre #d0a64b and a little sage #617057. Understated and mature. A single large over-ear headphone silhouette assembled from torn dark indigo and cream paper, located entirely on the RIGHT side; clearly recognizable two ear pads and curved band, no face, no anthropomorphic figure. A horizontal torn strip underneath on the right shows an abstract irregular audio waveform made from hand-cut pale dashes, plus one tiny neutral data-grid scrap. Balance with a broad layered ochre/ivory paper area on the left without focal objects, so a webpage will later place its heading over that side. Strong diagonal paper overlaps, clear silhouettes, restrained composition. Color fields should fill the whole canvas; no visible frame, no webpage mockup. No lettering, numerals, handwriting, logos, emojis, mascots, watermarks, or labels. Do not recreate or imitate any mascot or branded asset.

</details>

## 音频评测工作台

从首页 AI 工具箱进入。选择不超过 30 MB 的 MP3 或 WAV，使用浏览器播放器试听和定位。六项评分范围为 0–5，允许半分；权重为 0 时不纳入，空白评分不计入。总分是已评分项目的加权平均。音画一致性不适用时可留空。使用「插入当前时间点」在问题栏记录播放位置。评分、权重和备注保存到当前浏览器，媒体文件留在本机，换样本时可手动清空旧评分。完成后可下载 CSV。

待测与参考音频分别加载。两段就绪后，可从当前时间点切换试听；目标样本更短时定位到末尾。记录评测人员、轮次、时间与 Good/Bad Case 标签后点击「保存评测轮次」，最多保留 60 轮。留空时间时使用本机当前时间。历史支持按标签、人员和样本筛选，以及按时间或分数排序。历史报告的跨轮均值将各轮总分等权汇总，单轮仍按各自配置的维度权重计算。载入历史只恢复文字和评分，音频需重新选择。

## 原有工作台自动标注

### 一、信号检测与人工复核

- 在「AI 音频评测工作台」上传 MP3 或 WAV，选择 A（待测）或 B（参考）。可直接标注完整音轨，也可在指定片段中输入起止秒数。规则复用音质检测的源采样率 PCM、Peak、RMS、静音、底噪及 FFT，增加持续音量阶跃规则。疑似削波失真、电流声、爆音和频谱异常均有样本或分析窗时间及实际依据。软失真、未知噪声来源、LUFS、真峰值仍需额外仪表或人工判断。
- 在「音视频基础音质检测」运行现有完整音轨或指定片段检测。报告在原有波形与异常事件之外，自动生成结构化三级标签。修改时间和复核结论会保留原始自动记录。选中标签可定位到原媒体；填写复核起止时间后可试听和循环。浏览器无法预览当前视频时，这一页可用已有的 WAV 选段试听。
- 标注列表可新增、编辑、删除、批量确认，可按输入起点拆分同一条标注，也可合并同标签的非转写区间。撤销和重做保留本次页面编辑栈。规则原始记录与人工修改分别保存在报告里，人工最终状态为待复核、确认正确、修改后通过、驳回误报或无法判断。
- 「标注模板与规则设置」提供通用、严格和本机自定义。JSON 中的 `labels` 管理三级名称、定义、正反例、严重度和 0–10 权重，`thresholds` 管理 PCM 与画面规则阈值，`version` 和 `prompt` 随报告保存。自由 Prompt 用于任务留档和辅助核对，固定检测器使用其训练类别或显式候选词。修改规则后请使用新的版本名。

### 二、浏览器模型

| 入口 | 实际输出 | 适用范围 |
| --- | --- | --- |
| 音频「Whisper 转写」 | 多语种 ASR、按段时间戳、SRT/WebVTT | 一次最多 60 秒，可在选区内运行。语种由模型在转写时选择，独立语种标签尚未启用。 |
| 音频「识别声音事件」 | AST AudioSet 的真实多标签及独立 sigmoid 输出 | 10 秒窗口、5 秒步长。在同一时间可标出多类声音。窗口边界为粗定位；声音分离、情绪及个性化音色相似度未启用。 |
| 视频「检测人物和物体」 | DETR 的 COCO 类别、框和模型分数 | 在检测范围等距取最多 3 帧，处理抽中的帧。 |
| 视频「生成关键帧 Caption」 | ViT-GPT2 单帧英文描述 | 用于辅助核对画面中的场景、人物和可见动作。量化权重合计约 246 MB。 |
| 视频「分析关键帧与候选描述」 | CLIP 对同组候选作图文相对排序 | 输入 2–4 条候选，建议英文及不同的可见场景。相对得分随候选变化，人工需结合完整视频复核。 |

Whisper、AST、DETR、ViT-GPT2、CLIP 使用 Transformers.js 与浏览器 WASM。首次调用会下载公开运行文件和模型权重。可取消模型任务；网络、内存或解码失败时，页面提示失败，仍可使用规则检测和人工功能。模型值来自各自输出，只有适用的分类记录展示模型分数。样本、转写和画面留在浏览器，无服务端推理、API Key 或默认媒体上传。[Whisper](https://huggingface.co/Xenova/whisper-tiny) · [AST AudioSet](https://huggingface.co/Xenova/ast-finetuned-audioset-10-10-0.4593) · [DETR](https://huggingface.co/Xenova/detr-resnet-50) · [ViT-GPT2](https://huggingface.co/Xenova/vit-gpt2-image-captioning) · [CLIP](https://huggingface.co/Xenova/clip-vit-base-patch32)

### 三、视频采样与 A/B 评价

- 「AI 视频评测中心」沿用 A/B 上传、同步播放和关键帧记录。画质规则以视频亮度、拉普拉斯细节能量、相邻帧差、直方图差和亮度方向反转检测黑帧、模糊、曝光、重复画面、闪烁和疑似切换。最长每次取 480 个采样帧，最快 4 fps。短于采样间隔的异常可能漏检。人物变形、物理异常、主体长期一致性、精确景别、镜头运动及音画同步自动分析未启用。
- 在 A/B 区保存原始 Prompt，可另填模型输出语言的可见内容词。工作台显示关键词在转写、物体、声音事件、关键帧 Caption 或 CLIP 首选候选中的证据和时间。填写 TTS 参考文本后可比较与 Whisper 转写的编辑错误率（英文等按词，连续汉字及日韩字符按字符拆分）。统计包含模型转写误差，发音质量、音乐或音效生成质量、服化道、表演、自然度和综合质量仍由人工评审。
- GSB 默认方向为 A 相对 B。用相同模板和可比范围分析 A 与 B 后，可配置 Same 的风险点/分钟容差与转写错误率百分点容差。风险指标以高/中/低分别记 3/2/1 点并乘标签权重，按实测分钟归一化。相反的信号与转写证据会返回无法判断。规则测量、模型证据和人工最终判定分开导出，建议不会自动填进最终结论。

### 四、报告和联动

工作台导出带绝对毫秒的 CSV、JSON、JSONL。转写可另导出 SRT 和 WebVTT，驳回复核的转写行不进入字幕。报告含原媒体标识、范围、版本、原标签数据、人工改动、评分和适用的 GSB。制作者可修订字幕文本，模型原文仍在报告中。本机标注历史最近保留 24 份，重新分析会新建记录；恢复试听时应重选同一源文件。

数据质量中心和 Benchmark 在原网页读取本机标注，或导入最多 5 MiB 的标注 CSV、JSON、JSONL。同编号的报告只计一次。可查看总量、已复核、直接通过、人工修改、驳回、标签与高严重度确认案例的分布、模型版本及平均处理时长；Benchmark 另外统计人工 GSB。「直接通过率」分母为已复核数，表示人工复核结果。

### 五、测试与 Cloudflare

运行 `node --test av-quality.test.mjs annotation.test.mjs` 测试已知信号、时间、编辑与导出。实际操作可以先用剪辑工具生成一段含黑场、重复场景和短削波的样本，比较全段与片段的同一事件是否保留原媒体时间。再用一段带参考文本的语音分别测试 Whisper 和声音事件，核对字幕时间。最后选同一模板跑 A/B，再在质量中心与 Benchmark 导入标注报告核对复核统计。

本次 13 项 Node 测试通过。Edge 独立验收使用公开的 JFK 语音、猫叫音频和猫照片制作的短视频，核对了 Whisper 段、AST 标签、DETR 检测、Caption 和 CLIP 候选排序。规则用合成削波及黑场验证，另测试了 A/B 人工结论、三种报告导入去重、旧工作台回归和移动宽度。

保持原有静态站点，无需 Vite、Node 服务端、Pages Functions 或环境 Secrets。已通过 Wrangler 的 Cloudflare Pages 本地预览测试选片检测、绝对时间、复核和导出。部署时应随静态站点一起上传新的 JavaScript、Worker、CSS 和改动后的 HTML。从本机运行时，请用前文的 HTTP 预览方式。现有 Cloudflare Pages 项目采用 Direct Upload，GitHub 合并不会自动更新线上站点。

## 视频评测中心

上传两个浏览器支持的 MP4、WebM 或 Ogg 视频，每个文件不超过 100 MB。开始时可单独操作两个播放器。勾选「同步播放进度」后，用共同的播放按钮和进度条对比，两段播放到较短视频的结束位置。同步时只播放 A 的声音。截图前可填写备注，单张截图可在当前会话下载，时间码和文字记录保存在本机。对两个样本分别填写评分，报告按共同评分的维度计算 A − B 平均差值，并可导出 TXT 或 CSV。

同步状态下点击「截取同一时间点」，工作台会暂停并对齐两个播放器，生成含时间码的 A/B 拼图。新增服化道美感、人物表演生动性和配乐及音效评分。镜头语言对比、两段各自优劣及原因、综合评价随评测草稿保存，并写入两种导出格式。

## Audio & Video Quality Lab

### 检测与复核

1. 在首页 AI 工具箱点击「打开音质检测」。拖入或选择一个 MP4、MOV、WebM，等待时长、分辨率与音轨信息。默认音轨优先，无默认标记时使用第一条。无音轨时仍可预览受浏览器支持的视频。
2. 点击「完整音轨检测」分析完整音轨。也可以在读出媒体信息后直接指定片段，无需先跑全轨。输入原视频的起止秒数，或拖动两个范围滑块。选择精度为 1 毫秒，终点须大于起点且不晚于视频终点。点击「试听选区」或「检测选中片段」。同一视频可以连续检测多个选区。
3. 用波形、缩放时间轴、分段 RMS 和 Peak 曲线、FFT 频谱核对异常位置。点击波形标记或列表中的「查看」定位，使用「试听事件前后」听事件上下文。若浏览器无法播放该视频编码，工作台可离线解码同一音轨的 WAV 试听片段。
4. 为异常选择待复核、确认问题、驳回误报或暂无法判断，可填写人工问题类型、严重程度及备注。下方提供六维 1–5 分的加权人工评分。空白分数或零权重维度不参与综合分。人工结论与自动指标独立记录。
5. 可导出 CSV 或 JSON。报告包括源媒体与检测范围、算法及指标、异常事件和人工复核。每条事件包含毫秒和样本位置，可追溯原视频绝对时间及选区相对时间。最多保存 8 份本机报告。历史仅存报告与人工记录，重新试听需选择原始视频。

### 自动分析口径

| 检测项 | 数据依据与判读 |
| --- | --- |
| 削波 | 保留逐声道样本峰值和接近满幅的计数、比例。绝对幅值达到 0.999 且连续至少 3 个样本时记录区间。 |
| 底噪 | 用与活跃段有至少 10 dB 对比的低能量参考窗估计 RMS；参考窗合计至少 0.45 秒。参考不足时不填底噪数值。根据参考频谱给出高频嘶声、低频持续成分或 50/60 Hz 及其谐波线索。 |
| 爆音 | 检查 10 ms 窗内能量变化、相邻样本差分、窄脉冲与局部峰值，事件时间定位到样本。鼓点、剪辑及其他正常瞬态也可能触发。 |
| 电平与动态 | 汇报全段 Peak、RMS、dBFS、分段趋势及活跃窗 P95 − P10。连续至少 750 ms 的高低电平使用工程阈值。 |
| 静音及中断 | 以 −60 dBFS RMS 为静音候选。短暂低能量且前后有活跃音频时提示疑似中断和恢复，长静音单独报告。停顿是否符合内容需人工确认。 |
| 频谱 | 使用 Hann 窗 FFT，报告频带能量、主峰频率、电平和频率分辨率，并分开显示低能量参考频谱。 |

FFmpeg.wasm 在独立 Worker 中解析媒体并解码。解码输出是按源采样率与声道数保留的 32 位浮点 PCM，经 Emscripten 虚拟输出设备分块送入分析器。时间对齐依据音轨时间戳，必要时填补间断。片段模式只将所选区间内的样本加入统计，解码器可读取前序数据以维持时间精度。报告保留实际分析帧数及样本区间。电平为样本 Peak 和 RMS，LUFS、真峰值、软削波识别与主观音质请用对应仪表或人工听审。[FFmpeg.wasm](https://ffmpegwasm.netlify.app/docs/getting-started/usage/) · [FFmpeg 时间同步参数](https://ffmpeg.org/ffmpeg-resampler.html)

文件上限为 220 MiB、30 分钟，源音轨须在 8–192 kHz、1–8 声道之内。单次最多分析 3.6 亿个声道样本。手机或内存较少的设备建议先使用短片段。第一次处理需从 CDN 读取固定版本 FFmpeg.wasm 运行文件（约 32 MB），请求只下载解码器资源，源视频在浏览器本地读取。可取消检测，取消或失败后可以重试。受浏览器编码支持和媒体时间轴影响，视频画面跳转受可寻址帧位置限制，报告中的异常时间来自 PCM 样本。

### 可复现验收

可用 Node.js 运行 `node --test av-quality.test.mjs`，检验已知振幅、频率及时间的合成 PCM。把 [固定版本的 UMD 运行文件](https://cdn.jsdelivr.net/npm/@ffmpeg/core@0.12.10/dist/umd/) 中的 `ffmpeg-core.js` 和 `ffmpeg-core.wasm` 下载到 `ffmpeg-core` 文件夹，然后运行 `node av-quality-fixtures.cjs ffmpeg-core fixtures` 生成以下合成视频。所有这些文件都用于测试。

| 样本 | 可核对项 |
| --- | --- |
| `clean.mp4`、`clean.webm` | 离线解码已知正常单音，检查音轨信息、FFT 主峰、无削波和参考不足时的底噪提示。 |
| `known-issues.mov` | 8 秒、48 kHz 单声道，含约 1.000 秒起的削波、1.750 秒起的短缺口、2.750 秒单样本脉冲、50 Hz 及谐波与长静音。 |
| `offset.mov` | 音轨在 0.500 秒开始，0.000–0.400 秒应为静音。 |
| `silent-video.mp4` | 文件包含画面，音轨数为零。 |

用 `known-issues.mov` 分别跑全轨与 2.500–3.000 秒选区，核对脉冲在原视频约 2.750 秒、选区内约 0.250 秒。再连续检测另一个不含该脉冲的选区。用非视频文件和超过 220 MiB 的文件验证拒绝提示。选择异常测试定位、试听及复核，刷新后核对保存状态和加权分，并用两个导出格式确认坐标和自动、人工记录。真实素材可用一段同时包含说话、停顿和明显干扰的视频，先听出一个可定位的问题，再重复全轨与片段检测，核对同一事件的绝对时间、相对时间及规则依据。若该信号未触发阈值，则以人工复核记录为准。

本次在 Edge 验证了三种容器的解码、无轨提示、格式与体积限制、连续选区、视频定位与片段停止、离线 WAV 试听、保存和导出。320、390、1440 像素宽度下页面没有整体横向溢出。取消测试核对了 Worker 终止与媒体 Blob URL 释放，尚未覆盖 30 分钟文件的长期内存压力。

## 数据质量分析中心

下载模板并使用 UTF-8 保存 CSV。必填列是 `id`（唯一编号）、`batch`（批次）和 `status`（`pass` 通过、`fail` 不通过、`pending` 待审核）。可选列是 `error_type` 和 `description`。最多 2 MB、10,000 条数据。校验通过后，导入会替换上一份本机质量数据。通过率只使用已审核样本作分母，待审核计入总量。Bad Case 来自不通过记录，可按批次、问题类型、供应商及关键词查找。查看 Demo 不会覆盖本机数据，示例报告及 CSV 都会标明 Demo。

新版可选列包括 `review_date`（`YYYY-MM-DD`）、`supplier`、`root_cause`、`review_action`。首日取最早有审核结果的日期，次日取下一日历日。批次优先按最早有效审核日排序，无日期批次保留 CSV 先后顺序。爬坡变化比较首个和最新的已审核批次，最近批次合计通过率用审核数加权。滑坡预警只比较达到最少审核数的相邻批次，默认下降阈值为 8 个百分点、每批最少审核 5 条。错误占比以不通过样本为分母。案例复盘可以编辑人工归因和复核动作，内容随 CSV 和报告导出。Demo 复盘只在本次会话展示。

## Benchmark 与评测工具箱

在 Benchmark 的「评测设置」中分别维护维度、测试集、Prompt 和评分标准。建议在名称中注明版本，对有变化的标准建立新版本。可以录入 0–5 的人工评分，登记样本编号，并为 Good Case 或 Bad Case 添加备注。删除设置前请先移除相应评测记录的引用。

Benchmark CSV 必填列为 `id`、`model`、`dimension`、`test_set`、`prompt`、`rubric`、`score`。可选列为 `sample_id`、`case_type`（`good`、`bad` 或空白）、`notes`、`source`（示例填写 `Demo`）、`dimension_detail`、`test_set_detail`、`prompt_text`、`rubric_detail`。可导入最多 2 MB、10,000 条记录。成功导入会替换原评分记录并补充相关设置，同名设置出现冲突说明时会拒绝导入。导出 CSV 包含评分记录和它们所引用的设置，未引用的设置仍保存在当前浏览器。模型图表固定四项评测条件，显示平均分与样本条数，报告还会汇总该条件下的 Good/Bad Case。

可选的新列为 `submetric`、`submetric_detail`、`submetric_weight`、`dimension_weight`、`test_version`、`test_version_detail` 和 `root_cause`。二级指标和版本名称在各自类型中应唯一，并归属于一个一级指标或测试集。未标版本的数据单独比较。模型横比先取共同覆盖指标的各自均分，再按二级和一级权重汇总；共同二级指标存在时，同一父项的汇总记录不重复计入。权重 0 不参与计算，至少 3 个共同有效指标时可生成雷达图。Bad Case 归因由录入者填写，图表与报告仅统计标签为 Bad Case 的记录。既有 CSV 和本机记录仍可使用，缺省权重为 1。

「AI 评测工具箱」提供可配置的多维加权评分计算器和本机 Bad Case 分类记录。Prompt 管理、质量报告、音频评测和视频 A/B 功能可从同一个工具箱打开，直接使用对应的工作台。

## 本机数据与公开部署

浏览器本地存储按网站地址与浏览器隔离。下载后双击本地 HTML 可以使用页面和当前会话的功能，但不同浏览器对 `file://` 地址的本地存储处理可能不同，跨页和长期使用建议从同一个静态站点地址打开。更换设备或浏览器不会自动同步。音视频原文件与截图文件不会被保存进本地存储，也不会上传。关闭浏览器前可导出 CSV、报告和需要保留的截图。

## 专业化升级验收

| 范围 | 本次 Edge 验证 |
| --- | --- |
| 个人资料 | 字段独立编辑、恢复、刷新保留、日期顺序校验、PDF 下载与错误文件提示。 |
| 音频 | 加载本机 MP3 和 WAV、波形、同时间点试听、加权分、历史筛选、刷新和报告。 |
| 视频 | 本机 WebM A/B 播放和暂停、同步定位、单帧与 A/B 拼图、扩展评分及综合评价保存、CSV 导出。 |
| Benchmark | 旧 CSV 兼容、指标层级和权重、测试集版本隔离、雷达图、人工归因、报告与本机保存。 |
| 数据质量 | 首日次日、批次通过率、滑坡阈值、供应商对比、异常日期、案例复盘及 CSV 防公式注入。 |
| 共用体验 | 桌面与 320、390、768 像素布局、折叠菜单与 Escape、跨页链接、JavaScript 禁用提示、错误文件类型和大小、存储损坏与写入失败。 |

测试样本和评分为本地验收数据，未写入仓库。实际视频支持情况取决于浏览器对文件编码的支持。受浏览器存储空间限制时，页面会提示保存失败并允许导出当前数据。

也可以用 Git 克隆仓库，之后在浏览器打开该目录中的 `index.html`。预览无需安装依赖，也无需启动本地服务器。

## 补充个人内容

- 「关于我」默认显示已确认的教育经历及专业排名。展开「编辑本机教育资料」，可调整学校、专业、学历、日期、排名或课程。修改只保存在当前浏览器，「恢复发布内容」可清除本机草稿。
- 简介、核心技能、发展路径和工作经历可通过各卡片的「编辑此处资料（本机）」逐字段保存或恢复。更新发布内容时，修改 `about.html`、`experience.html` 及首页摘要。
- `resume.pdf` 是供网站下载的职业简历版，列有教育、任职与实习、项目成果和证书。更新时，修改 `resume.html` 后用浏览器按 A4 打印为 PDF，再替换 `resume.pdf`。选择的本机 PDF 只在当前页面会话生成下载链接。
- 更新项目成果时保留指标口径。Caption 的 90% 以上指数据核验准确率，视频相关性的 95% 以上指项目评测准确率。约 30 万量级的数据、18 个 BPO 团队和 100 家以上众包团队只对应 Caption 项目。
- 在 `project-list` 中补充实际项目。现有卡片的 `data-category` 与筛选按钮对应。`media` 代表音频或视频，`data` 代表数据或基准。
- 准备好公开邮箱后，可将 `index.html` 中的「邮箱待公开」替换为 `mailto:` 链接。
- 想调整颜色时，可以在 `styles.css` 顶部的 `:root` 中修改页面背景、文字和卡片颜色。

## 发布到 GitHub Pages

1. 在 GitHub 仓库打开 **Settings → Pages**。
2. 在 **Build and deployment** 中选择 **Deploy from a branch**。
3. 选 `main` 分支与 `/(root)` 目录，点击 **Save**。
4. 等待发布完成，在 **Pages** 设置中点击 **Visit site**，使用那里显示的网址。

本仓库当前为私有。GitHub Free 的 Pages 功能需要公开仓库，保留私有仓库时需要支持私有仓库 Pages 的方案，例如 GitHub Pro。公开发布后，访问者可以浏览网站，请先确认页面内容适合公开。[GitHub Pages 官方配置说明](https://docs.github.com/en/pages/getting-started-with-github-pages/configuring-a-publishing-source-for-your-github-pages-site)
