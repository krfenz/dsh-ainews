import test from 'node:test';
import assert from 'node:assert/strict';
import { freshness, heatByDay, normalizeTitle, rank, scoreItem } from '../lib/rank.js';

const DAY = 86_400_000;
const NOW = Date.parse('2026-12-06T12:00:00Z');
const item = (overrides) => ({
  id: overrides.id || overrides.title,
  title: overrides.title,
  summary: overrides.summary || '',
  date: overrides.date ?? NOW,
  source: overrides.source || 'demo',
  sourceName: overrides.sourceName || 'Demo',
  weight: overrides.weight ?? 1,
  ...overrides,
});

test('freshness decays inside the window and drops past it', () => {
  assert.equal(freshness(NOW, NOW, 7), 1);
  assert.ok(freshness(NOW - 3 * DAY, NOW, 7) < 1);
  assert.ok(freshness(NOW - 3 * DAY, NOW, 7) >= 0.4);
  assert.equal(freshness(NOW - 8 * DAY, NOW, 7), 0);
  assert.equal(freshness(null, NOW, 7), 0.6);
});

test('normalizeTitle ignores case, punctuation and spacing', () => {
  assert.equal(normalizeTitle('  New Model, Ships! '), 'new model ships');
  assert.equal(normalizeTitle('New   Model  ships'), normalizeTitle('new model ships'));
});

test('rank dedupes by normalized title and keeps the best score', () => {
  const older = item({ title: 'Model ships today', date: NOW - 5 * DAY, weight: 1 });
  const newer = item({ title: 'model ships TODAY!', date: NOW, weight: 1, sourceName: 'Other' });
  const ranked = rank([older, newer], { days: 7, count: 5, now: NOW });
  assert.equal(ranked.length, 1);
  assert.equal(ranked[0].sourceName, 'Other');
});

test('rank drops items older than the window and undated items rank lower', () => {
  const stale = item({ title: 'Too old', date: NOW - 10 * DAY });
  const fresh = item({ title: 'Brand new model release' });
  const undated = item({ title: 'Undated note', date: null });
  const ranked = rank([stale, fresh, undated], { days: 7, count: 5, now: NOW });
  assert.deepEqual(ranked.map((entry) => entry.title), ['Brand new model release', 'Undated note']);
  assert.equal(ranked[0].why.includes('官方发布'), true);
});

test('source weight and freshness order the list deterministically', () => {
  const openai = item({ title: 'OpenAI launches a new model', weight: 1.2, date: NOW });
  const hn = item({ title: 'Some blog post', weight: 0.9, date: NOW });
  const ranked = rank([hn, openai], { days: 7, count: 2, now: NOW });
  assert.equal(ranked[0].title, 'OpenAI launches a new model');
  assert.ok(ranked[0].score > ranked[1].score);
});

test('topic boost rewards official/safety vocabulary', () => {
  const plain = scoreItem(item({ title: 'A quiet week' }), { now: NOW, days: 7 });
  const official = scoreItem(item({ title: 'Official: new model released' }), { now: NOW, days: 7 });
  const safety = scoreItem(item({ title: 'Safety alignment update' }), { now: NOW, days: 7 });
  assert.ok(official > plain);
  assert.ok(safety > plain);
});

test('rank clamps count and days and skips malformed rows', () => {
  const many = Array.from({ length: 30 }, (_, index) => item({ title: `Model story ${index}` }));
  const ranked = rank(many, { days: 7, count: 100, now: NOW });
  assert.equal(ranked.length, 20);
  assert.deepEqual(rank([null, {}, { title: '   ' }], { now: NOW }), []);
});

test('heatByDay buckets the last seven days, newest on the right', () => {
  const items = [
    item({ title: 'today', date: NOW }),
    item({ title: 'today-2', date: NOW }),
    item({ title: 'yesterday', date: NOW - DAY }),
    item({ title: 'six days', date: NOW - 6 * DAY }),
    item({ title: 'eight days', date: NOW - 8 * DAY }),
  ];
  assert.deepEqual(heatByDay(items, { now: NOW, days: 7 }), [1, 0, 0, 0, 0, 1, 2]);
});
