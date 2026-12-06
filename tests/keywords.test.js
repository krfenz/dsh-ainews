import test from 'node:test';
import assert from 'node:assert/strict';
import { copyKeywordFor, keywordsFor, TERMS, withKeywords } from '../lib/keywords.js';

test('keywordsFor picks canonical model and topic labels', () => {
  assert.deepEqual(keywordsFor('OpenAI launches an agent benchmark', 2), ['OpenAI', 'Agent']);
  assert.deepEqual(keywordsFor('Gemini API gets multimodal upgrades', 2), ['Gemini', '多模态']);
  assert.deepEqual(keywordsFor('How Anthropic approaches alignment', 2), ['Anthropic', '对齐']);
  assert.deepEqual(keywordsFor('国产开源模型发布', 2), ['开源']);
});

test('keywordsFor respects the cap and deduplicates repeated terms', () => {
  assert.deepEqual(keywordsFor('GPT and GPT again, plus Claude', 1), ['GPT']);
  assert.deepEqual(keywordsFor('Claude vs GPT', 3), ['GPT', 'Claude']);
});

test('copyKeywordFor prefers a provided keyword, then any canonical term', () => {
  assert.equal(copyKeywordFor({ title: 'x', keyword: ' Agent ' }), 'Agent');
  assert.equal(copyKeywordFor({ title: 'OpenAI ships GPT-5' }), 'GPT');
  assert.equal(copyKeywordFor({ title: 'How DeepSeek trained its model' }), 'DeepSeek');
});

test('copyKeywordFor never echoes the headline; the client copies the title instead', () => {
  assert.equal(copyKeywordFor({ title: 'A quiet week for machine learning' }), '');
  assert.equal(copyKeywordFor({ title: 'Short' }), '');
  assert.equal(copyKeywordFor({ title: '' }), '');
  assert.equal(copyKeywordFor(undefined), '');
});

test('copyKeywordFor truncates absurdly long keywords', () => {
  const copy = copyKeywordFor({ title: 'x', keyword: 'k'.repeat(80) }, 24);
  assert.ok(copy.length <= 26, copy);
  assert.ok(copy.endsWith('…'), copy);
});

test('withKeywords annotates items without losing the originals', () => {
  const items = [
    { title: 'OpenAI ships an agent', sourceName: 'OpenAI' },
    { title: 'Chips everywhere', sourceName: 'HN' },
  ];
  const annotated = withKeywords(items, 2);
  assert.equal(annotated[0].keyword, 'OpenAI');
  assert.deepEqual(annotated[0].keywords, ['OpenAI', 'Agent']);
  assert.equal(annotated[1].keyword, '芯片');
  assert.equal(items[0].keyword, undefined);
});

test('every term pattern matches its own label exactly once', () => {
  for (const term of TERMS) {
    assert.ok(term.pattern instanceof RegExp, term.label);
    assert.ok(term.pattern.test(term.label), `${term.label} should match itself`);
  }
});
