# dsh-ainews · AI 早茶 — 设计规划

> 消遣型 DSH 插件：用一点 token，换「本周最前沿的 AI 新闻」+「今天一学 AI 基础」。
> 形态：输入栏 dock 面板 + 一块 7 日热度小画布，无独立页面、无后台任务、零配置。
> 状态：**已实现**（1.1.0）。设计画布不进插件包，放在工作区 `design/dsh-ainews/canvas.svg` / `canvas.png`。

---

## 1. 一句话定位

把「刷 AI 新闻」和「补 AI 基础」压缩成输入框旁边一个 ☕ 胶囊：
点开 → 看到本周 5 条要闻 + 今天一张知识卡 + 一条 7 日热度画布；
想看深一点，就让智能体把简报读给你（这时才消耗 token）。

## 2. 解决什么痛点

| 痛点 | 现状 | 本插件 |
|---|---|---|
| 想知道本周 AI 发生了什么 | 要开 5 个站、刷 timeline、信息过载 | 一个面板，5 条按热度排序，带来源和时间 |
| 想系统学 AI 基础 | 教程太长，不知从哪开始 | 每天一张卡：一句话 + 类比 + 自查问题 |
| 不想为「看一眼」付出代价 | 每次都要开网页 | 面板数据全部本地抓取/计算，**0 token** |
| 想深入但不想被信息淹没 | 直接搜一堆链接 | 让智能体把 Top5 压成 5 条要点 + 1 条趋势判断 |

## 3. 名字与形态

- 包名 `dsh-ainews`，中文名 **AI 早茶**（次选：AI 便利店、赛博读报机）。
- 输入栏胶囊：`☕ AI 早茶 ▾`，与 `AEGIS 守门`、`功德` 同一行（dock order 902）。
- 面板：`min(340px, 62vw)` 宽，`max-height: min(42vh, 320px)`，内部滚动，全部使用 `--dsw-alias-*` 主题色。
- 画布：面板内的 SVG「7 日热度条」，宽高自适应面板，**不弹窗、不 portal、不 fixed**。
- 无配置项：开箱即用；`/ainews sources` 可看信源状态。

## 4. 面板结构（三块）

```
┌ ☕ AI 早茶 · 第 49 周 ─────────────── × ┐
│ 本周热榜（7 天窗口）                      │
│ ● Gemini API 支持对话中途改指令  Google 12/3│
│ ● OpenAI×Anthropic 联合声明密码学弱点 12/5 │
│ ● Ash：面向边缘的 Physical AI 模型 HF 12/4 │
├ 画布 · 7 日热度 ─────────────────────┤
│ 一 二 三 四 五 六 日   （色深 = 条数）    │
├ 今日一学 · 注意力机制 ────────────────┤
│ 一句话：让每个 token 自己决定该看谁。      │
│ 自查：Q/K/V 里负责被匹配的是哪个？  换一张 │
├ [生成本周简报] [本周回顾] [换一张] ────┤
└ 数据抓取于 12/6 15:30 · 5 源 · 0 token ─┘
```

## 5. 信源（已实测可达）

| 源 | URL | 实测 | 格式 | 备注 |
|---|---|---|---|---|
| Hugging Face Blog | `https://huggingface.co/blog/feed.xml` | 200 · 928 item | RSS 2.0 | 模型/论文为主 |
| OpenAI News | `https://openai.com/news/rss.xml` | 200 · 1447 item | RSS 2.0 + CDATA | 官方发布 |
| Google AI Blog | `https://blog.google/technology/ai/rss/` | 200 · 20 item | RSS 2.0 | 产品动态 |
| MIT Tech Review | `https://www.technologyreview.com/feed/` | 200 · 10 item | RSS 2.0 | 深度报道 |
| Hacker News | `https://news.ycombinator.com/rss` | 200 · 30 item | RSS 2.0 | 社区热度，需关键词过滤 |

已排除：`hnrss.org`（15s 超时）、`deepmind.google`（非标准 feed，0 item）。
解析器只依赖 `<item>` / `<title>` / `<link>` / `<pubDate>` / `<description>` 五个标签，RSS 2.0 与 Atom 混排都能容错处理（单条解析失败跳过，不整批失败）。

## 6. 排序算法（可解释、可测试）

```
score = 来源权重(source)
      × 时效衰减(now - pubDate；7 天内：1 - age/7*0.6，越新越高)
      × 主题加权(标题命中 模型/agent/安全/推理/开源 等词 ×1.15)
      × HN 社区加权(仅 HN 条目：按 points 分档)
去重：标题归一化（小写、去空白/标点）后取最高分
输出：Top N（面板 5，工具默认 8），附「为什么上榜」一句
```

## 7. 缓存与降级

- 缓存目录：`<DSH home>/ainews/<profile>/feeds/<source>.json`，含 `fetchedAt` / `etag` / `lastModified` / `items[]`。
- TTL 48h；命中缓存不重复请求；`If-None-Match` / `If-Modified-Since` 命中 304 时只刷新时间戳。
- 单个源失败 4s 超时后继续下一个；全部失败 → 面板显示缓存内容 + `离线 · 缓存于 12/4 15:30`，不白屏。
- 抓取属本地动作，**0 token**。

## 8. Token 模型（用户可预期）

| 动作 | Token 消耗 | 说明 |
|---|---|---|
| 打开面板 / 看热榜 / 看画布 / 换知识卡 | **0** | 全部本地计算 |
| 面板「生成本周简报」 | **0**（v1） | 只在面板内拼接 Top5 标题+来源 |
| 让智能体「把本周 AI 新闻讲给我听」 | ≈1.2k 输入 + 输出 | 智能体读 `ainews_brief` 结果并总结 |
| 「考考我：今天学的那张卡」 | 按对话长度 | 智能体出题/判分 |

v1 **不接 LLM**：插件自己不发起模型调用（宿主 `llm` 会话契约未验证，先不引风险）。
v1.1 可选：面板「生成简报」直接调宿主 LLM，面板先显示估价、用户确认才跑。

## 9. 工具 API（property map，不是 JSON Schema 根）

| 工具 | 参数 | 返回 |
|---|---|---|
| `ainews_brief` | `{ days?: number(默认7), count?: number(默认5), topic?: string }` | 编号列表：标题 / 来源 / 日期 / 一句话要点 / 链接 |
| `ainews_learn` | `{ topic?: string }` | 随机或指定知识卡（标题 + 三句解释 + 类比 + 自查问题） |
| `ainews_quiz` | `{ topic?: string, count?: number(默认3) }` | 出题 + 答案（折叠在末尾，方便自测） |
| `ainews_sources` | `{}` | 各源健康状态：条数 / 最近抓取 / 是否离线缓存 |

全部 `output.schema = {text}`，`presentCall = {card:'generic', kind:'other'}`。

## 10. 命令

- `/ainews` → 面板同款文本摘要（热榜 5 条 + 今日卡）
- `/ainews brief [天数] [条数]`
- `/ainews learn [主题]`
- `/ainews sources`

## 11. 数据目录

```
<DSH home>/ainews/<profile>/
  feeds/<source>.json      # 抓取缓存
  state.json               # 今日卡（按日期轮换）、已读新闻 id、学习进度
```

按 `profileContext.home` → `DSH_HOME` → `~/.dsh` 解析，与其他插件的数据目录互不相干。

## 12. 隐私与安全

- 只向 5 个公开 RSS 发起 GET，不带任何用户数据；UA 标注 `dsh-ainews/<version>`。
- 不读用户文件、不读会话内容、不上传任何东西。
- 新闻标题/摘要按纯文本渲染，链接仅展示不自动打开。

## 13. 失败模式与降级

| 失败 | 表现 | 降级 |
|---|---|---|
| 断网 / 全部源失败 | 面板顶部黄条 | 显示缓存 + 离线时间 |
| 单源改版 | 该源 0 条 | `sources` 暴露状态，其余源照常 |
| 缓存目录不可写 | 报错日志 | 退化为内存缓存（本次会话有效） |
| 知识卡主题不存在 | `ainews_learn` 报错提示可选主题 | 列出现有 60 张卡的主题 |

## 14. 技术风险（实现前要验证的）

1. **dock 宽度**：面板在 `62vw` 内要能放下热榜三行——需要在真机验证，放不下就减到 3 条 + 横向滚动。
2. **RSS 解析**：`<title><![CDATA[…]]></title>`、`media:content` 混排已实测存在，解析器必须容错。
3. **抓取超时**：宿主进程内 `fetch` 需要 `AbortSignal.timeout`；5 源并发，总预算 ≤ 8s。
4. **不引 portal/fixed**：沿用前两个插件的教训，保持 dock 内联布局。

## 15. 测试清单（预计 30+）

- `lib/feed.js`：RSS 2.0 / Atom / CDATA / 缺 pubDate / 乱序 / 单条坏数据 不整批失败。
- `lib/rank.js`：时效衰减、来源权重、主题加权、去重、Top-N 稳定排序。
- `lib/cache.js`：TTL、304 命中、写失败退化内存缓存。
- `lib/cards.js`：60 张卡结构完整、主题索引、按日轮换确定性。
- `tests/schema-contract.test.js`：4 个工具的 `parameters` 是 property map，能被宿主编译器编译（复用 aegis 的契约测试）。
- `tests/plugin.test.js`：4 个工具 + 4 个命令 + 数据目录隔离 + 降级路径。
- `tests/client.test.js`：loader 加载、中英词条对齐、无 `document.*`/portal、宽度/主题 token、离线标记渲染。

## 16. 实现步骤

| 步骤 | 内容 | 估时 |
|---|---|---|
| 1 | 骨架：package.json / cordis.patch.yml / locale / client 静态面板 | 30 min |
| 2 | 数据层：feed 解析 + 排序 + 缓存 + 60 张知识卡 | 60 min |
| 3 | 工具 + 命令 + 面板接线 + 画布 SVG | 45 min |
| 4 | 测试 + 本机安装验证（dsh-market toggle）+ README/截图 | 45 min |

## 17. 发布路径（复用已验证流程）

1. GitHub `krfenz/dsh-ainews`（公开、MIT、`dsh-plugin` topic、repo 满 1 天后提交）。
2. awesome-dsh-plugin：`data/plugins/krfenz__dsh-ainews.yml`，`category: fun`（或 `knowledge`）。
3. dshopen：issue `[plugin-add]`，附**完整 40 位 SHA**、`dsh.bundle.patch`、版本号。

## 18. 验收标准

- [ ] 点开胶囊 → 面板出现，热榜 ≥3 条真实新闻，来源与日期正确
- [ ] 画布显示 7 日热度，宽度自适应，不溢出
- [ ] 断网时显示缓存 + 离线标记，不白屏
- [ ] `/ainews` 与 4 个工具在真机可用，`parameters` 通过宿主 schema 校验
- [ ] 全程不弹窗、不 portal、不占用输入框
- [ ] 测试全绿；`npm pack` 产物含 client/locale/icon/docs
