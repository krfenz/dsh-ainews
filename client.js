/**
 * dsh-ainews · AI 早茶 — canvas view.
 *
 * One full-area canvas panel, launched from the sidebar rail (the same
 * `sidebar.panellist` + `main` pair the infinite-canvas plugin uses). It is not
 * a dock chip and it never appends to `document.body`: the panel owns a single
 * <canvas> and paints an aquarium where this week's headlines float as paper
 * boats and the day's AI-basics card sits on the sand.
 *
 *   · click a headline  → copy its keyword (the mascot blows a bubble)
 *   · click the card    → reveal the answer
 *   · double-click card → next card
 *
 * Data comes from the host route `/dsh-ainews/api/report` because a full-area
 * panel has no session to run a command in.
 */
window.__ModuleLoader__.load({
  id: 'dsh-ainews',
  factory(require) {
    const React = require('react');
    const h = React.createElement;
    const { useCallback, useEffect, useRef, useState } = React;

    const ZH = {
      panel: 'AI 早茶',
      title: 'AI 早茶',
      hintCopy: '点一条标题：复制它的关键词',
      hintCard: '单击卡片看答案 · 双击换一张',
      lesson: '今日一学',
      question: '自查',
      answer: '答案',
      loading: '正在打捞本周的新闻…',
      empty: '这周还没捞到新闻',
      error: '抓取失败',
      offline: '离线缓存',
      copied: '已复制',
      copyFailed: '复制失败',
      week: '第 {n} 周',
      sources: '{n} 源',
      tokens: '浏览 0 token',
      reopen: '刷新',
      translate: '译',
      translating: '翻译中…',
      translated: '已译好',
      translateFailed: '翻译失败',
    };
    const EN = {
      panel: 'AI Morning Tea',
      title: 'AI Morning Tea',
      hintCopy: 'Click a headline to copy its keyword',
      hintCard: 'Click the card for the answer · double-click for the next one',
      lesson: "Today's card",
      question: 'Check',
      answer: 'Answer',
      loading: 'Dredging this week’s news…',
      empty: 'No headlines this week yet',
      error: 'Fetch failed',
      offline: 'offline cache',
      copied: 'Copied',
      copyFailed: 'Copy failed',
      week: 'Week {n}',
      sources: '{n} sources',
      tokens: '0 tokens to browse',
      reopen: 'Refresh',
      translate: 'ZH',
      translating: 'Translating…',
      translated: 'Translated',
      translateFailed: 'Translation failed',
    };
    const DICTIONARIES = { zh: ZH, en: EN };
    const FALLBACK = (typeof navigator !== 'undefined' && /^zh/i.test(String(navigator.language || ''))) ? ZH : EN;

    /** Translate with a fallback to the built-in copy; never returns a raw key. */
    function say(t, key, vars) {
      let text = '';
      if (typeof t === 'function') {
        try {
          text = t(key, vars);
        } catch {
          text = '';
        }
      }
      if (typeof text !== 'string' || text === '' || text === key) {
        text = FALLBACK[key] !== undefined ? FALLBACK[key] : key;
      }
      if (vars && typeof vars === 'object') {
        for (const [name, value] of Object.entries(vars)) {
          text = text.replace(`{${name}}`, String(value));
        }
      }
      return text;
    }

    async function copyText(text) {
      const value = String(text || '');
      if (value === '') return false;
      try {
        if (typeof navigator !== 'undefined' && navigator.clipboard) {
          await navigator.clipboard.writeText(value);
          return true;
        }
      } catch {
        /* fall through */
      }
      return false;
    }

    /** Accept the host report and drop anything the painter cannot use. */
    function parseReport(payload) {
      if (!payload || typeof payload !== 'object') return null;
      const items = Array.isArray(payload.items) ? payload.items : [];
      const clean = items
        .filter((item) => item && typeof item.title === 'string' && item.title !== '')
        .slice(0, 5)
        .map((item, index) => ({
          index,
          title: item.title,
          source: typeof item.source === 'string' ? item.source : '',
          date: typeof item.date === 'string' ? item.date : '',
          keyword: typeof item.keyword === 'string' ? item.keyword : '',
          zh: typeof item.zh === 'string' ? item.zh : '',
        }));
      const lesson = payload.lesson && typeof payload.lesson === 'object' ? {
        title: String(payload.lesson.title || ''),
        one: String(payload.lesson.one || ''),
        q: String(payload.lesson.q || ''),
        a: String(payload.lesson.a || ''),
        topic: String(payload.lesson.topic || ''),
      } : null;
      return {
        week: Number(payload.week) || 0,
        items: clean,
        lesson,
        offline: payload.offline === true,
        cachedOnly: payload.cachedOnly === true,
        failures: Array.isArray(payload.failures) ? payload.failures : [],
      };
    }

    // ---------------------------------------------------------------- geometry

    function clamp(value, low, high) {
      return Math.min(high, Math.max(low, value));
    }

    /**
     * News cards: a 2-column grid that leaves the header and the lesson strip
     * alone. Pure numbers, so the layout is unit-testable without a canvas.
     */
    function layoutNews(count, width, height) {
      const margin = 24;
      const top = 84;
      const bottom = height - 190;
      const gap = 12;
      const columns = width >= 720 ? 2 : 1;
      const rows = Math.max(1, Math.ceil(count / columns));
      const cardW = (width - margin * 2 - gap * (columns - 1)) / columns;
      const cardH = Math.min(78, Math.max(56, (bottom - top - gap * (rows - 1)) / rows));
      const cards = [];
      for (let index = 0; index < count; index += 1) {
        const row = Math.floor(index / columns);
        const column = index % columns;
        const x = margin + column * (cardW + gap);
        const y = top + row * (cardH + gap);
        cards.push({
          index,
          x,
          y,
          w: cardW,
          h: cardH,
          // A 26×18 corner chip: click it to translate this headline only.
          translate: { x: x + cardW - 32, y: y + 6, w: 26, h: 18 },
        });
      }
      return cards;
    }

    /** The lesson strip sits above the footer hint. */
    function layoutLesson(width, height) {
      const margin = 24;
      return { x: margin, y: height - 168, w: width - margin * 2, h: 132 };
    }

    function hitTest(regions, x, y) {
      for (const region of regions) {
        if (x >= region.x && x <= region.x + region.w && y >= region.y && y <= region.y + region.h) {
          return region;
        }
      }
      return null;
    }

    /** Wrap text with a measuring function, adding an ellipsis on the last line. */
    function wrapLines(measure, text, maxWidth, maxLines) {
      const source = String(text || '').trim();
      if (source === '') return [];
      const lines = [];
      let line = '';
      for (const char of source) {
        const next = line + char;
        if (line !== '' && measure(next) > maxWidth) {
          lines.push(line);
          line = char;
          if (lines.length === maxLines) {
            const last = lines[maxLines - 1];
            let trimmed = last;
            while (trimmed.length > 1 && measure(`${trimmed}…`) > maxWidth) trimmed = trimmed.slice(0, -1);
            lines[maxLines - 1] = `${trimmed}…`;
            return lines;
          }
        } else {
          line = next;
        }
      }
      if (line !== '') lines.push(line);
      return lines.slice(0, maxLines);
    }

    function roundRect(context, x, y, w, h, radius) {
      const r = Math.min(radius, w / 2, h / 2);
      context.beginPath();
      context.moveTo(x + r, y);
      context.arcTo(x + w, y, x + w, y + h, r);
      context.arcTo(x + w, y + h, x, y + h, r);
      context.arcTo(x, y + h, x, y, r);
      context.arcTo(x, y, x + w, y, r);
      context.closePath();
    }

    // ------------------------------------------------------------------- paint

    const INK = {
      deep: '#06222e',
      mid: '#0a3242',
      light: '#0f4a5c',
      sand: '#d9c39a',
      sandDark: '#b79a6a',
      paper: 'rgba(255,255,255,0.075)',
      paperHover: 'rgba(255,255,255,0.15)',
      line: 'rgba(255,255,255,0.18)',
      text: '#eaf6fb',
      dim: '#9db8c4',
      accent: '#5eead4',
      warm: '#fcd34d',
      fish: '#3b82f6',
      fishLight: '#dbeafe',
    };

    function paintWater(context, w, h, time) {
      const water = context.createLinearGradient(0, 0, 0, h);
      water.addColorStop(0, INK.mid);
      water.addColorStop(0.55, INK.deep);
      water.addColorStop(1, '#04161e');
      context.fillStyle = water;
      context.fillRect(0, 0, w, h);
      // light shafts
      context.save();
      context.globalAlpha = 0.06;
      context.fillStyle = '#bff3ff';
      for (let i = 0; i < 3; i += 1) {
        const x = (w * (0.2 + i * 0.28)) + Math.sin(time * 0.00013 + i) * 40;
        context.beginPath();
        context.moveTo(x, 0);
        context.lineTo(x + 90, 0);
        context.lineTo(x + 260, h);
        context.lineTo(x + 120, h);
        context.closePath();
        context.fill();
      }
      context.restore();
      // sand
      context.fillStyle = INK.sand;
      context.beginPath();
      context.moveTo(0, h - 34);
      context.bezierCurveTo(w * 0.25, h - 58, w * 0.55, h - 16, w, h - 48);
      context.lineTo(w, h);
      context.lineTo(0, h);
      context.closePath();
      context.fill();
      context.fillStyle = 'rgba(0,0,0,0.12)';
      context.beginPath();
      context.moveTo(0, h - 22);
      context.bezierCurveTo(w * 0.3, h - 40, w * 0.6, h - 10, w, h - 34);
      context.lineTo(w, h);
      context.lineTo(0, h);
      context.closePath();
      context.fill();
    }

    function paintKelp(context, w, h, time) {
      context.save();
      context.strokeStyle = 'rgba(74,222,190,0.35)';
      context.lineCap = 'round';
      for (let i = 0; i < 5; i += 1) {
        const baseX = w * (0.1 + i * 0.19);
        const sway = Math.sin(time * 0.0009 + i) * 12;
        context.lineWidth = 5 - (i % 2);
        context.beginPath();
        context.moveTo(baseX, h - 26);
        context.bezierCurveTo(baseX + sway, h - 90, baseX - sway, h - 150, baseX + sway * 0.6, h - 210);
        context.stroke();
      }
      context.restore();
    }

    function paintBubbles(context, w, h, time) {
      context.save();
      context.strokeStyle = 'rgba(190,240,255,0.35)';
      context.lineWidth = 1;
      for (let i = 0; i < 16; i += 1) {
        const seed = i * 97.13;
        const speed = 0.012 + (i % 3) * 0.004;
        const x = (seed * 1.7) % w;
        const y = h - ((time * speed + seed * 3) % (h + 60));
        const radius = 2 + (i % 4);
        context.beginPath();
        context.arc(x + Math.sin(time * 0.001 + i) * 6, y, radius, 0, Math.PI * 2);
        context.stroke();
      }
      context.restore();
    }

    /** The mascot: a chubby blue fish, the same silhouette family as the desktop pet. */
    function paintFish(context, x, y, scale, facing, time) {
      const wag = Math.sin(time * 0.004) * 0.35;
      context.save();
      context.translate(x, y);
      context.scale(facing * scale, scale);
      // tail
      context.fillStyle = INK.fish;
      context.beginPath();
      context.moveTo(-34, 0);
      context.quadraticCurveTo(-52, -16 - wag * 12, -66, -6 - wag * 18);
      context.quadraticCurveTo(-52, 0, -66, 6 + wag * 18);
      context.quadraticCurveTo(-52, 16 + wag * 12, -34, 0);
      context.fill();
      // body
      const body = context.createLinearGradient(-30, -24, 30, 24);
      body.addColorStop(0, '#60a5fa');
      body.addColorStop(1, INK.fish);
      context.fillStyle = body;
      context.beginPath();
      context.ellipse(2, 0, 36, 26, 0, 0, Math.PI * 2);
      context.fill();
      // belly
      context.fillStyle = 'rgba(219,234,254,0.55)';
      context.beginPath();
      context.ellipse(4, 9, 24, 13, 0, 0, Math.PI * 2);
      context.fill();
      // dorsal fin
      context.fillStyle = '#2563eb';
      context.beginPath();
      context.moveTo(-8, -24);
      context.quadraticCurveTo(2, -38, 14, -22);
      context.closePath();
      context.fill();
      // side fin
      context.fillStyle = 'rgba(255,255,255,0.28)';
      context.beginPath();
      context.ellipse(-2, 10, 10, 6, 0.5, 0, Math.PI * 2);
      context.fill();
      // eye
      context.fillStyle = '#ffffff';
      context.beginPath();
      context.arc(18, -6, 6.5, 0, Math.PI * 2);
      context.fill();
      context.fillStyle = '#0b1a24';
      context.beginPath();
      context.arc(19.5, -6, 3.4, 0, Math.PI * 2);
      context.fill();
      context.fillStyle = 'rgba(255,255,255,0.9)';
      context.beginPath();
      context.arc(20.5, -7.5, 1.2, 0, Math.PI * 2);
      context.fill();
      // blush + smile
      context.fillStyle = 'rgba(248,113,113,0.45)';
      context.beginPath();
      context.ellipse(10, 8, 5, 3, 0, 0, Math.PI * 2);
      context.fill();
      context.strokeStyle = 'rgba(11,26,36,0.8)';
      context.lineWidth = 1.4;
      context.beginPath();
      context.arc(14, 4, 5, 0.15, 1.1);
      context.stroke();
      context.restore();
    }

    function paintHeader(context, w, state, t) {
      context.save();
      context.textBaseline = 'middle';
      context.font = '600 18px ui-sans-serif, system-ui, "Segoe UI", "PingFang SC", "Microsoft YaHei", sans-serif';
      context.fillStyle = INK.text;
      context.fillText(say(t, 'title'), 24, 34);
      context.font = '11.5px ui-sans-serif, system-ui, "Segoe UI", "PingFang SC", "Microsoft YaHei", sans-serif';
      context.fillStyle = INK.dim;
      const week = state.report && state.report.week > 0 ? say(t, 'week', { n: state.report.week }) : '';
      const meta = [week, say(t, 'tokens')].filter(Boolean).join(' · ');
      context.textAlign = 'right';
      context.fillText(meta, w - 24, 34);
      context.textAlign = 'left';
      if (state.report && state.report.offline) {
        context.fillStyle = INK.warm;
        context.fillText(say(t, 'offline'), 24, 58);
      } else if (state.report && state.report.cachedOnly) {
        context.fillStyle = INK.dim;
        context.fillText(say(t, 'cached'), 24, 58);
      }
      context.restore();
    }

    function paintNewsCard(context, card, item, state, t) {
      const hovered = state.hover === card.index;
      context.save();
      roundRect(context, card.x, card.y, card.w, card.h, 10);
      context.fillStyle = hovered ? INK.paperHover : INK.paper;
      context.fill();
      context.strokeStyle = hovered ? 'rgba(94,234,212,0.65)' : INK.line;
      context.lineWidth = 1;
      context.stroke();

      const pad = 12;
      const chipW = item.keyword ? Math.min(96, context.measureText(item.keyword).width + 84) : 0;
      const translating = state.translating && state.translating[card.index] === true;
      const hasZh = typeof item.zh === 'string' && item.zh.length > 0;
      context.font = '12.5px ui-sans-serif, system-ui, "Segoe UI", "PingFang SC", "Microsoft YaHei", sans-serif';
      context.fillStyle = INK.text;
      const titleWidth = card.w - pad * 2 - (item.keyword ? 74 : 34);
      wrapLines((text) => context.measureText(text).width, item.title, titleWidth, hasZh ? 1 : 2)
        .forEach((line, index) => context.fillText(line, card.x + pad, card.y + 22 + index * 17));

      if (hasZh) {
        context.font = '11px ui-sans-serif, system-ui, "Segoe UI", "PingFang SC", "Microsoft YaHei", sans-serif';
        context.fillStyle = 'rgba(94,234,212,0.9)';
        wrapLines((text) => context.measureText(text).width, item.zh, card.w - pad * 2, 1)
          .forEach((line) => context.fillText(line, card.x + pad, card.y + 42));
      } else {
        // The explicit translate affordance: one click, one headline, one call.
        const chip = card.translate;
        const hot = state.hover === card.index && state.hoverZone === 'translate';
        roundRect(context, chip.x, chip.y, chip.w, chip.h, 8);
        context.fillStyle = hot ? 'rgba(94,234,212,0.26)' : 'rgba(255,255,255,0.06)';
        context.fill();
        context.strokeStyle = hot ? 'rgba(94,234,212,0.75)' : 'rgba(255,255,255,0.16)';
        context.lineWidth = 1;
        context.stroke();
        context.font = '10.5px ui-sans-serif, system-ui, "PingFang SC", "Microsoft YaHei", sans-serif';
        context.fillStyle = hot ? INK.accent : 'rgba(157,184,196,0.9)';
        context.textAlign = 'center';
        context.fillText(translating ? '…' : say(t, 'translate'), chip.x + chip.w / 2, chip.y + 12.5);
        context.textAlign = 'left';
      }

      context.font = '10.5px ui-sans-serif, system-ui, "Segoe UI", "PingFang SC", "Microsoft YaHei", sans-serif';
      context.fillStyle = INK.dim;
      const meta = [item.source, item.date].filter(Boolean).join(' · ');
      context.fillText(meta, card.x + pad, card.y + card.h - 13);

      if (item.keyword) {
        const label = item.keyword.length > 10 ? `${item.keyword.slice(0, 10)}…` : item.keyword;
        context.font = '10.5px ui-monospace, SFMono-Regular, Consolas, monospace';
        const width = Math.min(96, context.measureText(label).width + 16);
        const bx = card.x + card.w - width - 10;
        const by = card.y + card.h - 26;
        roundRect(context, bx, by, width, 18, 9);
        context.fillStyle = 'rgba(94,234,212,0.16)';
        context.fill();
        context.strokeStyle = 'rgba(94,234,212,0.5)';
        context.stroke();
        context.fillStyle = INK.accent;
        context.fillText(label, bx + 8, by + 12);
        void chipW;
      }
      context.restore();
    }

    function paintLesson(context, rect, state, t) {
      const lesson = state.report && state.report.lesson;
      context.save();
      roundRect(context, rect.x, rect.y, rect.w, rect.h, 12);
      context.fillStyle = 'rgba(252,211,77,0.08)';
      context.fill();
      context.strokeStyle = 'rgba(252,211,77,0.35)';
      context.lineWidth = 1;
      context.stroke();

      const pad = 16;
      context.font = '11px ui-monospace, SFMono-Regular, Consolas, monospace';
      context.fillStyle = INK.warm;
      const label = lesson && lesson.topic ? `${say(t, 'lesson')} · ${lesson.topic}` : say(t, 'lesson');
      context.fillText(label, rect.x + pad, rect.y + 20);

      if (!lesson) {
        context.font = '12px ui-sans-serif, system-ui, "PingFang SC", sans-serif';
        context.fillStyle = INK.dim;
        context.fillText(say(t, 'loading'), rect.x + pad, rect.y + 48);
        context.restore();
        return;
      }

      context.font = '600 15px ui-sans-serif, system-ui, "Segoe UI", "PingFang SC", "Microsoft YaHei", sans-serif';
      context.fillStyle = INK.text;
      context.fillText(lesson.title, rect.x + pad, rect.y + 44);

      context.font = '12px ui-sans-serif, system-ui, "Segoe UI", "PingFang SC", "Microsoft YaHei", sans-serif';
      context.fillStyle = 'rgba(234,246,251,0.82)';
      wrapLines((text) => context.measureText(text).width, lesson.one, rect.w - pad * 2, 2)
        .forEach((line, index) => context.fillText(line, rect.x + pad, rect.y + 66 + index * 16));

      context.font = '11.5px ui-sans-serif, system-ui, "Segoe UI", "PingFang SC", "Microsoft YaHei", sans-serif';
      context.fillStyle = INK.dim;
      if (state.answerOpen) {
        context.fillStyle = INK.warm;
        const answer = `${say(t, 'answer')}：${lesson.a}`;
        wrapLines((text) => context.measureText(text).width, answer, rect.w - pad * 2, 2)
          .forEach((line, index) => context.fillText(line, rect.x + pad, rect.y + 96 + index * 15));
      } else {
        context.fillText(`${say(t, 'question')}：${lesson.q}`, rect.x + pad, rect.y + 98);
        context.fillStyle = 'rgba(157,184,196,0.7)';
        context.textAlign = 'right';
        context.fillText(say(t, 'hintCard'), rect.x + rect.w - pad, rect.y + rect.h - 12);
        context.textAlign = 'left';
      }
      context.restore();
    }

    function paintFlash(context, w, h, state, t) {
      if (!state.flash) return;
      context.save();
      context.font = '12px ui-sans-serif, system-ui, "PingFang SC", sans-serif';
      const text = state.flash;
      const width = context.measureText(text).width + 28;
      const x = (w - width) / 2;
      const y = h - 26;
      roundRect(context, x, y, width, 26, 13);
      context.fillStyle = state.flashOk ? 'rgba(94,234,212,0.92)' : 'rgba(248,113,113,0.92)';
      context.fill();
      context.fillStyle = '#04212b';
      context.textAlign = 'center';
      context.textBaseline = 'middle';
      context.fillText(text, w / 2, y + 13.5);
      context.restore();
    }

    /** One frame. Pure function of state + time, so the painter is debuggable. */
    function paint(context, w, h, state, time, t) {
      context.clearRect(0, 0, w, h);
      paintWater(context, w, h, time);
      paintKelp(context, w, h, time);
      paintBubbles(context, w, h, time);
      paintHeader(context, w, state, t);

      const swimming = state.report && state.report.items.length > 0;
      const fishX = swimming ? (w * 0.5 + Math.sin(time * 0.00045) * w * 0.28) : -100;
      const fishY = h - 84 + Math.sin(time * 0.0011) * 8;
      const facing = Math.cos(time * 0.00045) >= 0 ? 1 : -1;

      if (!state.report) {
        context.font = '13px ui-sans-serif, system-ui, "PingFang SC", sans-serif';
        context.fillStyle = INK.dim;
        context.textAlign = 'center';
        context.fillText(state.error ? `${say(t, 'error')}：${state.error}` : say(t, 'loading'), w / 2, h / 2);
        context.textAlign = 'left';
      } else {
        const cards = layoutNews(state.report.items.length, w, h);
        state.report.items.forEach((item, index) => {
          if (cards[index]) paintNewsCard(context, cards[index], item, state, t);
        });
        paintLesson(context, layoutLesson(w, h), state, t);
      }
      paintFish(context, fishX, fishY, 1, facing, time);
      paintFlash(context, w, h, state, t);
    }

    // ------------------------------------------------------------------- panel

    const PanelIcon = () => h('svg', {
      width: 20, height: 20, viewBox: '0 0 20 20', fill: 'none', 'aria-hidden': 'true',
    }, [
      h('path', {
        key: 'cup',
        d: 'M4 7h9v4.2A4.3 4.3 0 0 1 8.7 15.5h-.4A4.3 4.3 0 0 1 4 11.2V7Z',
        stroke: 'currentColor', strokeWidth: 1.4, strokeLinejoin: 'round',
      }),
      h('path', {
        key: 'handle',
        d: 'M13 8.2h1.3a1.9 1.9 0 0 1 0 3.8H13',
        stroke: 'currentColor', strokeWidth: 1.4, strokeLinecap: 'round',
      }),
      h('path', {
        key: 'steam',
        d: 'M7 4.6c.6-.8-.6-1.5 0-2.3M10 4.6c.6-.8-.6-1.5 0-2.3',
        stroke: 'currentColor', strokeWidth: 1.2, strokeLinecap: 'round', opacity: 0.7,
      }),
    ]);

    function AinewsCanvas(props) {
      const t = props.t;
      const hostRef = useRef(null);
      const canvasRef = useRef(null);
      const stateRef = useRef({ report: null, error: '', hover: -1, hoverZone: '', answerOpen: false, flash: '', flashOk: true, lesson: null, translating: {} });
      const frameRef = useRef(0);
      const flashTimer = useRef(0);
      const clickTimer = useRef(0);
      const dprRef = useRef(1);
      const tRef = useRef(t);
      tRef.current = t;
      const [revision, setRevision] = useState(0);

      const load = useCallback(async (nextCard) => {
        const state = stateRef.current;
        try {
          const url = `/dsh-ainews/api/report${nextCard ? '?next=1' : ''}`;
          const response = await fetch(url, { cache: 'no-store' });
          if (!response.ok) throw new Error(`HTTP ${response.status}`);
          const report = parseReport(await response.json());
          if (!report) throw new Error('empty report');
          if (nextCard && report.lesson) state.answerOpen = false;
          state.report = report;
          state.error = '';
        } catch (error) {
          state.error = error instanceof Error ? error.message : String(error);
        }
        setRevision((value) => value + 1);
      }, []);

      const flash = useCallback((text, ok) => {
        const state = stateRef.current;
        state.flash = text;
        state.flashOk = ok;
        window.clearTimeout(flashTimer.current);
        flashTimer.current = window.setTimeout(() => {
          state.flash = '';
          setRevision((value) => value + 1);
        }, 1800);
      }, []);

      const onPointer = useCallback((event) => {
        const canvas = canvasRef.current;
        if (!canvas) return null;
        const rect = canvas.getBoundingClientRect();
        const x = event.clientX - rect.left;
        const y = event.clientY - rect.top;
        const state = stateRef.current;
        const regions = [];
        if (state.report) {
          const cards = layoutNews(state.report.items.length, rect.width, rect.height);
          // The translate chip wins over the card body when both contain the point.
          cards.forEach((card) => regions.push({ ...card.translate, kind: 'translate', index: card.index }));
          cards.forEach((card) => regions.push({ ...card, kind: 'news', index: card.index }));
          regions.push({ ...layoutLesson(rect.width, rect.height), kind: 'lesson' });
        }
        return { hit: hitTest(regions, x, y), x, y };
      }, []);

      const onMove = useCallback((event) => {
        const found = onPointer(event);
        const state = stateRef.current;
        const hit = found && found.hit;
        const hover = hit && (hit.kind === 'news' || hit.kind === 'translate') ? hit.index : -1;
        const zone = hit?.kind === 'translate' ? 'translate' : 'card';
        if (hover !== state.hover || zone !== state.hoverZone) {
          state.hover = hover;
          state.hoverZone = zone;
          const canvas = canvasRef.current;
          if (canvas) canvas.style.cursor = hit ? 'pointer' : 'default';
          setRevision((value) => value + 1);
        }
      }, [onPointer]);

      /** One headline, one call, cached on both ends. */
      const translateItem = useCallback(async (index) => {
        const state = stateRef.current;
        const item = state.report?.items?.[index];
        if (!item || item.zh) return;
        if (state.translating[index] === true) return;
        state.translating = { ...state.translating, [index]: true };
        setRevision((value) => value + 1);
        try {
          const response = await fetch('/dsh-ainews/api/translate', {
            method: 'POST',
            headers: { 'content-type': 'application/json' },
            body: JSON.stringify({ title: item.title }),
          });
          const payload = await response.json().catch(() => null);
          if (!response.ok || !payload || typeof payload.zh !== 'string') {
            throw new Error((payload && payload.error) || `HTTP ${response.status}`);
          }
          state.report.items[index].zh = payload.zh;
          flash(say(t, 'translated'), true);
        } catch (error) {
          flash(`${say(t, 'translateFailed')}：${error instanceof Error ? error.message : String(error)}`, false);
        } finally {
          const next = { ...stateRef.current.translating };
          delete next[index];
          stateRef.current.translating = next;
          setRevision((value) => value + 1);
        }
      }, [flash, t]);

      const onClick = useCallback(async (event) => {
        const found = onPointer(event);
        if (!found || !found.hit) return;
        const state = stateRef.current;
        if (found.hit.kind === 'translate') {
          await translateItem(found.hit.index);
          return;
        }
        if (found.hit.kind === 'news') {
          const item = state.report.items[found.hit.index];
          if (!item) return;
          const target = item.keyword || item.title;
          const ok = await copyText(target);
          flash(ok ? `${say(t, 'copied')}：${target}` : say(t, 'copyFailed'), ok);
          setRevision((value) => value + 1);
          return;
        }
        window.clearTimeout(clickTimer.current);
        clickTimer.current = window.setTimeout(() => {
          state.answerOpen = !state.answerOpen;
          setRevision((value) => value + 1);
        }, 220);
      }, [onPointer, flash, t]);

      const onDoubleClick = useCallback((event) => {
        const found = onPointer(event);
        if (!found || !found.hit || found.hit.kind !== 'lesson') return;
        window.clearTimeout(clickTimer.current);
        load(true);
      }, [onPointer, load]);

      // Load once per mount. `revision` must NOT appear in this effect's deps:
      // bumping it would re-run the loader, which bumps it again (flicker loop).
      useEffect(() => {
        load(false);
      }, [load]);

      useEffect(() => {
        const canvas = canvasRef.current;
        const host = hostRef.current;
        if (!canvas || !host) return undefined;

        const resize = () => {
          const ratio = Math.min(2, window.devicePixelRatio || 1);
          const width = Math.max(280, Math.round(host.clientWidth) || 320);
          const height = Math.max(240, Math.round(host.clientHeight) || 320);
          dprRef.current = ratio;
          const pixelWidth = Math.round(width * ratio);
          const pixelHeight = Math.round(height * ratio);
          // Assigning canvas.width clears the bitmap, so only touch it when the
          // measured size really changed. The painter reads size from the DOM.
          if (canvas.width !== pixelWidth) canvas.width = pixelWidth;
          if (canvas.height !== pixelHeight) canvas.height = pixelHeight;
          canvas.style.width = `${width}px`;
          canvas.style.height = `${height}px`;
        };
        resize();
        const observer = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(resize) : null;
        if (observer) observer.observe(host);

        if (!frameRef.current) {
          const tick = (time) => {
            frameRef.current = window.requestAnimationFrame(tick);
            const context = canvas.getContext('2d');
            if (!context) return;
            context.setTransform(dprRef.current, 0, 0, dprRef.current, 0, 0);
            paint(context, host.clientWidth, host.clientHeight, stateRef.current, time, tRef.current);
          };
          frameRef.current = window.requestAnimationFrame(tick);
        }

        return () => {
          window.cancelAnimationFrame(frameRef.current);
          frameRef.current = 0;
          window.clearTimeout(flashTimer.current);
          window.clearTimeout(clickTimer.current);
          if (observer) observer.disconnect();
        };
      }, []);

      return h('div', {
        ref: hostRef,
        className: 'ainews-canvas-host',
        onMouseMove: onMove,
        onClick: onClick,
        onDoubleClick: onDoubleClick,
        style: {
          position: 'relative',
          width: '100%',
          height: '100%',
          minHeight: '420px',
          overflow: 'hidden',
          background: INK.deep,
        },
      }, h('canvas', { ref: canvasRef, 'aria-label': say(t, 'title'), role: 'img' }));
    }

    function MainView(props) {
      return h(AinewsCanvas, { t: props.t });
    }

    const PANEL_ID = 'ainews.canvas';

    return {
      inject: ['slots', 'locale'],
      apply(ctx) {
        const installDictionaries = () => {
          const locale = ctx.get('locale');
          if (!locale || typeof locale.register !== 'function') return undefined;
          return ctx.effect(() => locale.register('ainews', DICTIONARIES), 'dsh-ainews: dictionaries');
        };
        if (installDictionaries() === undefined) {
          ctx.inject(['locale'], () => installDictionaries());
        }

        try {
          ctx.slots.inject('sidebar.panellist', () => ctx.slots.register({
            name: 'sidebar.panellist',
            id: PANEL_ID,
            order: 120,
            label: () => 'AI 早茶',
            locale: 'ainews',
          }, PanelIcon));
        } catch {
          /* older shell: no sidebar rail */
        }

        try {
          ctx.slots.inject('main', () => ctx.slots.register({
            name: 'main',
            key: PANEL_ID,
            locale: 'ainews',
          }, MainView));
        } catch {
          /* older shell: no full panel */
        }
      },
      __test: { say, parseReport, layoutNews, layoutLesson, hitTest, wrapLines, roundRect: typeof roundRect, paint, DICTIONARIES, FALLBACK, PANEL_ID },
    };
  },
});
