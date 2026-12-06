import test from 'node:test';
import assert from 'node:assert/strict';
import { CARDS, TOPICS, cardForDay, cardText, pickCard, randomCard, topicName } from '../lib/cards.js';

const DAY = 86_400_000;

test('the deck is large enough, complete and free of duplicates', () => {
  assert.ok(CARDS.length >= 30, `deck too small: ${CARDS.length}`);
  const ids = new Set();
  for (const card of CARDS) {
    assert.ok(card.id && card.topic, `card ${card.id} is missing id/topic`);
    assert.equal(ids.has(card.id), false, `duplicate card id ${card.id}`);
    ids.add(card.id);
    assert.ok(TOPICS.some((topic) => topic.id === card.topic), `card ${card.id} has unknown topic ${card.topic}`);
    for (const field of ['one', 'analogy', 'q', 'a']) {
      assert.equal(typeof card[field], 'string', `${card.id}.${field} must be a string`);
      assert.ok(card[field].trim().length > 4, `${card.id}.${field} is too short`);
    }
    assert.ok(card.title.zh && card.title.en, `${card.id} needs both titles`);
  }
});

test('every topic is represented', () => {
  for (const topic of TOPICS) {
    assert.ok(CARDS.some((card) => card.topic === topic.id), `topic ${topic.id} has no cards`);
  }
});

test('cardForDay is deterministic per UTC day', () => {
  const now = Date.parse('2026-12-06T12:00:00Z');
  const first = cardForDay(CARDS, now);
  const second = cardForDay(CARDS, now + 1_000);
  const nextDay = cardForDay(CARDS, now + DAY);
  assert.equal(first.id, second.id);
  assert.notEqual(first.id, nextDay.id);
  assert.ok(first.id && nextDay.id);
});

test('pickCard finds by card id, topic id and title fragment', () => {
  const card = CARDS[0];
  assert.equal(pickCard(CARDS, card.id).id, card.id);
  const archCard = CARDS.find((entry) => entry.topic === 'arch');
  assert.equal(pickCard(CARDS, 'arch').topic, 'arch');
  assert.equal(pickCard(CARDS, archCard.title.zh).id, archCard.id);
  assert.equal(pickCard(CARDS, 'no-such-card'), null);
  assert.equal(pickCard(CARDS, ''), null);
});

test('randomCard never repeats the excluded card', () => {
  const excluded = CARDS[0].id;
  for (let attempt = 0; attempt < 20; attempt += 1) {
    const card = randomCard(CARDS, excluded, Math.random);
    assert.notEqual(card.id, excluded);
  }
});

test('topicName is localized and falls back to the id', () => {
  assert.equal(topicName('arch', 'zh'), '模型结构');
  assert.equal(topicName('arch', 'en'), 'Architecture');
  assert.equal(topicName('nope', 'zh'), 'nope');
});

test('cardText includes the self-check line and hides the answer by default', () => {
  const card = CARDS[0];
  const hidden = cardText(card);
  assert.match(hidden, new RegExp(card.title.zh));
  assert.match(hidden, /自查：/);
  assert.doesNotMatch(hidden, /答案：/);
  assert.match(cardText(card, { showAnswer: true }), /答案：/);
  assert.equal(cardText(null), '');
});
