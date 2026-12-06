// File-backed feed cache with a 48h TTL.
//
// When the cache directory is missing or read-only the store degrades to an
// in-memory map instead of failing the tool call, and `degraded()` reports it so
// the panel can say so.

import { mkdir, readFile, rename, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';

const DAY = 86_400_000;

export function createFeedCache(directory, options = {}) {
  const ttlMs = Number.isFinite(options.ttlMs) ? options.ttlMs : 2 * DAY;
  const now = typeof options.now === 'function' ? options.now : () => Date.now();
  const memory = new Map();
  let degraded = false;
  let ready = null;

  async function ensureDir() {
    if (!ready) {
      ready = mkdir(directory, { recursive: true }).catch(() => {
        degraded = true;
      });
    }
    return ready;
  }

  function fileFor(id) {
    return join(directory, `${String(id || 'feed').replace(/[^a-z0-9_-]/gi, '_')}.json`);
  }

  async function read(id) {
    await ensureDir();
    const file = fileFor(id);
    try {
      const raw = await readFile(file, 'utf8');
      const value = JSON.parse(raw);
      if (value && typeof value === 'object') {
        memory.set(id, value);
        return { data: value, fresh: isFresh(value), fetchedAt: value.fetchedAt ?? null };
      }
    } catch {
      // fall through to memory
    }
    const cached = memory.get(id);
    return cached ? { data: cached, fresh: isFresh(cached), fetchedAt: cached.fetchedAt ?? null } : null;
  }

  async function write(id, payload) {
    const record = { ...payload, fetchedAt: payload?.fetchedAt ?? now() };
    memory.set(id, record);
    await ensureDir();
    const file = fileFor(id);
    const tmp = `${file}.${process.pid}.tmp`;
    try {
      await mkdir(dirname(file), { recursive: true });
      await writeFile(tmp, `${JSON.stringify(record, null, 2)}\n`, 'utf8');
      await rename(tmp, file);
    } catch {
      degraded = true;
    }
    return record;
  }

  function isFresh(record) {
    const at = Number(record?.fetchedAt);
    if (!Number.isFinite(at)) return false;
    return now() - at < ttlMs;
  }

  return {
    directory,
    ttlMs,
    read,
    write,
    isFresh,
    degraded: () => degraded,
    all: () => new Map(memory),
  };
}
