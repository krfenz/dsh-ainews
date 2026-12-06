import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { createFeedCache } from '../lib/cache.js';

const DAY = 86_400_000;

async function withTemp(fn) {
  const directory = await mkdtemp(join(tmpdir(), 'ainews-cache-'));
  try {
    const result = fn(directory);
    return result instanceof Promise ? await result : result;
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
}

test('cache writes and reads a record back', async () => {
  await withTemp(async (directory) => {
    const cache = createFeedCache(join(directory, 'feeds'), { now: () => 1000 });
    await cache.write('openai', { items: [{ title: 'x' }], fetchedAt: 1000 });
    const hit = await cache.read('openai');
    assert.equal(hit.data.items.length, 1);
    assert.equal(hit.fresh, true);
    assert.equal(hit.fetchedAt, 1000);
  });
});

test('cache marks records older than the TTL as stale', async () => {
  await withTemp(async (directory) => {
    let clock = 1000;
    const cache = createFeedCache(join(directory, 'feeds'), { ttlMs: DAY, now: () => clock });
    await cache.write('x', { items: [], fetchedAt: 1000 });
    clock = 1000 + 2 * DAY;
    const hit = await cache.read('x');
    assert.equal(hit.fresh, false);
  });
});

test('cache survives a missing directory and reports degraded on write failure', async () => {
  await withTemp(async (directory) => {
    // A file where the directory should be makes mkdir/write fail deterministically.
    const blocked = join(directory, 'blocked');
    await writeFile(blocked, 'not a directory', 'utf8');
    const cache = createFeedCache(join(blocked, 'feeds'));
    const written = await cache.write('x', { items: [{ title: 'memory only' }] });
    assert.equal(written.items.length, 1);
    assert.equal(cache.degraded(), true);
    const hit = await cache.read('x');
    assert.equal(hit.data.items[0].title, 'memory only');
  });
});

test('cache read returns null for unknown ids', async () => {
  await withTemp(async (directory) => {
    const cache = createFeedCache(join(directory, 'feeds'));
    assert.equal(await cache.read('missing'), null);
  });
});

test('cache sanitizes ids into file names', async () => {
  await withTemp(async (directory) => {
    const cache = createFeedCache(join(directory, 'feeds'));
    await cache.write('weird id/with*chars', { items: [] });
    const hit = await cache.read('weird id/with*chars');
    assert.ok(hit);
    assert.equal(hit.data.items.length, 0);
  });
});
