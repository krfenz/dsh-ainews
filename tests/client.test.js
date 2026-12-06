import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';

const ROOT = new URL('..', import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1');
const SOURCE = await readFile(join(ROOT, 'client.js'), 'utf8');

function loadClient() {
  let spec = null;
  const window = {
    __ModuleLoader__: { load: (loaded) => { spec = loaded; } },
    navigator: { language: 'zh-CN' },
  };
  // eslint-disable-next-line no-new-func
  new Function('window', 'document', SOURCE)(window, undefined);
  assert.ok(spec, 'the bundle must call window.__ModuleLoader__.load');
  const react = {
    createElement: (type, props, ...children) => ({ type, props: props || {}, children }),
    useState: (initial) => [typeof initial === 'function' ? initial() : initial, () => {}],
    useEffect: () => {},
    useCallback: (fn) => fn,
    useRef: (current) => ({ current }),
  };
  const exports = spec.factory((name) => {
    if (name === 'react') return react;
    throw new Error(`unexpected require: ${name}`);
  });
  return { id: spec.id, exports };
}

function fakeClient() {
  const registrations = [];
  const effects = [];
  const injected = [];
  const dictionaries = [];
  const ctx = {
    get(key) {
      if (key === 'locale') return { register: (namespace, dict) => dictionaries.push({ namespace, dict }) };
      return undefined;
    },
    effect(factory, label) {
      effects.push(label);
      const cleanup = factory();
      return cleanup;
    },
    inject(deps, callback) {
      injected.push(deps);
      callback({ locale: ctx.get('locale') });
    },
    slots: {
      inject(name, factory) {
        assert.equal(name, 'conversation.composer.dock');
        factory();
      },
      register(options, component) {
        registrations.push({ options, component });
        return { id: options.id };
      },
    },
    remote: { commands: { execute: async () => ({ ok: true, value: { matched: true, result: { kind: 'success', text: '' } } }) } },
  };
  return { ctx, registrations, effects, injected, dictionaries };
}

test('registers one dock region with the documented identity', () => {
  const { id, exports } = loadClient();
  assert.equal(id, 'dsh-ainews');
  const fake = fakeClient();
  exports.apply(fake.ctx);
  assert.equal(fake.registrations.length, 1);
  const { options } = fake.registrations[0];
  assert.equal(options.name, 'conversation.composer.dock');
  assert.equal(options.id, 'ainews.tea');
  assert.equal(options.order, 902);
  assert.equal(options.locale, 'ainews');
  assert.equal(typeof fake.registrations[0].component, 'function');
});

test('installs both locale dictionaries through the locale service', () => {
  const { exports } = loadClient();
  const fake = fakeClient();
  exports.apply(fake.ctx);
  assert.equal(fake.dictionaries.length, 1);
  assert.equal(fake.dictionaries[0].namespace, 'ainews');
  assert.deepEqual(Object.keys(fake.dictionaries[0].dict).sort(), ['en', 'zh']);
});

test('defers locale installation when the service is missing', () => {
  const { exports } = loadClient();
  const fake = fakeClient();
  fake.ctx.get = () => undefined;
  exports.apply(fake.ctx);
  assert.deepEqual(fake.injected, [['locale']]);
});

test('en and zh dictionaries carry the same keys and real values', () => {
  const { exports } = loadClient();
  const { EN, ZH } = exports.__test;
  assert.deepEqual(Object.keys(EN).sort(), Object.keys(ZH).sort());
  for (const key of Object.keys(EN)) {
    assert.ok(EN[key].trim().length > 0, `en.${key} is empty`);
    assert.ok(ZH[key].trim().length > 0, `zh.${key} is empty`);
  }
});

test('parsePanel reads the host payload', () => {
  const { exports } = loadClient();
  const { parsePanel } = exports.__test;
  const text = [
    '早安|AI 早茶 · 第 49 周',
    '热榜|OpenAI launches an agent benchmark|OpenAI|12/5',
    '热榜|HF ships a new vision model|Hugging Face|12/4',
    '画布|0,0,1,0,2,1,1|一,二,三,四,五,六,日',
    '一学|注意力机制|让每个 token 自己决定该看谁|Q、K、V 里谁被匹配？',
    '脚注|抓取于 12/6 15:30 · 5 源 · 0 token',
    '警告|Hacker News: timeout',
  ].join('\n');
  const model = parsePanel(text);
  assert.equal(model.title, 'AI 早茶 · 第 49 周');
  assert.equal(model.hot.length, 2);
  assert.equal(model.hot[0].source, 'OpenAI');
  assert.deepEqual(model.heat, [0, 0, 1, 0, 2, 1, 1]);
  assert.equal(model.days.length, 7);
  assert.match(model.card.title, /注意力/);
  assert.equal(model.offline, false);
  assert.match(model.warning, /timeout/);
});

test('parsePanel flags offline notes and parseCard reads one card line', () => {
  const { exports } = loadClient();
  const { parsePanel, parseCard } = exports.__test;
  const offline = parsePanel('脚注|抓取于 12/4 10:00 · 5 源 · 离线缓存 · 0 token');
  assert.equal(offline.offline, true);
  const card = parseCard('一学|Token|模型看到的是字砖|一个常用字等于几个 token？');
  assert.equal(card.title, 'Token');
  assert.match(card.q, /token/);
  assert.equal(parseCard('没有卡片行'), null);
});

test('heatColor stays inside the rgba range', () => {
  const { exports } = loadClient();
  const { heatColor } = exports.__test;
  assert.match(heatColor(0, 5), /^rgba\(37, 99, 235, 0\.25\)$/);
  assert.match(heatColor(5, 5), /^rgba\(37, 99, 235, 1\.00\)$/);
  assert.match(heatColor(0, 0), /^rgba\(37, 99, 235, 0\.25\)$/);
});

test('styles stay inline: no fixed positioning, no portal, no document writes', () => {
  const { exports } = loadClient();
  const { STYLE } = exports.__test;
  assert.doesNotMatch(STYLE, /position:\s*fixed/);
  assert.doesNotMatch(STYLE, /z-index/);
  assert.doesNotMatch(SOURCE, /document\.head/);
  assert.doesNotMatch(SOURCE, /createPortal/);
  assert.doesNotMatch(SOURCE, /document\.body/);
  assert.match(STYLE, /--dsw-alias-/);
  assert.match(STYLE, /order:\s*-1/);
});

test('component factory survives without a session id or translator', () => {
  const { exports } = loadClient();
  const Component = exports.__test.makeControl(async () => ({ ok: false, error: { message: 'nope' } }));
  assert.equal(typeof Component, 'function');
});
