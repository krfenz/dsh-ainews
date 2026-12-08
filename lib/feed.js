// RSS/Atom ingestion for dsh-ainews.
//
// Only five tags matter (<item>/<entry>, <title>, <link>, <pubDate>/<updated>,
// <description>/<summary>), which is enough for every source the plugin ships
// with. A malformed item is skipped; a malformed *source* is reported and the
// other sources still come back.

/** Built-in sources. Weights bias the ranking; `keywordOnly` marks feeds whose
 *  items are mostly off-topic and must mention AI to be kept. */
export const SOURCES = [
  {
    id: 'hf',
    name: 'Hugging Face',
    url: 'https://huggingface.co/blog/feed.xml',
    weight: 1.0,
  },
  {
    id: 'openai',
    name: 'OpenAI',
    url: 'https://openai.com/news/rss.xml',
    weight: 1.2,
  },
  {
    id: 'google',
    name: 'Google AI',
    url: 'https://blog.google/technology/ai/rss/',
    weight: 1.15,
  },
  {
    id: 'mit',
    name: 'MIT Tech Review',
    url: 'https://www.technologyreview.com/feed/',
    weight: 1.05,
  },
  {
    id: 'hn',
    name: 'Hacker News',
    url: 'https://news.ycombinator.com/rss',
    weight: 0.9,
    keywordOnly: true,
  },
];

const AI_PATTERN =
  /(^|[^a-z])(ai|a\.i\.|llm|llms|model|models|agent|agents|gpt|claude|gemini|llama|transformer|neural|diffusion|inference|fine-?tun|openai|anthropic|deepmind|hugging ?face|machine learning|reinforcement|embedding|rag|moe|quantization)([^a-z]|$)/i;

const ENTITIES = {
  amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ',
  hellip: '…', mdash: '—', ndash: '–', rsquo: '’', lsquo: '‘', rdquo: '”', ldquo: '“',
};

/** Decode the handful of entities that show up in feeds and strip tags. */
export function cleanText(value) {
  if (typeof value !== 'string') return '';
  let text = value
    .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&(#x?[0-9a-f]+|[a-z]+);/gi, (whole, body) => {
      const key = String(body).toLowerCase();
      if (key.startsWith('#x')) return codePoint(Number.parseInt(key.slice(2), 16), whole);
      if (key.startsWith('#')) return codePoint(Number.parseInt(key.slice(1), 10), whole);
      return Object.hasOwn(ENTITIES, key) ? ENTITIES[key] : whole;
    });
  return text.replace(/\s+/g, ' ').trim();
}

function codePoint(value, fallback) {
  if (!Number.isFinite(value) || value < 0 || value > 0x10ffff) return fallback;
  try {
    return String.fromCodePoint(value);
  } catch {
    return fallback;
  }
}

function tagOf(block, names) {
  for (const name of names) {
    const re = new RegExp(`<${name}(?:\\s[^>]*)?>([\\s\\S]*?)</${name}>`, 'i');
    const match = re.exec(block);
    if (match) return match[1];
  }
  return '';
}

function linkOf(block) {
  const inline = /<link(?:\s[^>]*)?>([\s\S]*?)<\/link>/i.exec(block);
  if (inline) {
    const cleaned = cleanText(inline[1]);
    if (cleaned) return cleaned;
  }
  const attr = /<link\s[^>]*href="([^"]+)"/i.exec(block);
  return attr ? cleanText(attr[1]) : '';
}

function dateOf(block) {
  const raw = cleanText(tagOf(block, ['pubDate', 'published', 'updated', 'dc:date']));
  if (!raw) return null;
  const parsed = Date.parse(raw);
  return Number.isFinite(parsed) ? parsed : null;
}

function idOf(block) {
  return cleanText(tagOf(block, ['guid', 'id'])) || '';
}

function truncate(text, max) {
  if (text.length <= max) return text;
  return `${text.slice(0, max - 1).trimEnd()}…`;
}

/**
 * Parse an RSS 2.0 or Atom document.
 * @param {string} xml
 * @param {{id?: string, name?: string, weight?: number, keywordOnly?: boolean, now?: number}} source
 * @returns {Array<{id: string, title: string, link: string, summary: string, date: number|null, source: string, sourceName: string, weight: number}>}
 */
export function parseFeed(xml, source = {}) {
  const sourceId = source.id || 'feed';
  const blocks = [];
  for (const tag of ['item', 'entry']) {
    const re = new RegExp(`<${tag}(?:\\s[^>]*)?>([\\s\\S]*?)</${tag}>`, 'gi');
    let match;
    while ((match = re.exec(xml)) !== null) blocks.push(match[1]);
  }
  const items = [];
  for (const block of blocks) {
    const title = cleanText(tagOf(block, ['title']));
    if (!title) continue;
    const summary = truncate(cleanText(tagOf(block, ['description', 'summary', 'content'])), 320);
    const date = dateOf(block);
    if (source.keywordOnly && !AI_PATTERN.test(`${title} ${summary}`)) continue;
    items.push({
      id: idOf(block) || cleanText(linkOf(block)) || title,
      title,
      link: linkOf(block),
      summary,
      date,
      source: sourceId,
      sourceName: source.name || sourceId,
      weight: typeof source.weight === 'number' ? source.weight : 1,
    });
  }
  return items;
}

/**
 * Download and parse one source. Never throws: failures come back as `error`.
 * @param {object} source one entry of SOURCES
 * @param {{fetchImpl?: Function, timeoutMs?: number, cached?: {etag?: string, lastModified?: string}}} options
 */
export async function fetchSource(source, options = {}) {
  const fetchImpl = options.fetchImpl || globalThis.fetch;
  const timeoutMs = Number.isFinite(options.timeoutMs) ? options.timeoutMs : 8000;
  const headers = {
    'user-agent': 'dsh-ainews/1.0 (+https://github.com/krfenz/dsh-ainews)',
    accept: 'application/rss+xml, application/atom+xml, application/xml;q=0.9, text/xml;q=0.8, */*;q=0.5',
  };
  if (options.cached?.etag) headers['if-none-match'] = options.cached.etag;
  if (options.cached?.lastModified) headers['if-modified-since'] = options.cached.lastModified;
  const startedAt = Date.now();
  try {
    if (typeof fetchImpl !== 'function') throw new Error('no fetch available');
    const signal =
      typeof AbortSignal !== 'undefined' && typeof AbortSignal.timeout === 'function'
        ? AbortSignal.timeout(timeoutMs)
        : undefined;
    const response = await fetchImpl(source.url, { headers, signal, redirect: 'follow' });
    if (response?.status === 304) {
      return { id: source.id, items: null, notModified: true, fetchedAt: startedAt, ms: Date.now() - startedAt };
    }
    if (!response?.ok) throw new Error(`HTTP ${response?.status ?? 'unknown'}`);
    const text = await response.text();
    const items = parseFeed(text, { ...source, now: startedAt });
    return {
      id: source.id,
      items,
      etag: response.headers?.get?.('etag') || null,
      lastModified: response.headers?.get?.('last-modified') || null,
      fetchedAt: startedAt,
      ms: Date.now() - startedAt,
    };
  } catch (error) {
    return {
      id: source.id,
      items: null,
      error: error instanceof Error ? error.message : String(error),
      fetchedAt: startedAt,
      ms: Date.now() - startedAt,
    };
  }
}

/** Turn provider noise into a short, human-readable failure label. */
export function failureLabel(error) {
  const text = String(error instanceof Error ? error.message : error ?? '');
  if (/aborted|timeout|timed out/i.test(text)) return 'timeout';
  if (/fetch failed|ENOTFOUND|ECONNREFUSED|EAI_AGAIN/i.test(text)) return 'network error';
  if (/HTTP (\d+)/.test(text)) return text.match(/HTTP (\d+)/)[0];
  return text.length > 80 ? `${text.slice(0, 80)}…` : text;
}

/** Fetch several sources in parallel and merge their items. */
export async function collectNews(sources = SOURCES, options = {}) {
  const results = await Promise.all(
    sources.map((source) =>
      fetchSource(source, { ...options, cached: options.cachedById?.[source.id] }),
    ),
  );
  const items = [];
  const failures = [];
  for (const result of results) {
    if (result.error) {
      const source = sources.find((candidate) => candidate.id === result.id);
      failures.push({ id: result.id, name: source?.name || result.id, error: failureLabel(result.error) });
    } else if (Array.isArray(result.items)) items.push(...result.items);
  }
  items.sort((a, b) => (b.date ?? 0) - (a.date ?? 0));
  return { items, failures, results };
}

export function isAiRelated(text) {
  return AI_PATTERN.test(String(text || ''));
}
