# dsh-ainews · AI 早茶 — 详细说明

> 面向使用者与维护者：它为什么长成一块画布、数据怎么流、坏了怎么修。

## 1. 它是什么

工作区里的一块 **canvas 视图**（`main` 槽位，由侧边栏 `sidebar.panellist` 的 `AI 早茶` 图标打开），
不是 dock 胶囊、不是浮层、不是网页：

- 一只蓝色小肥鱼（canvas 2D 手绘，参考桌面宠物小肥鱼的胖蓝鱼轮廓）在画布底部来回游；
- 本周 5 条 AI 新闻是漂在水里的纸船卡片——**点一条复制关键词**；
- 沙上放着今天的一张 AI 基础知识卡——**单击看答案、双击换一张**；
- 水草、气泡、光柱、波光都是同一块 `<canvas>` 画的，零图片、零外部字体。

## 2. 设计取舍

**用画布，不用面板。** 前两版把它做成输入栏胶囊，用户的原话是「界面做得跟网页似的」。
桌面宠物类插件的长处是「有一块自己的地方」：所以改用 `main` 槽位拿整块工作区，
用 canvas 画一个有生命的场景，信息（新闻、知识卡）成为场景里的物件。

**不新增页面路由。** 侧边栏图标 + `main` 槽位是 DSH 自己的面板机制（`PANEL_ID` 同时做
`sidebar.panellist` 的 `id` 和 `main` 的 `key`），没有 iframe、没有 `document.body`。

**画布只读一个本机路由。** 全宽面板不属于任何会话，没法跑 `/ainews` 命令，所以宿主注册
`GET /dsh-ainews/api/report`（`ctx.webServer.register`，exact 路由，`cache-control: no-store`），
`?next=1` 换一张知识卡。路由只读、无副作用，返回 JSON；画布每 30 分钟才真正抓一次源。

**插件不调模型。** 浏览、换卡、复制全部本地完成，**0 token**；摘要和追问交给用户在会话里
主动触发（读 `ainews_brief` / `ainews_learn`）。

**文案走宿主 locale。** 画布上的每个字都来自 `t`（`locale.register('ainews', {zh,en})`），
跟随 DSH 设置里的界面语言；`navigator.language` 只用于首帧兜底。

**交互不设按钮。** 新闻卡片本身就是按钮；知识卡单击/双击区分（220ms 定时器），
双击不会误触答案。复制成功时鱼吐一个泡泡，底部闪一行「已复制：Gemini」。

## 3. 数据流

```
[5 个公开 RSS] --fetch(8s timeout, ETag)--> [lib/feed.js 解析]
        --> [lib/cache.js: feeds/*.json, TTL 48h]
        --> [lib/rank.js: 7 天窗口 × 来源权重 × 主题 × 新鲜度]
        --> [index.js: buildReport()] --GET /dsh-ainews/api/report--> [client.js 画布]
        --> [/ainews、ainews_* 工具] --> 会话里的摘要/教学
```

排序公式（`lib/rank.js`）：

```
score = 来源权重
      × max(0.4, 1 - 天数/7 × 0.6)        # 新鲜度，超过 7 天直接出局
      × 主题加成                          # official / safety / model / open …
      × 关键词加成                        # 命中 AI 词表
```

同标题去重（归一化后保留分数最高的一条），再按分数 → 日期 → 标题稳定排序。

## 4. 信源

| 信源 | RSS | 说明 |
|---|---|---|
| Hugging Face Blog | `huggingface.co/blog/feed.xml` | 模型与数据集 |
| OpenAI News | `openai.com/news/rss.xml` | 官方发布 |
| Google AI Blog | `blog.google/technology/ai/rss/` | 官方研究 |
| MIT Tech Review | `technologyreview.com/feed/` | 媒体解读 |
| Hacker News | `news.ycombinator.com/rss` | 只收含 AI 关键词的条目 |

信源写死在 `lib/feed.js` 的 `SOURCES`，改列表只需改这一处。

## 5. 失败模式

| 场景 | 表现 |
|---|---|
| 单个源超时/404 | 该源标记 `failureLabel`，其余照常；画布顶部显示提示 |
| 全部源失败，但有缓存 | 照常显示缓存条目并列出 `failures`；只有无可显示内容才 `offline: true` |
| 命中 48 小时缓存 | `cachedOnly: true`，画布角标「本地缓存」——不联网是正常路径，不算失败 |
| 全部源失败且无缓存 | 画布显示「抓取失败」+ 原因，可点侧边栏再次打开重试 |
| 宿主没有 `webServer` | 插件照常注册工具与命令，画布显示加载失败提示（不影响会话） |
| 复制剪贴板被拒 | 底部闪「复制失败」，不抛错 |

## 6. 文件

```
index.js            工具、/ainews 命令、GET /dsh-ainews/api/report
client.js           画布视图：侧边栏图标 + main 槽位 + 2D 绘制 + 交互
lib/feed.js         RSS 抓取与解析
lib/rank.js         排序、去重、7 日热度
lib/cache.js        feeds/*.json 缓存（48h TTL，写失败降级内存）
lib/cards.js        40 张基础卡（5 个主题）
lib/keywords.js     关键词抽取（复制用）
locale/{zh,en}.json 插件市场标题/说明 + 画布文案
docs/DETAIL.*.md    你正在读的文件
```

## 7. 卸载与数据

不写 profile、不改 `cordis.patch.yml`；缓存落在 `<DSH home>/ainews/<profile>/feeds/`。
卸载不删缓存，重装后接着用。

## 8. 常见问题

**为什么点标题是复制而不是打开？** 打开外部链接会离开工作区；复制关键词后你可以直接粘贴到搜索或提问里。

**为什么单击才出答案？** 自查题的意义是先想一下；直接给答案就失去作用了。

**能换新闻源吗？** 改 `lib/feed.js` 的 `SOURCES`，其余无需动。

**为什么没有刷新按钮？** 重新打开面板就会取最新缓存；30 分钟内不会重复抓取。

## 译一条标题（本插件唯一的模型调用）

画布默认不花 token。每条英文标题右上角有一个 26×18 的「译」小片：

1. 点「译」→ `POST /dsh-ainews/api/translate`，请求体只有 `{"title": "..."}`。
2. 宿主先查 `<DSH home>/ainews/<profile>/translations.json`（按标题归档，最多 400 条）。
   命中就直接返回，不调用模型。
3. 没命中才调一次模型：系统提示要求「只输出译文、不解释、不保留英文」，
   `maxTokens: 220`，一条标题的典型花费在 **150–400 token**。
4. 译文写回同一张卡片，标题下方多一行中文；同时落盘，下次打开画布免 token。
5. 模型路径：插件配置 `translation.provider` / `translation.model` 优先；
   没配就自动取宿主 `llm.listProviders()` 里第一个能列出模型的 provider。
   没有可用模型时画布底部闪一行「翻译失败：no translation model is configured」，不白屏。

并发点很多条时，同一标题只有一个在途请求（single-flight）；失败不写缓存，可以再点一次。
