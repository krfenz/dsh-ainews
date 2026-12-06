// dsh-ainews browser half: two tiny chips in the composer dock.
//
//   📰 新闻 — a popover list; clicking a headline copies its keyword.
//   📚 知识 — one card; single click reveals the answer, double click swaps card.
//
// Discipline (same as the other plugins in this workspace): no `document.*`, no
// portals, no fixed layers, no factory side effects, every colour from a
// `--dsw-alias-*` token, and all UI text through the host locale seat so the
// panel follows the DSH language setting instead of the browser's.

/* eslint-disable no-undef */

window.__ModuleLoader__.load({
  id: 'dsh-ainews',
  factory(require) {
    const React = require('react')
    const h = React.createElement

    const ZH = {
      newsChip: '新闻',
      newsChipHint: '本周 AI 新闻',
      newsTitle: 'AI 新闻',
      newsEmpty: '本周没有抓到新闻',
      newsHint: '点一条复制关键词',
      copied: '已复制：',
      copyFailed: '复制失败',
      learnChip: '知识',
      learnChipHint: '每天一学',
      learnTitle: '今日一学',
      learnHint: '单击看答案 · 双击换一张',
      question: '问：',
      answer: '答：',
      loading: '加载中…',
      error: '出错了',
      noRemote: '会话命令不可用',
      close: '关闭',
    }

    const EN = {
      newsChip: 'News',
      newsChipHint: "This week's AI news",
      newsTitle: 'AI news',
      newsEmpty: 'No headlines this week',
      newsHint: 'Click a headline to copy its keyword',
      copied: 'Copied: ',
      copyFailed: 'Copy failed',
      learnChip: 'Learn',
      learnChipHint: 'One card a day',
      learnTitle: 'Today',
      learnHint: 'Click to see the answer · double-click for another card',
      question: 'Q: ',
      answer: 'A: ',
      loading: 'Loading…',
      error: 'Something went wrong',
      noRemote: 'Session commands are unavailable',
      close: 'Close',
    }

    /** Dictionaries handed to the host locale service; keys live under `ainews`. */
    const DICTIONARIES = { en: EN, zh: ZH }

    /** Spoken-language fallback for the first paint before the seat arrives. */
    const FALLBACK = (() => {
      try {
        if (typeof navigator === 'object' && navigator && typeof navigator.language === 'string') {
          return /^zh/i.test(navigator.language) ? ZH : EN
        }
      } catch {
        /* ignore */
      }
      return EN
    })()

    /** Read a key through the locale seat, falling back to our own dictionary. */
    function say(t, key) {
      try {
        if (typeof t === 'function') {
          const value = t(key)
          if (typeof value === 'string' && value !== '' && value !== key) return value
        }
      } catch {
        /* a broken translator must not break the panel */
      }
      return FALLBACK[key] || key
    }

    /** Copy through the async clipboard; resolve `true` only on success. */
    async function copyText(text) {
      try {
        if (typeof navigator !== 'undefined' && navigator && navigator.clipboard && typeof navigator.clipboard.writeText === 'function') {
          await navigator.clipboard.writeText(text)
          return true
        }
      } catch {
        /* fall through: not every surface grants clipboard access */
      }
      return false
    }

    /**
     * Parse the news payload the host half prints:
     *   标题|<title>|<meta>
     *   条目|<n>|<headline>|<source>|<date>|<keyword>
     *   尾注|<status>
     *   警示|<text>
     */
    function parseNews(text) {
      const news = { title: '', meta: '', items: [], foot: '', warning: '' }
      for (const raw of String(text || '').split('\n')) {
        const line = raw.trim()
        if (line === '') continue
        const parts = line.split('|')
        const key = parts[0]
        if (key === '标题') {
          news.title = parts[1] || ''
          news.meta = parts[2] || ''
        } else if (key === '条目') {
          news.items.push({
            n: parts[1] || '',
            title: parts[2] || '',
            source: parts[3] || '',
            date: parts[4] || '',
            keyword: parts[5] || '',
          })
        } else if (key === '尾注') {
          news.foot = parts[1] || ''
        } else if (key === '警示') {
          news.warning = parts.slice(1).join('|')
        } else if (key === '早安') {
          /* 1.0 payload header; keep reading so an old host still renders. */
          news.title = news.title || (parts[1] || '')
        } else if (key === '热榜') {
          /* 1.0 payload rows: 热榜|<title>|<source>|<date>. */
          news.items.push({
            n: String(news.items.length + 1),
            title: parts[1] || '',
            source: parts[2] || '',
            date: parts[3] || '',
            keyword: '',
          })
        }
      }
      return news
    }

    /** Parse the knowledge payload: 知识|<title>|<one>|<q>|<a>|<topic>. */
    function parseLearn(text) {
      for (const raw of String(text || '').split('\n')) {
        const parts = raw.trim().split('|')
        if (parts[0] === '知识') {
          return { title: parts[1] || '', one: parts[2] || '', q: parts[3] || '', a: parts[4] || '', topic: parts[5] || '' }
        }
        if (parts[0] === '一学') {
          /* 1.0 payload: 一学|<title>|<one>|<question>; the answer did not exist. */
          return { title: parts[1] || '', one: parts[2] || '', q: parts[3] || '', a: '', topic: '' }
        }
      }
      return null
    }

    const STYLE = `
.ainews-wrap { position: relative; display: inline-flex; align-items: center; }
.ainews-chip {
  display: inline-flex; align-items: center; gap: 4px; height: 22px; padding: 0 8px;
  border: 1px solid var(--dsw-alias-border-l1, rgba(0,0,0,.12));
  border-radius: 999px; background: transparent; color: var(--dsw-alias-label-tertiary, #6b7280);
  font: inherit; font-size: 11.5px; line-height: 1; cursor: pointer;
}
.ainews-chip:hover { background: var(--dsw-alias-interactive-bg-hover, rgba(0,0,0,.05)); color: var(--dsw-alias-label-primary, #111827); }
.ainews-chip[aria-expanded='true'] { color: var(--dsw-alias-label-primary, #111827); border-color: var(--dsw-alias-border-l2, rgba(0,0,0,.24)); }
.ainews-pop {
  position: absolute; right: 0; bottom: calc(100% + 6px); z-index: 60;
  width: min(320px, 78vw); max-height: min(46vh, 360px); overflow: auto;
  box-sizing: border-box; padding: 6px;
  border: 1px solid var(--dsw-alias-border-l1, rgba(0,0,0,.12)); border-radius: 8px;
  background: var(--dsw-alias-card-fill, #fff); color: var(--dsw-alias-label-primary, #111827);
  font-size: 12px; line-height: 1.45; text-align: left;
}
.ainews-head { display: flex; align-items: center; gap: 6px; padding: 2px 4px 6px; }
.ainews-head strong { font-size: 12px; font-weight: 600; flex: 1 1 auto; }
.ainews-head em { font-style: normal; color: var(--dsw-alias-label-tertiary, #6b7280); font-size: 10.5px; }
.ainews-x {
  border: 0; background: transparent; color: var(--dsw-alias-label-tertiary, #6b7280);
  font-size: 13px; line-height: 1; cursor: pointer; padding: 0 4px;
}
.ainews-x:hover { color: var(--dsw-alias-label-primary, #111827); }
.ainews-row {
  display: block; width: 100%; box-sizing: border-box; text-align: left; cursor: pointer;
  padding: 4px 6px; border: 0; border-radius: 5px; background: transparent; color: inherit; font: inherit;
}
.ainews-row:hover, .ainews-row:focus-visible { background: var(--dsw-alias-interactive-bg-hover, rgba(0,0,0,.05)); outline: none; }
.ainews-row-title { display: block; font-size: 12px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.ainews-row-meta { display: block; font-size: 10.5px; color: var(--dsw-alias-label-tertiary, #6b7280); }
.ainews-row-meta b { font-weight: 500; color: var(--dsw-alias-state-business-primary, #2563eb); }
.ainews-foot { padding: 6px 4px 2px; font-size: 10.5px; color: var(--dsw-alias-label-tertiary, #6b7280); }
.ainews-foot b { font-weight: 500; color: var(--dsw-alias-state-success-primary, #15803d); }
.ainews-warn { padding: 2px 4px; font-size: 10.5px; color: var(--dsw-alias-state-warn-primary, #b45309); }
.ainews-card { padding: 2px 4px 4px; cursor: pointer; user-select: none; }
.ainews-topic { font-size: 10.5px; color: var(--dsw-alias-label-tertiary, #6b7280); }
.ainews-card-title { margin: 1px 0 3px; font-size: 12.5px; font-weight: 600; }
.ainews-one { font-size: 12px; }
.ainews-q { margin-top: 6px; font-size: 11.5px; color: var(--dsw-alias-label-secondary, #4b5563); }
.ainews-a { margin-top: 2px; font-size: 11.5px; color: var(--dsw-alias-state-business-primary, #2563eb); }
.ainews-hint { padding: 2px 4px; font-size: 10.5px; color: var(--dsw-alias-label-tertiary, #6b7280); }
.ainews-busy { padding: 8px 6px; color: var(--dsw-alias-label-tertiary, #6b7280); }
`

    /** Shared chip + popover shell. */
    function shell(t, { chip, hint, expanded, onToggle, onClose, children }) {
      return h('div', { className: 'ainews-wrap' }, [
        h(
          'button',
          {
            key: 'chip',
            type: 'button',
            className: 'ainews-chip',
            title: hint,
            'aria-expanded': expanded,
            onMouseDown: (event) => event.preventDefault(),
            onClick: onToggle,
          },
          [h('span', { key: 'label' }, chip), h('span', { key: 'caret', style: { opacity: 0.6 } }, '▾')],
        ),
        expanded
          ? h(
              'div',
              { key: 'pop', className: 'ainews-pop', role: 'dialog', 'aria-label': chip },
              [
                h('div', { key: 'head', className: 'ainews-head' }, [
                  h('strong', { key: 'title' }, hint),
                  h('button', { key: 'x', type: 'button', className: 'ainews-x', title: say(t, 'close'), onClick: onClose }, '×'),
                ]),
                ...children,
              ],
            )
          : null,
      ])
    }

    function makeNews(runCommand) {
      return function NewsDock({ sessionId, t }) {
        const [open, setOpen] = React.useState(false)
        const [state, setState] = React.useState({ items: [], meta: '', foot: '', warning: '', error: '' })
        const [flash, setFlash] = React.useState('')
        const busy = React.useRef(false)
        const timer = React.useRef(null)

        const load = React.useCallback(async () => {
          if (busy.current) return
          busy.current = true
          const outcome = await runCommand(sessionId, '/ainews news')
          busy.current = false
          if (outcome && outcome.ok === false) {
            setState({ items: [], meta: '', foot: '', warning: '', error: outcome.error?.message || say(t, 'error') })
            return
          }
          const parsed = parseNews(outcome?.value?.result?.text ?? outcome?.value?.text ?? '')
          setState({ ...parsed, error: '' })
        }, [sessionId, t])

        React.useEffect(() => () => {
          if (timer.current !== null) clearTimeout(timer.current)
        }, [])

        const toggle = () => {
          const next = !open
          setOpen(next)
          setFlash('')
          if (next) void load()
        }

        const clickItem = async (item) => {
          const ok = await copyText(item.keyword || item.title)
          setFlash(ok ? `${say(t, 'copied')}${item.keyword || item.title}` : say(t, 'copyFailed'))
          if (timer.current !== null) clearTimeout(timer.current)
          timer.current = setTimeout(() => setFlash(''), 1600)
        }

        const children = []
        if (state.error !== '') {
          children.push(h('div', { key: 'err', className: 'ainews-warn' }, state.error))
        } else if (state.items.length === 0) {
          children.push(h('div', { key: 'empty', className: 'ainews-foot' }, say(t, 'newsEmpty')))
        } else {
          state.items.forEach((item) => {
            children.push(
              h('button', { key: `row-${item.n}`, type: 'button', className: 'ainews-row', onClick: () => void clickItem(item) }, [
                h('span', { key: 'title', className: 'ainews-row-title' }, item.title),
                h('span', { key: 'meta', className: 'ainews-row-meta' }, [
                  h('b', { key: 'kw' }, `${item.keyword}  `),
                  `${item.source} · ${item.date}`,
                ]),
              ]),
            )
          })
        }
        children.push(
          h('div', { key: 'foot', className: 'ainews-foot' }, [
            h('b', { key: 'flash' }, flash !== '' ? `${flash}  ` : ''),
            state.meta !== '' ? `${state.meta}` : '',
          ]),
        )
        if (flash === '') children.push(h('div', { key: 'hint', className: 'ainews-hint' }, say(t, 'newsHint')))
        if (state.warning !== '') children.push(h('div', { key: 'warn', className: 'ainews-warn' }, state.warning))

        return shell(t, {
          chip: say(t, 'newsChip'),
          hint: say(t, 'newsChipHint'),
          expanded: open,
          onToggle: toggle,
          onClose: () => setOpen(false),
          children,
        })
      }
    }

    function makeLearn(runCommand) {
      return function LearnDock({ sessionId, t }) {
        const [open, setOpen] = React.useState(false)
        const [card, setCard] = React.useState(null)
        const [error, setError] = React.useState('')
        const [revealed, setRevealed] = React.useState(false)
        const clickTimer = React.useRef(null)

        const load = React.useCallback(async () => {
          const outcome = await runCommand(sessionId, '/ainews learn')
          if (outcome && outcome.ok === false) {
            setError(outcome.error?.message || say(t, 'error'))
            setCard(null)
            return
          }
          const parsed = parseLearn(outcome?.value?.result?.text ?? outcome?.value?.text ?? '')
          setCard(parsed)
          setError(parsed === null ? say(t, 'learnEmpty') : '')
          setRevealed(false)
        }, [sessionId, t])

        React.useEffect(() => () => {
          if (clickTimer.current !== null) clearTimeout(clickTimer.current)
        }, [])

        const toggle = () => {
          const next = !open
          setOpen(next)
          if (next) void load()
        }

        React.useEffect(() => {
          if (open && card === null && error === '') void load()
        }, [open, card, error, load])

        const onClick = () => {
          if (clickTimer.current !== null) clearTimeout(clickTimer.current)
          clickTimer.current = setTimeout(() => {
            clickTimer.current = null
            setRevealed((value) => !value)
          }, 220)
        }

        const onDoubleClick = () => {
          if (clickTimer.current !== null) {
            clearTimeout(clickTimer.current)
            clickTimer.current = null
          }
          void (async () => {
            const outcome = await runCommand(sessionId, '/ainews next')
            const parsed = parseLearn(outcome?.value?.result?.text ?? outcome?.value?.text ?? '')
            if (parsed !== null) {
              setCard(parsed)
              setRevealed(false)
              setError('')
            }
          })()
        }

        const children = []
        if (error !== '') {
          children.push(h('div', { key: 'err', className: 'ainews-warn' }, error))
        } else if (card === null) {
          children.push(h('div', { key: 'busy', className: 'ainews-busy' }, say(t, 'loading')))
        } else {
          const body = [
            h('div', { key: 'topic', className: 'ainews-topic' }, card.topic),
            h('div', { key: 'title', className: 'ainews-card-title' }, card.title),
            h('div', { key: 'one', className: 'ainews-one' }, card.one),
            h('div', { key: 'q', className: 'ainews-q' }, `${say(t, 'question')}${card.q}`),
          ]
          if (revealed && card.a !== '') body.push(h('div', { key: 'a', className: 'ainews-a' }, `${say(t, 'answer')}${card.a}`))
          children.push(
            h(
              'div',
              {
                key: 'card',
                className: 'ainews-card',
                role: 'button',
                tabIndex: 0,
                onClick,
                onDoubleClick,
                onKeyDown: (event) => {
                  if (event.key === 'Enter' || event.key === ' ') {
                    event.preventDefault()
                    setRevealed((value) => !value)
                  }
                },
              },
              body,
            ),
          )
        }
        children.push(h('div', { key: 'hint', className: 'ainews-hint' }, say(t, 'learnHint')))

        return shell(t, {
          chip: say(t, 'learnChip'),
          hint: say(t, 'learnChipHint'),
          expanded: open,
          onToggle: toggle,
          onClose: () => setOpen(false),
          children,
        })
      }
    }

    function apply(ctx) {
      const runCommand = async (sessionId, line) => {
        try {
          if (typeof sessionId !== 'string' || sessionId === '') throw new Error('no session')
          return await ctx.remote.commands.execute(sessionId, line, [])
        } catch (error) {
          return { ok: false, error: { message: error instanceof Error ? error.message : String(error) } }
        }
      }

      const installDictionaries = () => {
        const locale = ctx.get && ctx.get('locale')
        if (!locale || typeof locale.register !== 'function') return false
        ctx.effect(() => locale.register('ainews', DICTIONARIES), 'ainews: dictionaries')
        return true
      }
      if (!installDictionaries()) {
        ctx.inject(['locale'], () => {
          installDictionaries()
        })
      }

      const NewsDock = makeNews(runCommand)
      const LearnDock = makeLearn(runCommand)

      ctx.slots.inject('conversation.composer.dock', function* () {
        yield ctx.slots.register(
          { name: 'conversation.composer.dock', id: 'ainews.news', order: 902, locale: 'ainews', inject: () => ({}) },
          NewsDock,
        )
        yield ctx.slots.register(
          { name: 'conversation.composer.dock', id: 'ainews.learn', order: 903, locale: 'ainews', inject: () => ({}) },
          LearnDock,
        )
      })
    }

    return {
      inject: ['slots', 'remote', 'remote.commands'],
      apply,
      __test: { say, copyText, parseNews, parseLearn, DICTIONARIES, FALLBACK, STYLE, makeNews, makeLearn },
    }
  },
})
