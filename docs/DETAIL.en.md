# dsh-ainews · AI Morning Tea — Details

> For users and maintainers: why it is built this way, how data flows, and what to do when it breaks.

## 1. Design choices

**Only do the "quick glance" job.** An AI digest is usually a web page or a long push notification.
This plug-in aims smaller: two tiny chips next to the composer — five headlines, one learning card.

**No page, no portal.** It registers in `conversation.composer.dock`, next to the host's
`ContextMeter` and `activity` pills. No `document.body` writes, no fixed overlay — the lessons from
earlier plug-ins: overlays get clipped, cover the composer, or drift on theme change.

**Two chips since 1.1.** News and learning are different kinds of attention: one is a scan-and-copy
loop, the other a stop-and-think loop. They are separate entries (`新闻` / `知识`), each with its own
compact popover capped at 320 px that opens upward from the dock row without covering the composer.

**Fewer buttons.** A news row *is* the button: clicking it copies the headline keyword (the title
when nothing matches), and the copy result flashes in the popover footer. The knowledge card needs
no "next" button: click reveals the answer, double-click swaps the card, and a 220 ms timer keeps a
double-click from being read as two clicks. UI strings come from the host locale seat (`t`), so the
panel follows the DSH language setting rather than the browser language.

**The plug-in never calls a model.** A panel that summarizes would spend tokens every time it is
opened, and a plug-in cannot see the user's model choice, budget or cancel semantics. So v1 keeps
"spend tokens" strictly for conversations the user starts deliberately.

## 2. Data flow

```
[5 RSS feeds] --fetch(4s timeout, ETag)--> [lib/feed.js parse]
        --> [lib/cache.js: feeds/*.json, 48h TTL]
        --> [lib/rank.js: 7-day window × source weight × topic × freshness]
        --> [lib/keywords.js: canonical keyword per headline, 0 token]
        --> [index.js: news payload / knowledge payload]
        --> [/ainews command] --> [client.js popovers]
```

Ranking (`lib/rank.js`):

```
score = source weight
      × max(0.4, 1 - ageDays/7 × 0.6)      # freshness; older than 7 days is dropped
      × topic boost (official 1.18, agents 1.12, safety 1.10, reasoning 1.08, open 1.06, benchmark 1.05)
dedupe: lower-cased, punctuation-stripped title keeps the highest score
```

## 3. Panel protocol

`/ainews news` returns one pipe-delimited line per entry; the client only renders, never refetches:

```
标题|AI 新闻 · 第 49 周|5 条 · 0 token
条目|1|OpenAI ships a reasoning model|OpenAI|12/4|OpenAI
条目|2|Gemini API gets agent updates|Google AI|12/3|Gemini
尾注|抓取于 12/6 15:30 · 5 源
警示|Hacker News: timeout
```

`/ainews learn` and `/ainews next` return one card line with the answer attached (the client hides
it until the reader clicks):

```
知识|注意力机制|一句话|自查题|答案|基础概念
```

## 4. Cards

40 cards across 5 topics: foundations, architecture, training, serving, applications. Each has a
one-liner, a self-check question and its answer. The daily card is chosen by UTC day modulo, so
everyone sees the same card on the same day.

## 5. FAQ

**Why does a row copy a keyword instead of opening the article?** Opening a browser tab leaves DSH;
copying the keyword keeps the conversation going — paste it into the chat and ask the agent about it.

**Why "离线缓存" (offline cache)?** All five feeds failed (no network, proxy, rate limit). The panel
still shows the last cache and stamps its age.

**Can I add a feed?** Add one entry to `SOURCES` in `lib/feed.js` (id/name/url/weight/keywordOnly)
and run the tests. The parser only relies on the five standard RSS 2.0 tags.

## 6. Uninstall

Remove the plug-in; `<DSH home>/ainews/` holding the feed cache can be deleted at any time.
