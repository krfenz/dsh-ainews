# dsh-ainews · AI Morning Tea — Details

> For users and maintainers: why it is built this way, how data flows, and what to do when it breaks.

## 1. Design choices

**Only do the "quick glance" job.** A daily AI digest is usually a web page or a long push
notification. This plug-in aims smaller: a cup of tea next to the composer that shows five
headlines and one learning card, readable in 30 seconds.

**No page, no portal.** It registers one region in `conversation.composer.dock`, next to the
host's `ContextMeter` and `activity` pills. No `document.body` writes, no fixed overlay — the
lessons from earlier plug-ins: overlays get clipped, cover the composer, or drift on theme change.

**The plug-in never calls a model.** A panel that summarizes would spend tokens every time it is
opened, and a plug-in cannot see the user's model choice, budget or cancel semantics. So v1 keeps
"spend tokens" strictly for conversations the user starts deliberately.

## 2. Data flow

```
[5 RSS feeds] --fetch(4s timeout, ETag)--> [lib/feed.js parse]
        --> [lib/cache.js: feeds/*.json, 48h TTL]
        --> [lib/rank.js: 7-day window × source weight × topic × freshness]
        --> [index.js: headlines / heat / today's card]
        --> [/ainews command] --> [client.js panel + SVG canvas]
```

Ranking (`lib/rank.js`):

```
score = source weight
      × max(0.4, 1 - ageDays/7 × 0.6)      # freshness; older than 7 days is dropped
      × topic boost (official 1.18, agents 1.12, safety 1.10, reasoning 1.08, open 1.06, benchmark 1.05)
dedupe: lower-cased, punctuation-stripped title keeps the highest score
```

Every ranked item carries a `why` line ("2 days ago · official · score 1.21"), so the order is
explainable and testable.

## 3. Panel protocol

`/ainews` returns one `key|value…` line per entry; the client only renders, never refetches:

```
早安|AI 早茶 · 第 49 周
热榜|Title|Source|12/3
画布|3,1,4,2,5,0,2|一,二,三,四,五,六,日
一学|注意力机制|one-liner|self-check question
脚注|抓取于 12/6 15:30 · 5 源 · 0 token
```

"换一张" calls `/ainews next`, which returns a single `一学|…` line so the client can swap only
the card without refetching the feed.

## 4. Cards

40 cards across 5 topics: foundations, architecture, training, serving, applications. Each has a
one-liner, an analogy, a self-check question and its answer. The daily card is chosen by UTC day
modulo, so everyone sees the same card on the same day.

## 5. FAQ

**Why 3 headlines instead of 5?** Fewer than five items survived the 7-day window and keyword
filter, so the panel shows what exists.

**Why "离线缓存" (offline cache)?** All five feeds failed (no network, proxy, rate limit). The panel
still shows the last cache and stamps its age.

**Can I add a feed?** Add one entry to `SOURCES` in `lib/feed.js` (id/name/url/weight/keywordOnly)
and run the tests. The parser only relies on the five standard RSS 2.0 tags.

## 6. Uninstall

Remove the plug-in; `<DSH home>/ainews/` holding the feed cache can be deleted at any time.
