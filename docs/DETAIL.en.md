# dsh-ainews · AI Morning Tea — design details

> For users and maintainers: why it is a canvas, how the data flows, and how it fails.

## 1. What it is

A **canvas view** in the workspace (`main` slot, opened from the `AI Morning Tea` icon in the sidebar
rail via `sidebar.panellist`) — not a dock chip, not a popover, not a web page:

- a chubby blue fish (hand-painted with the 2D canvas API, in the silhouette family of the blue
  desktop-pet fish) patrols the floor of the aquarium;
- this week's five AI headlines float as paper-boat cards — **click one to copy its keyword**;
- today's AI-basics card rests on the sand — **click to reveal the answer, double-click for the next one**;
- kelp, bubbles, light shafts and the sand are painted on the same `<canvas>`: no images, no webfonts.

## 2. Design decisions

**A canvas, not a panel.** The first two versions shipped as composer-dock chips; the user's verdict was
"this looks like a web page". Pet-style plugins earn their place by owning an area, so this version takes
the whole workspace through the `main` slot and turns the information into objects inside a living scene.

**No new route for a page.** The rail icon plus `main` is DSH's own panel mechanism — one `PANEL_ID`
serves as the `sidebar.panellist` `id` and the `main` `key`. No iframe, no `document.body` append.

**The canvas reads one local route.** A full-area panel belongs to no session, so it cannot run the
`/ainews` command. The host registers `GET /dsh-ainews/api/report` (`ctx.webServer.register`, exact
kind, `cache-control: no-store`); `?next=1` returns another lesson card. The route is read-only and
returns JSON; the network refresh itself is throttled to once every 30 minutes.

**No model calls from the plugin.** Browsing, flipping cards and copying are local and cost **zero
tokens**; summaries and follow-up questions stay in the conversation, where the user asks for them
(`ainews_brief` / `ainews_learn`).

**Copy comes from the host locale.** Every string on the canvas comes from `t`
(`locale.register('ainews', {zh, en})`) and follows the DSH language setting; `navigator.language`
is only a first-paint fallback.

**No buttons.** A headline row is the button; the lesson card distinguishes single click (reveal) from
double click (next) with a 220 ms timer, so a double click never reveals by accident. On a successful
copy the fish blows a bubble and a small pill flashes "Copied: Gemini".

## 3. Data flow

```
[5 public RSS feeds] --fetch(8s timeout, ETag)--> [lib/feed.js parse]
        --> [lib/cache.js: feeds/*.json, 48h TTL]
        --> [lib/rank.js: 7-day window × source weight × topic × freshness]
        --> [index.js: buildReport()] --GET /dsh-ainews/api/report--> [client.js canvas]
        --> [/ainews, ainews_* tools] --> summaries and lessons in the conversation
```

Ranking (`lib/rank.js`):

```
score = source weight
      × max(0.4, 1 - ageDays/7 × 0.6)     # freshness; older than 7 days is dropped
      × topic boost                       # official / safety / model / open …
      × keyword boost                     # hits in the AI vocabulary
```

Titles are deduplicated after normalization (best score wins) and sorted by score → date → title.

## 4. Sources

| Source | RSS | Role |
|---|---|---|
| Hugging Face Blog | `huggingface.co/blog/feed.xml` | models and datasets |
| OpenAI News | `openai.com/news/rss.xml` | official releases |
| Google AI Blog | `blog.google/technology/ai/rss/` | official research |
| MIT Tech Review | `technologyreview.com/feed/` | analysis |
| Hacker News | `news.ycombinator.com/rss` | keyword-filtered AI stories |

The list lives in `SOURCES` in `lib/feed.js`; that is the only place to edit.

## 5. Failure modes

| Situation | Behaviour |
|---|---|
| One feed times out or 404s | That source is labelled (`failureLabel`); the rest still rank, the canvas shows a note |
| Every feed fails but a cache exists | items still drawn, `failures` listed; `offline` only when nothing is showable |
| Cache inside the 48 h TTL | `cachedOnly: true`, a "local cache" badge — no network call, not an error |
| Every feed fails with no cache | The canvas shows "Fetch failed" and the reason; reopening retries |
| Host without `webServer` | Tools and commands still register; the canvas shows a load error |
| Clipboard denied | A "Copy failed" pill, no exception |

## 6. Files

```
index.js            tools, /ainews command, GET /dsh-ainews/api/report
client.js           canvas view: rail icon + main slot + 2D painting + interactions
lib/feed.js         RSS fetch and parse
lib/rank.js         ranking, dedupe, 7-day heat
lib/cache.js        feeds/*.json cache (48h TTL, memory fallback)
lib/cards.js        40 lesson cards across 5 topics
lib/keywords.js     keyword extraction for copy
locale/{zh,en}.json marketplace title/description + canvas copy
docs/DETAIL.*.md    this document
```

## 7. Uninstall and data

The plugin never writes the profile or `cordis.patch.yml`; its only state is the feed cache under
`<DSH home>/ainews/<profile>/feeds/`. Uninstalling keeps the cache; reinstalling reuses it.

## 8. FAQ

**Why copy instead of open?** Opening a link leaves the workspace; a copied keyword can be pasted into
search or straight into a question for the agent.

**Why hide the answer until clicked?** A self-check is only useful if you think first.

**Can I change the sources?** Edit `SOURCES` in `lib/feed.js`; nothing else needs to change.

**Where is the refresh button?** Reopening the panel fetches the latest cache; the same 30-minute
throttle applies, so there is nothing to press.

## Translate one headline (the only model call)

The canvas spends no tokens by default. Every English headline carries a small `ZH` chip:

1. Click it → `POST /dsh-ainews/api/translate` with `{"title": "..."}`.
2. The host checks `<DSH home>/ainews/<profile>/translations.json` first (keyed by headline,
   capped at 400 entries). A hit returns without calling a model.
3. On a miss it makes one call: the system prompt asks for the translation only, `maxTokens: 220`,
   typically **150–400 tokens** per headline.
4. The translation appears under the title and is persisted, so reopening the canvas is free.
5. Route selection: plugin config `translation.provider` / `translation.model` wins; otherwise the
   first provider from `llm.listProviders()` that can list a model. With no model available the panel
   flashes "Translation failed: no translation model is configured" instead of going blank.

Concurrent clicks coalesce per headline (single-flight); failures are not cached, so a retry works.
