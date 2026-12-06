import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';

const CLIENT = fileURLToPath(new URL('../client.js', import.meta.url));

async function loadBundle() {
  const source = await readFile(CLIENT, 'utf8');
  const registrations = [];
  const effects = [];
  const injected = [];
  const dictionaries = [];
  const window = { __ModuleLoader__: { load: (mod) => registrations.push(mod) } };
  const run = new Function('window', 'document', `${source}\n//# sourceURL=client.js`);
  run(window, {});
  const mod = registrations[0];
  assert.equal(mod.id, 'dsh-ainews');
  const require = () => ({
    createElement: (type, props, ...children) => ({ type, props, children }),
    useState: (initial) => [initial, () => {}],
    useEffect: (fn) => {
      fn();
    },
    useCallback: (fn) => fn,
    useRef: (initial) => ({ current: initial }),
  });
  return { bundle: mod.factory(require), registrations, effects, injected, dictionaries };
}

function fakeClient({ execute } = {}) {
  const client = {
    registrations: [],
    effects: [],
    injected: [],
    dictionaries: [],
    get(key) {
      if (key === 'locale') return { register: (ns, dicts) => { client.dictionaries.push({ ns, dicts }); return () => {} } }
      return undefined
    },
    effect(factory) {
      const cleanup = factory()
      client.effects.push(cleanup)
    },
    inject(deps, callback) {
      client.injected.push(deps)
      callback({ locale: { register: (ns, dicts) => { client.dictionaries.push({ ns, dicts }); return () => {} } } })
    },
    slots: {
      inject: (name, factory) => {
        client.slotName = name
        for (const registration of factory()) client.registrations.push(registration)
      },
      register: (options, component) => ({ ...options, component }),
    },
    remote: { commands: { execute: execute || (async () => ({ ok: true, value: { result: { kind: 'success', text: '' } } })) } },
  }
  return client
}

test('registers two dock chips: news then knowledge', async () => {
  const { bundle } = await loadBundle()
  const client = fakeClient()
  bundle.apply(client)
  assert.equal(client.slotName, 'conversation.composer.dock')
  assert.equal(client.registrations.length, 2)
  assert.deepEqual(
    client.registrations.map((entry) => entry.id),
    ['ainews.news', 'ainews.learn'],
  )
  assert.deepEqual(
    client.registrations.map((entry) => entry.order),
    [902, 903],
  )
  for (const entry of client.registrations) assert.equal(entry.locale, 'ainews')
  assert.deepEqual(bundle.inject, ['slots', 'remote', 'remote.commands'])
})

test('hands both dictionaries to the locale service through a disposable effect', async () => {
  const { bundle } = await loadBundle()
  const client = fakeClient()
  bundle.apply(client)
  assert.equal(client.dictionaries.length, 1)
  assert.equal(client.dictionaries[0].ns, 'ainews')
  assert.deepEqual(Object.keys(client.dictionaries[0].dicts).sort(), ['en', 'zh'])
  assert.equal(client.effects.length, 1)
  assert.equal(typeof client.effects[0], 'function')
})

test('both languages expose exactly the same UI keys', async () => {
  const { bundle } = await loadBundle()
  const { en, zh } = bundle.__test.DICTIONARIES
  assert.deepEqual(Object.keys(en).sort(), Object.keys(zh).sort())
  for (const key of Object.keys(en)) {
    assert.equal(typeof en[key], 'string')
    assert.ok(en[key].length > 0, key)
    assert.ok(zh[key].length > 0, key)
  }
})

test('say falls back to the bundled dictionary, never to the raw key', async () => {
  const { bundle } = await loadBundle()
  const { say, DICTIONARIES, FALLBACK } = bundle.__test
  assert.equal(say(null, 'newsChip'), FALLBACK.newsChip)
  assert.equal(say(() => 'x', 'newsChip'), 'x')
  assert.equal(say((key) => key, 'newsChip'), FALLBACK.newsChip)
  assert.equal(say(() => { throw new Error('boom') }, 'learnChip'), FALLBACK.learnChip)
  assert.ok(Object.values(DICTIONARIES).every((dict) => dict.newsChip.length > 0))
  assert.equal(say((key) => `zh:${key}`, 'newsChip'), 'zh:newsChip')
})

test('parseNews reads the host protocol into rows with keywords', async () => {
  const { bundle } = await loadBundle()
  const text = [
    '标题|AI 新闻 · 第 50 周|5 条 · 0 token',
    '条目|1|OpenAI ships a reasoning model|OpenAI|12/4|OpenAI',
    '条目|2|Gemini API gets agent updates|Google AI|12/3|Gemini',
    '尾注|抓取于 04:28 · 5 源',
    '警示|Hacker News: timeout',
  ].join('\n')
  const news = bundle.__test.parseNews(text)
  assert.equal(news.title, 'AI 新闻 · 第 50 周')
  assert.equal(news.meta, '5 条 · 0 token')
  assert.equal(news.items.length, 2)
  assert.deepEqual(news.items[0], {
    n: '1',
    title: 'OpenAI ships a reasoning model',
    source: 'OpenAI',
    date: '12/4',
    keyword: 'OpenAI',
  })
  assert.equal(news.foot, '抓取于 04:28 · 5 源')
  assert.equal(news.warning, 'Hacker News: timeout')
})

test('parseLearn reads the single knowledge line', async () => {
  const { bundle } = await loadBundle()
  const card = bundle.__test.parseLearn('知识|注意力机制|一句话|自测问|自测答|基础概念')
  assert.deepEqual(card, { title: '注意力机制', one: '一句话', q: '自测问', a: '自测答', topic: '基础概念' })
  assert.equal(bundle.__test.parseLearn('nothing here'), null)
})

test('the parsers still read the 1.0 payload, so a page refresh never empties the panel', async () => {
  const { bundle } = await loadBundle()
  const news = bundle.__test.parseNews([
    '早安|AI 早茶 · 第 49 周',
    '热榜|Gemini API supports mid-conversation instructions|Google AI|12/3',
    '热榜|OpenAI publishes a joint statement|OpenAI|12/4',
    '画布|3,1,4|一,二,三',
  ].join('\n'))
  assert.equal(news.title, 'AI 早茶 · 第 49 周')
  assert.equal(news.items.length, 2)
  assert.equal(news.items[1].title, 'OpenAI publishes a joint statement')
  assert.equal(news.items[1].source, 'OpenAI')
  assert.equal(news.items[0].n, '1')

  const card = bundle.__test.parseLearn('一学|注意力机制|一句话|自测问')
  assert.deepEqual(card, { title: '注意力机制', one: '一句话', q: '自测问', a: '', topic: '' })
})

test('copyText resolves true only when the clipboard accepts the write', async () => {
  const { bundle } = await loadBundle()
  const { copyText } = bundle.__test
  const hadNavigator = Object.getOwnPropertyDescriptor(globalThis, 'navigator')
  const writes = []
  try {
    Object.defineProperty(globalThis, 'navigator', {
      configurable: true,
      value: { clipboard: { writeText: async (text) => writes.push(text) } },
    })
    assert.equal(await copyText('Gemini'), true)
    assert.deepEqual(writes, ['Gemini'])
    Object.defineProperty(globalThis, 'navigator', { configurable: true, value: {} })
    assert.equal(await copyText('nope'), false)
  } finally {
    if (hadNavigator) Object.defineProperty(globalThis, 'navigator', hadNavigator)
    else delete globalThis.navigator
  }
})

test('the style stays inside the dock: tokens, no fixed layer, no document writes', async () => {
  const { bundle } = await loadBundle()
  const source = await readFile(CLIENT, 'utf8')
  assert.match(bundle.__test.STYLE, /--dsw-alias-label-primary/)
  assert.match(bundle.__test.STYLE, /--dsw-alias-card-fill/)
  assert.doesNotMatch(bundle.__test.STYLE, /position:\s*fixed/)
  assert.doesNotMatch(source, /document\.(head|body|createElement)/)
  assert.doesNotMatch(source, /createPortal/)
  assert.match(source, /locale\.register\('ainews'/)
})

test('both chips render a closed state without a translator or session', async () => {
  const { bundle } = await loadBundle()
  const News = bundle.__test.makeNews(async () => ({ ok: true, value: { text: '' } }))
  const Learn = bundle.__test.makeLearn(async () => ({ ok: true, value: { text: '' } }))
  const news = News({})
  const learn = Learn({})
  assert.equal(news.type, 'div')
  assert.equal(news.props.className, 'ainews-wrap')
  assert.equal(learn.props.className, 'ainews-wrap')
  const chip = news.children[0][0]
  assert.equal(chip.type, 'button')
  assert.equal(chip.props['aria-expanded'], false)
})

test('a missing session command surface degrades to an error, not a throw', async () => {
  const { bundle } = await loadBundle()
  const client = fakeClient()
  client.remote = undefined
  bundle.apply(client)
  assert.equal(client.registrations.length, 2)
})
