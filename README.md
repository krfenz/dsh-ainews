# dsh-ainews · AI 早茶

> 输入栏里的两枚小胶囊：`新闻` 与 `知识`。新闻列表点一条就复制关键词；知识卡单击看答案、双击换一张。
> 没有独立页面、没有按钮条、没有后台任务，**看新闻和翻卡片不花一个 token**。

[English](#english) · [设计画布](docs/canvas.svg) · [详细说明](docs/DETAIL.zh.md)

---

## 它能做什么

输入框右侧有两枚小胶囊，各自弹出一块紧凑浮层：

1. **新闻** —— 最近 7 天的 5 条 AI 新闻，按「来源权重 × 新鲜度 × 主题」排序，标出关键词、来源和日期。
   **点任意一条即复制它的关键词**（没有命中词条时复制标题），方便直接粘去搜索或继续问智能体。
2. **知识** —— 40 张 AI 基础卡按日期轮换：一句话解释、一道自查题。**单击卡片看答案，双击换一张**。

界面文字跟随 DSH 的界面语言设置（不是浏览器语言）；两枚胶囊都只占输入栏一行，不会盖住输入框。

数据全部来自本地抓取：Hugging Face Blog、OpenAI News、Google AI Blog、MIT Tech Review、Hacker News
五个公开 RSS。抓取、解析、排序、缓存都在本机完成，所以面板本身 **0 token**。

## 什么时候才花 token

| 动作 | Token | 说明 |
|---|---|---|
| 打开面板 / 看新闻 / 换知识卡 | **0** | 本地计算 |
| 让智能体「把本周 AI 新闻讲给我听」 | ≈1.2k 输入 | 智能体读 `ainews_brief` 再总结 |
| 「考考我今天学的」/ 追问讲解 | 按对话长度 | 智能体读卡片/小测再出题 |

插件自己**不调用模型**——token 只在你主动让智能体加工内容时才产生。

## 安装

```bash
# 本地目录（开发）
# 在 DSH 里：Plugins → 安装 → 选择这个目录；或用 plugin_manager install_bundle

# 固定提交（公开仓库）
https://github.com/krfenz/dsh-ainews
```

要求 DSH `>=0.2.2-rc.5`、Node `>=20`。没有任何 npm 依赖。

## 用法

```text
/ainews                 新闻面板数据
/ainews news            同上（显式）
/ainews next            下一张知识卡（双击卡片触发）
/ainews brief [天数] [条数]   强制刷新并输出文字版简报
/ainews learn [主题|random|topics]
/ainews quiz [数量]          小测，答案在末尾
/ainews sources             五个源的抓取健康度
```

智能体工具：`ainews_brief`、`ainews_learn`、`ainews_quiz`、`ainews_sources`。

## 数据放在哪

```
<DSH home>/ainews/<profile>/
  feeds/<source>.json   # 抓取缓存（含 ETag / Last-Modified，48h TTL）
```

不写用户文件、不上传任何东西、只对五个公开 RSS 发 GET。

## 失败时会怎样

- 单个源改版/超时：其余源照常，`/ainews sources` 能看到哪一条坏了。
- 全部源失败或断网：面板显示缓存内容，脚注变成 `离线缓存`，不会白屏。
- 缓存目录不可写：退化成内存缓存，本次会话仍可用。

## 开发

```bash
node --test "tests/*.test.js"    # 全量测试
npm pack --dry-run               # 检查发布产物
```

## 兼容性

- DSH Desktop `0.2.2-rc.5` 实测（Windows 11）。
- 面板走 `conversation.composer.dock` 插槽，无 portal、无 fixed 定位、不替换应用根节点。
- 颜色全部使用 `--dsw-alias-*` 主题变量，随宿主明暗主题切换。

## License

MIT

---

## English

A leisure plug-in for DeepSeek Harness: this week's AI headlines and one AI-basics card per day,
in a single composer-dock panel with a 7-day heat canvas. Five public RSS feeds are fetched, ranked
and cached locally, so browsing the panel costs **zero tokens**; tokens are only spent when you ask
the agent to summarize or quiz you.

Tools: `ainews_brief`, `ainews_learn`, `ainews_quiz`, `ainews_sources`. Command: `/ainews`.
Data: `<DSH home>/ainews/<profile>/feeds/*.json`. License: MIT.
