# dsh-ainews · AI 早茶

<p align="center"><img src="docs/hero.gif" alt="AI 早茶画布：蓝色小肥鱼、新闻纸船与每日知识卡" width="760"></p>

> 工作区里的一块 canvas：一只蓝色小肥鱼游动的水族箱。本周 AI 新闻像小纸船一样漂在水里，
> **点一条就复制它的关键词**；沙上放着今天的一张 AI 基础卡，**单击看答案、双击换一张**。
> 没有按钮条、没有后台任务，**看新闻和翻卡片不花一个 token**。

[English](#english) · [详细说明](docs/DETAIL.zh.md) · [设计画布](../../../design/dsh-ainews/canvas.svg)

---

## 它能做什么

侧边栏多一个 `AI 早茶` 图标。点开后整块工作区变成一块 **720×∞ 的画布**，不是浮层、不是网页：

1. **新闻** —— 最近 7 天的 5 条 AI 新闻，按「来源权重 × 新鲜度 × 主题」排序，标出关键词、来源和日期。
   纸船卡片随水波轻轻浮动。**点任意一条即复制它的关键词**（没有命中词条时复制标题），
   小肥鱼吐一个泡泡、底部闪一行「已复制：Gemini」。
   卡片右上角的「译」是唯一的模型入口：**点一下，这一条标题译成中文**，一次一条、缓存复用，
   第二下不花 token。
2. **知识** —— 40 张 AI 基础卡按日期轮换，画在沙上：卡名、一句话解释、一道自查题。
   **单击卡片看答案，双击换一张**（220ms 内不区分单击，双击不会误触答案）。
3. **水族箱** —— 蓝色小肥鱼、水草、气泡、光柱都是本地 canvas 绘制，无图片、无外部字体。

界面文字跟随 DSH 的界面语言设置（不是浏览器语言）。窗口变宽变窄时画布按 devicePixelRatio 重排。

数据全部来自本地抓取：Hugging Face Blog、OpenAI News、Google AI Blog、MIT Tech Review、Hacker News
五个公开 RSS。抓取、解析、排序、缓存都在本机完成，所以画布本身 **0 token**。

## 什么时候才花 token

| 动作 | Token | 说明 |
|---|---|---|
| 打开画布 / 看新闻 / 换知识卡 / 复制关键词 | **0** | 本地计算 |
| 点一条的「译」 | 一次模型调用（约 150–400 token） | 只译这一条，标题级小请求，译文落盘复用 |
| 让智能体「把本周 AI 新闻讲给我听」 | ≈1.2k 输入 | 智能体读 `ainews_brief` 再总结 |
| 「考考我今天学的」/ 追问讲解 | 按对话长度 | 智能体读卡片/小测再出题 |

## 工具

| 工具 | 作用 |
|---|---|
| `ainews_brief` | 本周新闻摘要（10 行以内，带日期和关键词） |
| `ainews_learn` | 一张基础卡：一句话 + 类比 + 自查题 + 答案 |
| `ainews_quiz` | 从卡片里抽 1–5 道自查题 |
| `ainews_sources` | 每个信源的状态（条数、缓存、是否离线） |

命令：`/ainews`、`/ainews learn [主题|random|topics]`、`/ainews quiz [n]`、`/ainews sources`。
画布数据走本机只读路由 `GET /dsh-ainews/api/report`（带 `?next=1` 换卡），不经过模型。
翻译走 `POST /dsh-ainews/api/translate`，只在点「译」时触发一次。

## 安装

```bash
# npm 包（已发布 2.1.5；npm 上 dsh-ainews 与既有 dsh-ai-news 太像，故用 scope）
dsh plugin --profile <profile> add @krfenz/dsh-ainews@2.1.5
```

或在 DSH 的「插件」页 / 插件市场里按 git pin 安装（与市场条目同一份仓库）。依赖 `engines.dsh >= 0.2.2-rc.5`（需要 `main` 槽位与 `webServer`）。
卸载不删数据，重新装回来接着积累。

## 测试

```bash
cd plugins/fun/dsh-ainews
node --test "tests/*.test.js"
```

77 个测试：RSS 解析、排序去重、缓存与离线语义、卡片机制、wire 契约、路由 JSON、画布几何与绘制管线、翻译缓存与并发、中文文案。

## 关于

MIT。无账号、无网络上传、无遥测；只读公开 RSS，缓存落在 `<DSH home>/ainews/<profile>/feeds/`。

---

## English

A canvas area in the workspace: an aquarium with a chubby blue fish. This week's AI headlines
float as paper boats — **click one to copy its keyword**, or click its **ZH** chip to translate just
that headline (one cached model call); today's AI-basics card rests on the sand —
**click to reveal the answer, double-click for the next one**. Opening the canvas, reading headlines
and flipping cards cost **zero tokens**; tokens are only spent when you ask the agent to summarize
or quiz you from `ainews_brief` / `ainews_learn`.

Sidebar icon → full-area canvas view (registered through `sidebar.panellist` + `main`), painted with
the 2D canvas API: no images, no external fonts, host locale for all copy. Data comes from five public
RSS feeds, parsed, ranked and cached locally; the canvas reads `GET /dsh-ainews/api/report`.

See [docs/DETAIL.en.md](docs/DETAIL.en.md) for the design, the ranking formula and the failure modes.

更多插件 / More by krfenz: <https://krfenz.github.io/dsh-plugin-showcase/>
