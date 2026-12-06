// dsh-ainews client half: a composer-dock chip that opens a compact panel with
// this week's headlines, a 7-day heat canvas and one AI-basics card.
//
// Rules kept from the previous two plugins: no document.* writes, no portal, no
// fixed positioning; all copy goes through the locale service with a local
// fallback; colours come from --dsw-alias-* tokens with literal fallbacks.

window.__ModuleLoader__.load({
  id: 'dsh-ainews',
  factory(require) {
    const React = require('react');
    const h = React.createElement;
    const { useState, useEffect, useRef, useCallback } = React;

    const EN = {
      chip: '☕ AI 早茶',
      chipHint: 'This week in AI',
      title: 'AI 早茶',
      loading: '正在泡茶…',
      error: '没能读到内容。',
      refresh: '刷新',
      next: '换一张',
      close: '关闭',
      hot: '本周热榜',
      canvas: '7 日热度',
      learn: '今日一学',
      none: '本周没有抓到新闻，看看信源状态。',
      noRemote: '会话命令服务不可用。',
      offline: '离线缓存',
      tokenNote: '0 token',
      quiz: '小测',
      quizHint: '让智能体考考你',
    };
    const ZH = {
      chip: '☕ AI 早茶',
      chipHint: '本周 AI 前沿与今日一学',
      title: 'AI 早茶',
      loading: '正在泡茶…',
      error: '没能读到内容。',
      refresh: '刷新',
      next: '换一张',
      close: '关闭',
      hot: '本周热榜',
      canvas: '7 日热度',
      learn: '今日一学',
      none: '本周没有抓到新闻，看看信源状态。',
      noRemote: '会话命令服务不可用。',
      offline: '离线缓存',
      tokenNote: '0 token',
      quiz: '小测',
      quizHint: '让智能体考考你',
    };
    const DICTIONARIES = { en: EN, zh: ZH };
    const FALLBACK = (typeof window !== 'undefined' && /^zh/i.test(window.navigator?.language || '')) ? ZH : EN;

    function say(t, key) {
      try {
        const value = typeof t === 'function' ? t(key) : undefined;
        if (typeof value === 'string' && value.length > 0 && value !== key) return value;
      } catch {
        // fall through to the built-in dictionary
      }
      return FALLBACK[key] ?? key;
    }

    const STYLE = `
      .ainews-dock { display: flex; flex-direction: column; align-items: flex-start; gap: 6px; }
      .ainews-panel {
        order: -1;
        width: min(360px, 64vw);
        max-height: min(46vh, 360px);
        display: flex;
        flex-direction: column;
        border: 1px solid var(--dsw-alias-border-l1, rgba(15, 23, 42, 0.12));
        border-radius: 10px;
        background: var(--dsw-alias-card-fill, #ffffff);
        box-shadow: 0 8px 24px rgba(15, 23, 42, 0.10);
        overflow: hidden;
        font-size: 11px;
        color: var(--dsw-alias-label-primary, #0f172a);
      }
      .ainews-head {
        display: flex; align-items: center; gap: 8px; padding: 8px 10px;
        border-bottom: 1px solid var(--dsw-alias-border-l1, rgba(15, 23, 42, 0.08));
      }
      .ainews-title { font-weight: 600; font-size: 11.5px; flex: 1; }
      .ainews-badge {
        font-size: 9px; padding: 1px 6px; border-radius: 999px;
        background: var(--dsw-alias-interactive-bg-hover, rgba(37, 99, 235, 0.10));
        color: var(--dsw-alias-label-tertiary, #64748b);
      }
      .ainews-close {
        border: 0; background: transparent; cursor: pointer; font-size: 13px; line-height: 1;
        color: var(--dsw-alias-label-tertiary, #94a3b8); padding: 2px 4px; border-radius: 6px;
      }
      .ainews-close:hover { background: var(--dsw-alias-interactive-bg-hover, rgba(15, 23, 42, 0.06)); }
      .ainews-body { padding: 8px 10px 10px; overflow: auto; max-height: min(30vh, 220px); display: flex; flex-direction: column; gap: 8px; }
      .ainews-section-title { font-size: 9.5px; letter-spacing: 0.04em; text-transform: uppercase; color: var(--dsw-alias-label-tertiary, #94a3b8); }
      .ainews-item { display: flex; gap: 6px; align-items: baseline; line-height: 1.4; }
      .ainews-dot { width: 5px; height: 5px; border-radius: 50%; background: var(--dsw-alias-state-business-primary, #2563eb); flex: none; margin-top: 5px; }
      .ainews-item-text { flex: 1; min-width: 0; }
      .ainews-item-title { overflow: hidden; text-overflow: ellipsis; display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical; }
      .ainews-item-meta { font-size: 9px; color: var(--dsw-alias-label-tertiary, #94a3b8); }
      .ainews-canvas { display: flex; flex-direction: column; gap: 2px; }
      .ainews-card {
        border-radius: 8px; padding: 7px 8px; background: var(--dsw-alias-interactive-bg-hover, rgba(37, 99, 235, 0.05));
        border: 1px solid var(--dsw-alias-border-l1, rgba(15, 23, 42, 0.06));
        display: flex; flex-direction: column; gap: 3px;
      }
      .ainews-card-title { font-weight: 600; font-size: 10.5px; }
      .ainews-card-line { font-size: 10px; line-height: 1.45; color: var(--dsw-alias-label-secondary, #334155); }
      .ainews-foot {
        display: flex; align-items: center; gap: 6px; padding: 7px 10px;
        border-top: 1px solid var(--dsw-alias-border-l1, rgba(15, 23, 42, 0.08));
      }
      .ainews-status { flex: 1; font-size: 9px; color: var(--dsw-alias-label-tertiary, #94a3b8); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
      .ainews-status[data-offline="1"] { color: var(--dsw-alias-state-warn-primary, #b45309); }
      .ainews-action {
        border: 1px solid var(--dsw-alias-border-l1, rgba(15, 23, 42, 0.12));
        background: var(--dsw-alias-button-floating-fill, transparent);
        color: var(--dsw-alias-label-primary, #0f172a);
        border-radius: 999px; padding: 2px 8px; font-size: 9.5px; cursor: pointer; line-height: 1.6;
      }
      .ainews-action:hover { background: var(--dsw-alias-card-fill-hover, rgba(15, 23, 42, 0.05)); }
      .ainews-action[disabled] { opacity: 0.55; cursor: default; }
      .ainews-chip {
        display: inline-flex; align-items: center; gap: 5px; height: 22px; padding: 0 9px;
        border: 1px solid var(--dsw-alias-border-l1, rgba(15, 23, 42, 0.12)); border-radius: 999px;
        background: var(--dsw-alias-button-floating-fill, #ffffff); color: var(--dsw-alias-label-primary, #0f172a);
        font-size: 10.5px; cursor: pointer; letter-spacing: 0.02em;
      }
      .ainews-chip:hover { background: var(--dsw-alias-card-fill-hover, rgba(15, 23, 42, 0.05)); }
      @media (prefers-reduced-motion: no-preference) {
        .ainews-panel { animation: ainews-in 120ms ease-out; }
        @keyframes ainews-in { from { opacity: 0; transform: translateY(3px); } to { opacity: 1; transform: none; } }
      }
    `;

    /** Parse the host payload: one `key|part|part` line per entry. */
    function parsePanel(text) {
      const model = { title: '', hot: [], heat: [], days: [], card: null, note: '', warning: '', offline: false };
      for (const raw of String(text || '').split('\n')) {
        const line = raw.trim();
        if (!line || !line.includes('|')) continue;
        const parts = line.split('|');
        const key = parts[0];
        if (key === '早安') model.title = parts[1] || '';
        else if (key === '热榜') model.hot.push({ title: parts[1] || '', source: parts[2] || '', date: parts[3] || '' });
        else if (key === '画布') {
          model.heat = String(parts[1] || '').split(',').map((value) => Number(value) || 0);
          model.days = String(parts[2] || '').split(',');
        } else if (key === '一学') model.card = { title: parts[1] || '', one: parts[2] || '', q: parts[3] || '' };
        else if (key === '脚注') model.note = parts[1] || '';
        else if (key === '警告') model.warning = parts[1] || '';
      }
      model.offline = /离线/.test(model.note);
      return model;
    }

    function parseCard(text) {
      for (const raw of String(text || '').split('\n')) {
        const line = raw.trim();
        if (!line.startsWith('一学|')) continue;
        const parts = line.split('|');
        return { title: parts[1] || '', one: parts[2] || '', q: parts[3] || '' };
      }
      return null;
    }

    function heatColor(value, max) {
      const ratio = max > 0 ? value / max : 0;
      const opacity = 0.25 + ratio * 0.75;
      return `rgba(37, 99, 235, ${opacity.toFixed(2)})`;
    }

    function HeatCanvas({ heat, days, label }) {
      const values = heat.length > 0 ? heat : [0];
      const max = Math.max(1, ...values);
      const width = 320;
      const height = 44;
      const gap = 4;
      const barWidth = Math.max(6, (width - gap * (values.length - 1)) / values.length);
      return h('div', { className: 'ainews-canvas' },
        h('span', { className: 'ainews-section-title' }, label),
        h('svg', {
          viewBox: `0 0 ${width} ${height + 12}`,
          width: '100%',
          height: 56,
          role: 'img',
          'aria-label': `${label}: ${values.join(', ')}`,
        },
          values.map((value, index) => {
            const barHeight = Math.max(2, Math.round((value / max) * (height - 6)));
            return h('rect', {
              key: `bar-${index}`,
              x: index * (barWidth + gap),
              y: height - barHeight,
              width: barWidth,
              height: barHeight,
              rx: 2,
              fill: heatColor(value, max),
            });
          }),
          values.map((_value, index) =>
            h('text', {
              key: `label-${index}`,
              x: index * (barWidth + gap) + barWidth / 2,
              y: height + 10,
              textAnchor: 'middle',
              fontSize: 8,
              fill: 'var(--dsw-alias-label-tertiary, #94a3b8)',
            }, days[index] || '')),
        ),
      );
    }

    function makeControl(runCommand) {
      return function AinewsDock(props) {
        const t = props?.t;
        const sessionId = props?.sessionId;
        const [open, setOpen] = useState(false);
        const [busy, setBusy] = useState(false);
        const [model, setModel] = useState(null);
        const [error, setError] = useState('');
        const alive = useRef(true);

        useEffect(() => () => {
          alive.current = false;
        }, []);

        const run = useCallback(async (line) => {
          if (!sessionId) return null;
          setBusy(true);
          try {
            const outcome = await runCommand(sessionId, line);
            if (!alive.current) return null;
            if (!outcome || outcome.ok === false) {
              setError(outcome?.error?.message || say(t, 'error'));
              return null;
            }
            const result = outcome.value?.result ?? outcome.value;
            if (result?.kind === 'error') {
              setError(result.text || say(t, 'error'));
              return null;
            }
            setError('');
            return String(result?.text || '');
          } catch (caught) {
            if (alive.current) setError(caught instanceof Error ? caught.message : String(caught));
            return null;
          } finally {
            if (alive.current) setBusy(false);
          }
        }, [sessionId, t]);

        const load = useCallback(async () => {
          const text = await run('/ainews');
          if (text && alive.current) setModel(parsePanel(text));
        }, [run]);

        useEffect(() => {
          if (open && !model && !busy) void load();
        }, [open, model, busy, load]);

        async function nextCard() {
          const text = await run('/ainews next');
          const card = parseCard(text || '');
          if (card && alive.current) setModel((previous) => (previous ? { ...previous, card } : previous));
        }

        const hot = model?.hot ?? [];
        const card = model?.card;
        return h('div', { className: 'ainews-dock' },
          h('style', { key: 'style' }, STYLE),
          open
            ? h('section', { key: 'panel', className: 'ainews-panel', role: 'region', 'aria-label': say(t, 'title') },
                h('header', { className: 'ainews-head' },
                  h('span', { className: 'ainews-title' }, `☕ ${say(t, 'title')}${model?.title ? ` · ${model.title.replace(/^AI 早茶 · /, '')}` : ''}`),
                  h('span', { className: 'ainews-badge' }, say(t, 'tokenNote')),
                  h('button', {
                    type: 'button', className: 'ainews-close', 'aria-label': say(t, 'close'), title: say(t, 'close'),
                    onClick: () => setOpen(false),
                  }, '×'),
                ),
                h('div', { className: 'ainews-body', role: 'status' },
                  busy && !model ? h('div', { className: 'ainews-card-line' }, say(t, 'loading')) : null,
                  error ? h('div', { className: 'ainews-card-line', 'data-error': '1' }, error) : null,
                  !busy && model && hot.length === 0 ? h('div', { className: 'ainews-card-line' }, say(t, 'none')) : null,
                  hot.length > 0
                    ? h('div', { key: 'hot' },
                        h('div', { className: 'ainews-section-title' }, say(t, 'hot')),
                        hot.map((item, index) => h('div', { key: `hot-${index}`, className: 'ainews-item' },
                          h('span', { className: 'ainews-dot' }),
                          h('span', { className: 'ainews-item-text' },
                            h('div', { className: 'ainews-item-title', title: item.title }, item.title),
                            h('div', { className: 'ainews-item-meta' }, `${item.source} · ${item.date}`),
                          ),
                        )),
                      )
                    : null,
                  model && model.heat.length > 0
                    ? h('div', { key: 'canvas' },
                        h(HeatCanvas, { heat: model.heat, days: model.days, label: say(t, 'canvas') }),
                      )
                    : null,
                  card
                    ? h('div', { key: 'card', className: 'ainews-card' },
                        h('div', { className: 'ainews-card-title' }, `📖 ${card.title}`),
                        h('div', { className: 'ainews-card-line' }, card.one),
                        h('div', { className: 'ainews-card-line' }, `自查：${card.q}`),
                      )
                    : null,
                  model?.warning ? h('div', { className: 'ainews-item-meta' }, model.warning) : null,
                ),
                h('footer', { className: 'ainews-foot' },
                  h('span', {
                    className: 'ainews-status',
                    'data-offline': model?.offline ? '1' : '0',
                    title: model?.note || '',
                  }, model?.note || (error ? say(t, 'error') : '')),
                  h('button', { type: 'button', className: 'ainews-action', disabled: busy, onClick: () => void load() }, say(t, 'refresh')),
                  h('button', { type: 'button', className: 'ainews-action', disabled: busy || !card, onClick: () => void nextCard() }, say(t, 'next')),
                ),
              )
            : null,
          h('button', {
            key: 'chip',
            type: 'button',
            className: 'ainews-chip',
            'aria-expanded': open ? 'true' : 'false',
            title: say(t, 'chipHint'),
            onMouseDown: (event) => event.preventDefault(),
            onClick: () => setOpen((value) => !value),
          }, say(t, 'chip')),
        );
      };
    }

    return {
      inject: ['slots', 'remote', 'remote.commands'],
      apply(ctx) {
        const runCommand = async (sessionId, line) => {
          const execute = ctx?.remote?.commands?.execute;
          if (typeof execute !== 'function') {
            return { ok: false, error: { message: FALLBACK.noRemote } };
          }
          return execute(sessionId, line, []);
        };

        const installDictionaries = () => {
          const locale = ctx.get('locale');
          if (!locale || typeof locale.register !== 'function') return;
          ctx.effect(() => locale.register('ainews', DICTIONARIES), 'ainews: dictionaries');
        };
        installDictionaries();
        if (!ctx.get('locale')) ctx.inject(['locale'], installDictionaries);

        const Entry = makeControl(runCommand);
        ctx.slots.inject('conversation.composer.dock', () =>
          ctx.slots.register(
            {
              name: 'conversation.composer.dock',
              id: 'ainews.tea',
              order: 902,
              locale: 'ainews',
              inject: () => ({}),
            },
            Entry,
          ),
        );
      },
      __test: { parsePanel, parseCard, heatColor, DICTIONARIES, FALLBACK, EN, ZH, STYLE, makeControl },
    };
  },
});
