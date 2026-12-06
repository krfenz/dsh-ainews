/**
 * The canvas client ships without a bundler: the shell evaluates the file and
 * reads the module table. These tests evaluate the same source with the same
 * globals the shell provides, so a broken registration or a stray DOM write
 * fails here instead of in the running host.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const here = fileURLToPath(new URL('.', import.meta.url));
const SOURCE = readFileSync(new URL('../client.js', import.meta.url), 'utf8');

function loadBundle() {
  let definition = null;
  const window = {
    __ModuleLoader__: {
      load(value) {
        definition = value;
      },
    },
  };
  const requireStub = (name) => {
    if (name === 'react') {
      return {
        createElement: () => null,
        useState: (initial) => [initial, () => {}],
        useEffect: () => {},
        useCallback: (fn) => fn,
        useRef: (initial) => ({ current: initial }),
      };
    }
    throw new Error(`unexpected require: ${name}`);
  };
  const document = {};
  // eslint-disable-next-line no-new-func
  const run = new Function('window', 'document', SOURCE);
  run(window, document);
  assert.ok(definition, 'window.__ModuleLoader__.load was called');
  return definition.factory(requireStub);
}

function fakeClient() {
  const state = {
    registrations: [],
    effects: [],
    injected: [],
    dictionary: null,
  };
  const slots = {
    inject(name, factory) {
      factory();
    },
    register(options, component) {
      state.registrations.push({ ...options, component });
      return () => {};
    },
  };
  const locale = {
    register(namespace, dictionaries) {
      state.dictionary = { namespace, dictionaries };
      return () => {};
    },
  };
  const ctx = {
    remote: undefined,
    get(name) {
      if (name === 'locale') return locale;
      return undefined;
    },
    effect(factory) {
      if (typeof factory !== 'function') return undefined;
      const dispose = factory();
      state.effects.push(typeof dispose === 'function');
      return () => {};
    },
    inject(names, callback) {
      state.injected.push(names);
      callback(ctx);
    },
    slots,
  };
  return { ctx, state };
}

test('registers a rail icon and a main canvas panel with the same id', () => {
  const bundle = loadBundle();
  const { ctx, state } = fakeClient();
  bundle.apply(ctx);
  const rail = state.registrations.find((entry) => entry.name === 'sidebar.panellist');
  const main = state.registrations.find((entry) => entry.name === 'main');
  assert.ok(rail, 'sidebar.panellist registration');
  assert.ok(main, 'main registration');
  assert.equal(rail.id, bundle.__test.PANEL_ID);
  assert.equal(main.key, bundle.__test.PANEL_ID);
  assert.equal(rail.locale, 'ainews');
  assert.equal(main.locale, 'ainews');
  assert.equal(typeof rail.component, 'function');
  assert.equal(typeof main.component, 'function');
});

test('hands its dictionaries to the locale service through a disposable effect', () => {
  const bundle = loadBundle();
  const { ctx, state } = fakeClient();
  bundle.apply(ctx);
  assert.equal(state.dictionary.namespace, 'ainews');
  assert.deepEqual(Object.keys(state.dictionary.dictionaries).sort(), ['en', 'zh']);
  assert.equal(state.dictionary.dictionaries.zh.panel, 'AI 早茶');
  assert.equal(state.dictionary.dictionaries.en.panel, 'AI Morning Tea');
  assert.deepEqual(state.effects, [true]);
});

test('every language carries the same keys', () => {
  const { DICTIONARIES } = loadBundle().__test;
  assert.deepEqual(Object.keys(DICTIONARIES.en).sort(), Object.keys(DICTIONARIES.zh).sort());
});

test('say() never leaks a raw key', () => {
  const { say, FALLBACK } = loadBundle().__test;
  assert.equal(say(undefined, 'panel'), FALLBACK.panel);
  assert.equal(say(() => 'panel', 'panel'), FALLBACK.panel);
  assert.equal(say(() => '', 'copied'), FALLBACK.copied);
  assert.equal(say(() => 'Leer', 'weekly', { n: 3 }), 'Leer');
  assert.equal(say((key, vars) => `${key}:${vars.n}`, 'week', { n: 3 }), 'week:3');
});

test('parseReport keeps the fields the painter needs', () => {
  const { parseReport } = loadBundle().__test;
  const report = parseReport({
    week: 50,
    items: [
      { title: 'Gemini gets mid-conversation instructions', source: 'Google', date: '12/3', keyword: 'Gemini' },
      { title: '', source: 'x' },
      { nope: true },
    ],
    lesson: { title: '注意力机制', one: '给每个 token 一个「看重」的权重', q: '为什么除 √d_k？', a: '把点积方差拉回 1。', topic: '基础概念' },
    offline: true,
    failures: ['hf: timeout'],
  });
  assert.equal(report.week, 50);
  assert.equal(report.items.length, 1);
  assert.equal(report.items[0].keyword, 'Gemini');
  assert.equal(report.items[0].index, 0);
  assert.equal(report.lesson.title, '注意力机制');
  assert.equal(report.offline, true);
  assert.equal(report.failures.length, 1);
  assert.equal(parseReport(null), null);
  assert.equal(parseReport({}).items.length, 0);
});

test('news cards tile into a grid inside the canvas bounds', () => {
  const { layoutNews } = loadBundle().__test;
  const cards = layoutNews(5, 900, 600);
  assert.equal(cards.length, 5);
  for (const card of cards) {
    assert.ok(card.x >= 0 && card.x + card.w <= 900, 'horizontal bounds');
    assert.ok(card.y >= 0 && card.y + card.h <= 600, 'vertical bounds');
  }
  // no overlap between two neighbouring cards
  assert.ok(cards[1].x >= cards[0].x + cards[0].w);
});

test('hitTest finds the card under the pointer and nothing outside', () => {
  const { layoutNews, layoutLesson, hitTest } = loadBundle().__test;
  const cards = layoutNews(3, 800, 600);
  const first = cards[0];
  assert.equal(hitTest(cards, first.x + 5, first.y + 5).index, 0);
  assert.equal(hitTest(cards, -10, -10), null);
  const lesson = layoutLesson(800, 600);
  assert.equal(hitTest([{ ...lesson, kind: 'lesson' }], lesson.x + 10, lesson.y + 10).kind, 'lesson');
});

test('wrapLines caps the number of lines and marks the ellipsis', () => {
  const { wrapLines } = loadBundle().__test;
  const measure = (text) => text.length * 7;
  const lines = wrapLines(measure, '一周的新闻标题通常很长，需要两行以内展示，这里再多写一些字让它溢出', 70, 2);
  assert.equal(lines.length, 2);
  assert.ok(lines[1].endsWith('…'));
  assert.deepEqual(wrapLines(measure, '', 70, 2), []);
});

test('the paint pipeline runs against a 2d context stub', () => {
  const { paint } = loadBundle().__test;
  const calls = [];
  const gradient = { addColorStop() {} };
  const context = new Proxy({}, {
    get(target, key) {
      if (key === 'measureText') return (text) => ({ width: String(text).length * 7 });
      if (key === 'createLinearGradient') return () => gradient;
      if (['canvas', 'globalAlpha', 'fillStyle', 'strokeStyle', 'lineWidth', 'font', 'textAlign', 'textBaseline', 'lineCap'].includes(key)) {
        return target[key];
      }
      return (...args) => {
        calls.push([key, ...args]);
      };
    },
    set(target, key, value) {
      target[key] = value;
      return true;
    },
  });
  const state = {
    report: {
      week: 50,
      items: [{ index: 0, title: 'Gemini API', source: 'Google', date: '12/3', keyword: 'Gemini' }],
      lesson: { title: '注意力机制', one: '一句话', q: '问题', a: '答案', topic: '基础概念' },
      offline: false,
      failures: [],
    },
    hover: 0,
    answerOpen: true,
    flash: '已复制：Gemini',
    flashOk: true,
  };
  paint(context, 900, 600, state, 1234, undefined);
  const names = calls.map(([name]) => name);
  assert.ok(names.includes('fillRect'), 'paints water');
  assert.ok(names.includes('fillText'), 'paints text');
  assert.ok(names.includes('arc'), 'paints fish and bubbles');
  assert.ok(names.indexOf('fillText') >= 0);
});
