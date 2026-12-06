import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import {
  cleanTranslation,
  createTranslator,
  readTranslations,
  resolveRoute,
  translateHeadline,
  translationKey,
} from '../lib/translate.js';

function fakeLlm(text, { fail = null } = {}) {
  const calls = [];
  return {
    calls,
    listProviders: () => [{ id: 'deepseek', name: 'DeepSeek' }, { id: 'dead', name: 'Dead' }],
    async listModels(provider) {
      if (provider === 'dead') throw new Error('not authenticated');
      return [{ id: 'deepseek-chat' }];
    },
    stream(options) {
      calls.push(options);
      return (async function* chunks() {
        if (fail !== null) throw new Error(fail);
        yield { type: 'reasoning-delta', text: 'thinking' };
        yield { type: 'text-delta', text };
      })();
    },
  };
}

test('translationKey normalizes whitespace and case', () => {
  assert.equal(translationKey('  OpenAI   Ships  A Model '), 'openai ships a model');
  assert.equal(translationKey(''), '');
  assert.equal(translationKey('x'.repeat(400)).length, 300);
});

test('cleanTranslation strips quoting and collapses whitespace', () => {
  assert.equal(cleanTranslation('  “中文标题”  '), '中文标题');
  assert.equal(cleanTranslation('a\n\nb'), 'a b');
  assert.equal(cleanTranslation(null), '');
});

test('readTranslations tolerates a missing or corrupt file', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'ainews-tr-'));
  try {
    assert.deepEqual(readTranslations(join(dir, 'nope.json')), {});
    const file = join(dir, 'bad.json');
    await writeFile(file, '{not json');
    assert.deepEqual(readTranslations(file), {});
    await writeFile(file, JSON.stringify({ a: '好', b: 3, c: '  ' }));
    assert.deepEqual(readTranslations(file), { a: '好' });
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test('resolveRoute honours explicit config and skips failing providers', async () => {
  const explicit = await resolveRoute(fakeLlm('x'), { provider: 'custom', model: 'my-model' });
  assert.deepEqual(explicit, { provider: 'custom', model: 'my-model' });
  const scanned = await resolveRoute(fakeLlm('x'), {});
  assert.deepEqual(scanned, { provider: 'deepseek', model: 'deepseek-chat' });
  assert.equal(await resolveRoute(undefined, {}), null);
  assert.equal(await resolveRoute({ listProviders: () => [], listModels: async () => [] }, {}), null);
});

test('translateHeadline streams text deltas and reports failures', async () => {
  const llm = fakeLlm('一个中文标题');
  const result = await translateHeadline(llm, { provider: 'deepseek', model: 'deepseek-chat' }, 'A headline');
  assert.equal(result.zh, '一个中文标题');
  assert.equal(llm.calls.length, 1);
  assert.equal(llm.calls[0].provider, 'deepseek');
  const broken = await translateHeadline(fakeLlm('x', { fail: 'boom' }), { provider: 'p', model: 'm' }, 'T');
  assert.match(broken.error, /boom/);
  assert.match((await translateHeadline(null, { provider: 'p', model: 'm' }, 'T')).error, /no model service/);
});

test('createTranslator caches on disk and coalesces concurrent requests', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'ainews-tr-'));
  try {
    const file = join(dir, 'translations.json');
    const llm = fakeLlm('缓存标题');
    const translator = createTranslator({ llm, file, configured: {} });
    const [a, b] = await Promise.all([translator.translate('Same headline'), translator.translate('Same headline')]);
    assert.equal(a.zh, '缓存标题');
    assert.equal(b.zh, '缓存标题');
    assert.equal(llm.calls.length, 1, 'concurrent requests share one call');
    const again = await translator.translate('Same headline');
    assert.equal(again.cached, true);
    assert.equal(llm.calls.length, 1);
    assert.deepEqual(readTranslations(file), { 'same headline': '缓存标题' });

    // A fresh translator reads the disk cache and does not call the model.
    const llm2 = fakeLlm('不该被调用');
    const second = createTranslator({ llm: llm2, file, configured: {} });
    const hit = await second.translate('Same headline');
    assert.equal(hit.zh, '缓存标题');
    assert.equal(llm2.calls.length, 0);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test('createTranslator reports a missing route without poisoning the cache', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'ainews-tr-'));
  try {
    const file = join(dir, 'translations.json');
    const translator = createTranslator({ llm: undefined, file });
    const result = await translator.translate('No model here');
    assert.match(result.error, /no translation model/);
    assert.deepEqual(readTranslations(file), {});
    assert.match((await translator.translate('   ')).error, /empty headline/);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});
