import test from 'node:test';
import assert from 'node:assert/strict';
import { cleanText, collectNews, fetchSource, parseFeed, isAiRelated, SOURCES } from '../lib/feed.js';

const RSS = `<?xml version="1.0"?>
<rss version="2.0"><channel>
  <title>Example</title>
  <item>
    <title><![CDATA[New model ships &amp; benchmark rises]]></title>
    <link>https://example.com/a</link>
    <description><![CDATA[<p>An <b>AI</b> model &quot;lands&quot; today.</p>]]></description>
    <pubDate>Thu, 03 Dec 2026 18:00:00 +0000</pubDate>
    <guid>https://example.com/a</guid>
  </item>
  <item>
    <title>No date here</title>
    <link>https://example.com/b</link>
  </item>
  <item>
    <link>https://example.com/no-title</link>
  </item>
</channel></rss>`;

const ATOM = `<?xml version="1.0" encoding="utf-8"?>
<feed xmlns="http://www.w3.org/2005/Atom">
  <entry>
    <title>Agent tool use in production</title>
    <link href="https://example.org/post"/>
    <summary>Agents calling tools at scale.</summary>
    <updated>2026-12-04T10:00:00Z</updated>
  </entry>
</feed>`;

test('cleanText decodes entities, strips CDATA and tags', () => {
  assert.equal(cleanText('<![CDATA[A &amp; B]]>'), 'A & B');
  assert.equal(cleanText('<p>hello</p> <b>world</b>'), 'hello world');
  assert.equal(cleanText('it&#39;s &#x27;quoted&#x27;'), "it's 'quoted'");
  assert.equal(cleanText('   spaced \n text  '), 'spaced text');
});

test('parseFeed reads RSS 2.0, skips untitled items, keeps undated ones', () => {
  const items = parseFeed(RSS, { id: 'demo', name: 'Demo', weight: 1.2 });
  assert.equal(items.length, 2);
  const [first, second] = items;
  assert.equal(first.title, 'New model ships & benchmark rises');
  assert.equal(first.link, 'https://example.com/a');
  assert.match(first.summary, /An AI model "lands" today\./);
  assert.equal(typeof first.date, 'number');
  assert.equal(first.source, 'demo');
  assert.equal(first.sourceName, 'Demo');
  assert.equal(first.weight, 1.2);
  assert.equal(second.date, null);
  assert.ok(items.every((item) => item.title.length > 0));
});

test('parseFeed reads Atom entries with link href and updated', () => {
  const items = parseFeed(ATOM, { id: 'atom', name: 'Atom' });
  assert.equal(items.length, 1);
  assert.equal(items[0].link, 'https://example.org/post');
  assert.equal(items[0].summary, 'Agents calling tools at scale.');
  assert.equal(items[0].weight, 1);
  assert.ok(Number.isFinite(items[0].date));
});

test('keywordOnly sources drop off-topic items', () => {
  const xml = `<rss><channel>
    <item><title>My favourite pasta recipe</title><link>https://x/1</link></item>
    <item><title>New LLM benchmark for agents</title><link>https://x/2</link></item>
  </channel></rss>`;
  const items = parseFeed(xml, { id: 'hn', name: 'HN', keywordOnly: true });
  assert.deepEqual(items.map((item) => item.title), ['New LLM benchmark for agents']);
});

test('isAiRelated matches model vocabulary, not substring noise', () => {
  assert.equal(isAiRelated('A new AI model'), true);
  assert.equal(isAiRelated('the mail arrived'), false);
  assert.equal(isAiRelated('LLMs and agents'), true);
});

test('fetchSource reports 304 as notModified', async () => {
  const result = await fetchSource({ id: 'x', url: 'https://example.com/feed', name: 'X' }, {
    fetchImpl: async () => ({ status: 304, ok: false, headers: { get: () => null } }),
  });
  assert.equal(result.notModified, true);
  assert.equal(result.items, null);
});

test('fetchSource turns network errors into an error result', async () => {
  const result = await fetchSource({ id: 'x', url: 'https://example.com/feed', name: 'X' }, {
    fetchImpl: async () => {
      throw new Error('boom');
    },
  });
  assert.equal(result.items, null);
  assert.match(result.error, /boom/);
});

test('fetchSource parses a 200 response', async () => {
  const result = await fetchSource({ id: 'x', url: 'https://example.com/feed', name: 'X', weight: 1.1 }, {
    fetchImpl: async () => ({
      status: 200,
      ok: true,
      headers: { get: (name) => (name === 'etag' ? '"abc"' : null) },
      text: async () => RSS,
    }),
  });
  assert.equal(result.items.length, 2);
  assert.equal(result.etag, '"abc"');
});

test('collectNews keeps successes when one source fails', async () => {
  const calls = [];
  const fetchImpl = async (url) => {
    calls.push(url);
    if (String(url).includes('bad')) throw new Error('down');
    return { status: 200, ok: true, headers: { get: () => null }, text: async () => RSS };
  };
  const sources = [
    { id: 'ok', name: 'OK', url: 'https://ok/feed', weight: 1 },
    { id: 'bad', name: 'Bad', url: 'https://bad/feed', weight: 1 },
  ];
  const result = await collectNews(sources, { fetchImpl });
  assert.equal(calls.length, 2);
  assert.equal(result.failures.length, 1);
  assert.equal(result.failures[0].id, 'bad');
  assert.equal(result.items.length, 2);
});

test('shipped source list stays well-formed', () => {
  const ids = new Set();
  for (const source of SOURCES) {
    assert.ok(source.id && source.name && source.url, `source ${source.id} is incomplete`);
    assert.match(source.url, /^https:\/\//);
    assert.ok(source.weight > 0);
    assert.equal(ids.has(source.id), false, `duplicate source id ${source.id}`);
    ids.add(source.id);
  }
  assert.ok(SOURCES.length >= 4);
});
