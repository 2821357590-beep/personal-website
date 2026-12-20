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
| `quality.html`、`quality.js` | 数据质量仪表盘、批次趋势、Bad Case 库、CSV 导入和质量报告。 |
| `benchmark.html`、`benchmark.js` | 评测设置、人工评分记录、Good/Bad Case、同条件模型对比和 Benchmark 报告。 |
| `toolbox.html`、`toolbox.js` | 评分计算器、Bad Case 分类工具及已有工作台入口。 |
| `lab.css`、`lab.js` | 工作台共用的界面样式、本地保存、文件检查和导出工具。 |
| `README.md` | 介绍项目并记录如何预览、编辑和发布。 |

## 在本机预览

1. 登录有仓库访问权限的 GitHub 账号，打开仓库主页。
2. 点击 **Code → Download ZIP**，下载并解压到一个文件夹。
3. 双击解压后文件夹里的 `index.html`，它会在浏览器里打开。请将 `styles.css` 和 `script.js` 与它放在同一目录。
4. 缩窄浏览器窗口，试试手机菜单。点击项目区的分类和各卡片的「查看记录计划」。

## 纸艺界面

界面借鉴了参考图的撕纸边缘、暖白底色和胶带卡片。首页耳机插画使用内置 ImageGen 生成，项目中使用压缩后的 JPEG。各工作台继续共用可读性优先的表格、表单与图表样式。[设计参考](https://www.pinterest.com/pin/588775351333447608/)

<details><summary>主视觉生成提示词</summary>

> Generate an ORIGINAL editorial paper-collage illustration for the hero background of a Chinese personal AI audio and data evaluation portfolio. Wide landscape 3:2 framing. Full edge-to-edge torn handmade paper layers, tactile visible pulp fibers, matte, flat-lit photographed craft paper. Color palette warm unbleached ivory #f5ead4, ink cobalt and denim blue #214e7a and #3f72a2, muted ochre #d0a64b and a little sage #617057. Understated and mature. A single large over-ear headphone silhouette assembled from torn dark indigo and cream paper, located entirely on the RIGHT side; clearly recognizable two ear pads and curved band, no face, no anthropomorphic figure. A horizontal torn strip underneath on the right shows an abstract irregular audio waveform made from hand-cut pale dashes, plus one tiny neutral data-grid scrap. Balance with a broad layered ochre/ivory paper area on the left without focal objects, so a webpage will later place its heading over that side. Strong diagonal paper overlaps, clear silhouettes, restrained composition. Color fields should fill the whole canvas; no visible frame, no webpage mockup. No lettering, numerals, handwriting, logos, emojis, mascots, watermarks, or labels. Do not recreate or imitate any mascot or branded asset.

</details>

## 音频评测工作台

从首页 AI 工具箱进入。选择不超过 30 MB 的 MP3 或 WAV，使用浏览器播放器试听和定位。六项评分范围为 0–5，允许半分；权重为 0 时不纳入，空白评分不计入。总分是已评分项目的加权平均。音画一致性不适用时可留空。使用「插入当前时间点」在问题栏记录播放位置。评分、权重和备注保存到当前浏览器，媒体文件留在本机，换样本时可手动清空旧评分。完成后可下载 CSV。

待测与参考音频分别加载。两段就绪后，可从当前时间点切换试听；目标样本更短时定位到末尾。记录评测人员、轮次、时间与 Good/Bad Case 标签后点击「保存评测轮次」，最多保留 60 轮。留空时间时使用本机当前时间。历史支持按标签、人员和样本筛选，以及按时间或分数排序。历史报告的跨轮均值将各轮总分等权汇总，单轮仍按各自配置的维度权重计算。载入历史只恢复文字和评分，音频需重新选择。

## 视频评测中心

上传两个浏览器支持的 MP4、WebM 或 Ogg 视频，每个文件不超过 100 MB。开始时可单独操作两个播放器。勾选「同步播放进度」后，用共同的播放按钮和进度条对比，两段播放到较短视频的结束位置。同步时只播放 A 的声音。截图前可填写备注，单张截图可在当前会话下载，时间码和文字记录保存在本机。对两个样本分别填写评分，报告按共同评分的维度计算 A − B 平均差值，并可导出 TXT 或 CSV。

同步状态下点击「截取同一时间点」，工作台会暂停并对齐两个播放器，生成含时间码的 A/B 拼图。新增服化道美感、人物表演生动性和配乐及音效评分。镜头语言对比、两段各自优劣及原因、综合评价随评测草稿保存，并写入两种导出格式。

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

- 在「关于我」页面展开「编辑本机教育资料」，可试填学校、学历和毕业时间。填写只保存在当前浏览器。若要公开这些信息，将确认后的文字更新到 `about.html` 中的 `school-value`、`degree-value` 和 `graduation-value`。
- 简介、核心技能、发展路径和工作经历可通过各卡片的「编辑此处资料（本机）」逐字段保存或恢复。本机修改不会更改 GitHub 上的默认内容。教育时间轴可分别填写入学和毕业月份。公司、学校和未确认日期的公开默认值留待补充。
- `resume.pdf` 采用已确认的职业资料。更新公开 PDF 时，修改 `resume.html` 后用浏览器按 A4 打印为 PDF，再替换 `resume.pdf`。选择的个人 PDF 只在当前页面会话生成下载链接。
- 在 `experience.html` 中填写经确认的工作成果。约 30 万量级的数据、18 个 BPO 团队和 100 家以上众包团队是 Caption 项目的协作范围。
- 在 `project-list` 中补充实际项目。现有卡片的 `data-category` 与筛选按钮对应。`media` 代表音频或视频，`data` 代表数据或基准。
- 准备好公开邮箱后，可将 `index.html` 中的「邮箱待公开」替换为 `mailto:` 链接。
- 想调整颜色时，可以在 `styles.css` 顶部的 `:root` 中修改页面背景、文字和卡片颜色。

## 发布到 GitHub Pages

1. 在 GitHub 仓库打开 **Settings → Pages**。
2. 在 **Build and deployment** 中选择 **Deploy from a branch**。
3. 选 `main` 分支与 `/(root)` 目录，点击 **Save**。
4. 等待发布完成，在 **Pages** 设置中点击 **Visit site**，使用那里显示的网址。

本仓库当前为私有。GitHub Free 的 Pages 功能需要公开仓库，保留私有仓库时需要支持私有仓库 Pages 的方案，例如 GitHub Pro。公开发布后，访问者可以浏览网站，请先确认页面内容适合公开。[GitHub Pages 官方配置说明](https://docs.github.com/en/pages/getting-started-with-github-pages/configuring-a-publishing-source-for-your-github-pages-site)
