// dsh-ainews host half: tool calls, the /ainews command, the local feed cache,
// and the panel payload the composer-dock chip renders.
//
// Everything that reaches the panel is computed locally (RSS fetch + ranking +
// card deck). The plug-in calls a model in exactly one place: translating a
// headline the reader explicitly clicked, cached per headline in
// `translations.json`, so a second click costs nothing.

import { collectNews, isAiRelated, SOURCES } from './lib/feed.js';
import { rank } from './lib/rank.js';
import { createFeedCache } from './lib/cache.js';
import {
  CARDS,
  TOPICS,
  cardForDay,
  cardText,
  pickCard,
  randomCard,
  topicName,
} from './lib/cards.js';
import { withKeywords } from './lib/keywords.js';
import { createTranslator, translationKey } from './lib/translate.js';

const DAY = 86_400_000;
const DAY_NAMES = ['一', '二', '三', '四', '五', '六', '日'];
const WEEK_VERSION = 1;

const textOutput = (description) => ({
  description,
  schema: {
    type: 'object',
    additionalProperties: false,
    properties: { text: { type: 'string' } },
    required: ['text'],
  },
  render: (_args, value) => [{ type: 'text', text: String(value?.text ?? '') }],
});

function presentCall(title) {
  return () => ({ card: 'generic', title, kind: 'other' });
}

function safeGet(ctx, key) {
  try {
    return typeof ctx?.get === 'function' ? ctx.get(key) : undefined;
  } catch {
    return undefined;
  }
}

/**
 * The canvas only ever calls these routes from the page the host itself served.
 * A foreign page in the same browser (or a stray local tab) sends a different
 * `Origin`, so refuse it: translation costs a model call, and the report is
 * still worth keeping off other tabs' reach. Requests without an `Origin`
 * header (curl, health probes) are allowed only on a loopback host.
 */
function sameOrigin(req) {
  const host = String(req?.headers?.host ?? '').toLowerCase();
  const bare = host.replace(/:\d+$/, '');
  const loopback = bare === 'localhost' || bare === '127.0.0.1' || bare === '[::1]' || bare === '::1';
  const origin = req?.headers?.origin;
  if (typeof origin !== 'string' || origin.length === 0) return loopback;
  try {
    const from = new URL(origin);
    return from.host.toLowerCase() === host;
  } catch {
    return false;
  }
}

/** Read a small JSON body; anything malformed or oversized resolves to null. */
function readJsonBody(req, limit = 8 * 1024) {
  return new Promise((resolve) => {
    const chunks = [];
    let size = 0;
    req.on('data', (chunk) => {
      size += chunk.length;
      if (size > limit) {
        resolve(null);
        try { req.destroy(); } catch { /* already gone */ }
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => {
      try {
        resolve(JSON.parse(Buffer.concat(chunks).toString('utf8')));
      } catch {
        resolve(null);
      }
    });
    req.on('error', () => resolve(null));
  });
}

function resolveHome(ctx) {
  const profileContext = safeGet(ctx, 'profileContext');
  if (typeof profileContext?.home === 'string' && profileContext.home.length > 0) return profileContext.home;
  if (typeof process.env.DSH_HOME === 'string' && process.env.DSH_HOME.length > 0) return process.env.DSH_HOME;
  const base = process.env.USERPROFILE || process.env.HOME || process.cwd();
  return `${base}/.dsh`;
}

function resolveProfileName(ctx) {
  const profileContext = safeGet(ctx, 'profileContext');
  if (typeof profileContext?.name === 'string' && profileContext.name.length > 0) return profileContext.name;
  if (typeof process.env.DSH_PROFILE === 'string' && process.env.DSH_PROFILE.length > 0) return process.env.DSH_PROFILE;
  return 'default';
}

function dataDirectory(ctx) {
  return `${resolveHome(ctx)}/ainews/${resolveProfileName(ctx)}`;
}

function shortDate(value) {
  if (!Number.isFinite(value)) return '无日期';
  const date = new Date(value);
  return `${date.getMonth() + 1}/${date.getDate()}`;
}

function clock(value) {
  const date = new Date(Number.isFinite(value) ? value : Date.now());
  const pad = (n) => String(n).padStart(2, '0');
  return `${date.getMonth() + 1}/${date.getDate()} ${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

function weekNumber(now) {
  const date = new Date(now);
  const start = new Date(date.getFullYear(), 0, 1);
  const days = Math.floor((date - start) / DAY);
  return Math.ceil((days + start.getDay() + 1) / 7);
}

function parseCount(value, fallback, min, max) {
  const number = Number(value);
  if (!Number.isFinite(number)) return fallback;
  return Math.min(max, Math.max(min, Math.round(number)));
}

/** Lazy, cached news service shared by tools and the command. */
function createNewsService(ctx) {
  const directory = dataDirectory(ctx);
  const cache = createFeedCache(`${directory}/feeds`, { ttlMs: 2 * DAY });
  let report = null;
  let pending = null;

  async function refresh({ force = false } = {}) {
    if (!force && report && Date.now() - report.fetchedAt < 30 * 60_000) return report;
    if (pending) return pending;
    pending = (async () => {
      const cachedById = {};
      const usable = {};
      for (const source of SOURCES) {
        const cached = await cache.read(source.id);
        cachedById[source.id] = cached?.data
          ? { etag: cached.data.etag, lastModified: cached.data.lastModified }
          : undefined;
        if (!force && cached?.fresh && Array.isArray(cached.data?.items)) usable[source.id] = cached.data;
      }
      const missing = force ? SOURCES : SOURCES.filter((source) => !usable[source.id]);
      // The desktop host's fetch stack is slower than plain Node on some
      // networks, so a slow feed gets one patient retry before it counts as a
      // failure. Timeouts are the only error that is retried (no 404 loops).
      let collected = await collectNews(missing, { timeoutMs: 8000, cachedById });
      const timedOut = (collected.results ?? []).filter((entry) => entry.error && /timeout|aborted/i.test(String(entry.error)));
      if (timedOut.length > 0) {
        const retrySources = missing.filter((source) => timedOut.some((entry) => entry.id === source.id));
        const retried = await collectNews(retrySources, { timeoutMs: 15000, cachedById });
        const byId = new Map((retried.results ?? []).map((entry) => [entry.id, entry]));
        collected = { ...collected, results: collected.results.map((entry) => byId.get(entry.id) ?? entry) };
      }
      const statuses = [];
      const items = [];
      const failures = [];
      for (const source of SOURCES) {
        if (usable[source.id]) {
          items.push(...usable[source.id].items);
          statuses.push({ id: source.id, name: source.name, items: usable[source.id].items.length, fetchedAt: usable[source.id].fetchedAt, cached: true });
          continue;
        }
        const result = collected.results.find((entry) => entry.id === source.id);
        if (!result) continue;
        if (result.notModified) {
          const cached = await cache.read(source.id);
          if (cached?.data?.items) {
            items.push(...cached.data.items);
            statuses.push({ id: source.id, name: source.name, items: cached.data.items.length, fetchedAt: cached.data.fetchedAt, cached: true });
          }
          continue;
        }
        if (result.error || !Array.isArray(result.items)) {
          const cached = await cache.read(source.id);
          if (cached?.data?.items) {
            items.push(...cached.data.items);
            statuses.push({ id: source.id, name: source.name, items: cached.data.items.length, fetchedAt: cached.data.fetchedAt, cached: true, stale: true });
          } else {
            failures.push({ id: source.id, name: source.name, error: result.error || 'empty feed' });
            statuses.push({ id: source.id, name: source.name, items: 0, fetchedAt: result.fetchedAt, error: result.error || 'empty feed' });
          }
          continue;
        }
        await cache.write(source.id, {
          etag: result.etag,
          lastModified: result.lastModified,
          fetchedAt: result.fetchedAt,
          items: result.items,
        });
        items.push(...result.items);
        statuses.push({ id: source.id, name: source.name, items: result.items.length, fetchedAt: result.fetchedAt, cached: false });
      }
      // `offline` means "nothing to show", not "served from the 48h cache":
      // a fresh cache is the normal, zero-network path and must not be reported
      // as a failure (v2.1.3 fix — it used to claim all five sources failed).
      const fetchedCount = statuses.filter((status) => !status.cached && !status.error).length;
      const allFailed = SOURCES.length > 0 && failures.length >= SOURCES.length;
      report = {
        items,
        statuses,
        failures,
        fetchedAt: Date.now(),
        offline: items.length === 0 || allFailed,
        cachedOnly: fetchedCount === 0 && items.length > 0,
        degraded: cache.degraded(),
      };
      return report;
    })().finally(() => {
      pending = null;
    });
    return pending;
  }

  return { refresh, directory, degraded: () => cache.degraded() };
}

function filterByTopic(items, topic) {
  const needle = String(topic || '').trim().toLowerCase();
  if (!needle) return items;
  return items.filter((item) => `${item.title} ${item.summary}`.toLowerCase().includes(needle));
}

function briefLines(news, { days = 7, count = 5, topic = '', now = Date.now() } = {}) {
  const pool = filterByTopic(news.items, topic).filter((item) => isAiRelated(`${item.title} ${item.summary}`));
  const ranked = rank(pool, { days, count, now });
  const lines = [];
  if (news.offline) lines.push(`⚠ 离线模式：抓取失败且无可用缓存（${clock(news.fetchedAt)}）`);
  else if (news.cachedOnly) lines.push(`📦 本地缓存：48 小时内抓过，本次未联网（${clock(news.fetchedAt)}）`);
  lines.push(`AI 早茶 · 第 ${weekNumber(now)} 周 · 最近 ${days} 天`);
  if (ranked.length === 0) {
    lines.push('本周没有抓到相关新闻；试试 /ainews sources 看各源状态。');
    return { lines, ranked };
  }
  ranked.forEach((item, index) => {
    lines.push(`${index + 1}. ${item.title}`);
    lines.push(`   ${item.sourceName} · ${shortDate(item.date)} · ${item.why}`);
  });
  const footer = `数据抓取于 ${clock(news.fetchedAt)} · ${(news.statuses ?? []).length} 源 · 本地计算 0 token`;
  lines.push(footer);
  return { lines, ranked };
}

/**
 * Structured payload for the news chip (one `key|field|field` line each).
 *
 * The client splits on `|`; titles never contain a pipe because a headline
 * with a pipe would be rejected by the source parser anyway.
 */
function newsPayload(news, { days = 7, count = 5, now = Date.now() } = {}) {
  const { ranked } = briefLines(news, { days, count, now });
  const items = withKeywords(ranked.slice(0, count));
  const lines = [`标题|AI 新闻 · 第 ${weekNumber(now)} 周|${items.length} 条 · 0 token`];
  if (items.length === 0) {
    lines.push('条目|0|本周没有抓到新闻|看信源状态|—|—');
  } else {
    items.forEach((item, index) => {
      lines.push(`条目|${index + 1}|${item.title}|${item.sourceName}|${shortDate(item.date)}|${item.keyword}`);
    });
  }
  const statuses = Array.isArray(news.statuses) ? news.statuses : [];
  const failures = Array.isArray(news.failures) ? news.failures : [];
  const mode = news.offline ? ' · 离线无缓存' : news.cachedOnly ? ' · 本地缓存' : '';
  const okSources = statuses.filter((status) => !status.error).length;
  lines.push(`尾注|抓取于 ${clock(news.fetchedAt)} · ${okSources} 源${mode}`);
  if (failures.length > 0) {
    lines.push(`警示|${failures.map((failure) => `${failure.name}: ${failure.error}`).join('；')}`);
  }
  return lines.join('\n');
}

/** Structured payload for the knowledge chip: one card, answer reveal client-side. */
function learnPayload(card, { now = Date.now() } = {}) {
  const today = card || cardForDay(CARDS, now);
  if (!today) return '知识|今天没有卡片|—|—|—|—';
  const label = topicName(today.topic, 'zh');
  return [
    `知识|${today.title.zh}|${today.one}|${today.q}|${today.a}|${label}`,
  ].join('\n');
}

function sourcesText(news, now = Date.now()) {
  const lines = [`AI 早茶 · 信源状态（抓取于 ${clock(news.fetchedAt)}）`];
  for (const status of news.statuses) {
    const state = status.error ? `失败：${status.error}` : status.cached ? (status.stale ? '缓存（源失败）' : '缓存命中') : '已更新';
    lines.push(`· ${status.name}：${status.items} 条 · ${state} · ${clock(status.fetchedAt)}`);
  }
  if (news.failures.length > 0) lines.push(`⚠ ${news.failures.length} 个源失败，其余正常。`);
  if (news.offline) lines.push('⚠ 全部源都失败，且没有可显示的缓存。');
  else if (news.cachedOnly) lines.push('📦 全部命中了 48 小时内缓存，本次没有重新抓取。');
  return lines.join('\n');
}

function quizText(topic, count, now = Date.now()) {
  const target = pickCard(CARDS, topic);
  const pool = target
    ? [target]
    : CARDS.slice().sort((a, b) => (a.id + now).localeCompare(b.id + now));
  const picked = pool.slice(0, Math.min(count, pool.length));
  const lines = ['🧠 今日小测（先自己答，答案在最后）', ''];
  picked.forEach((card, index) => lines.push(`${index + 1}. [${topicName(card.topic, 'zh')}] ${card.q}`));
  lines.push('', '— 答案 —');
  picked.forEach((card, index) => lines.push(`${index + 1}. ${card.a}`));
  return lines.join('\n');
}

function cardLines(card) {
  if (!card) return ['一学||今天没有卡片|'];
  return [`一学|${card.title.zh}|${card.one}|${card.q}`];
}

function learnText(topic) {
  if (String(topic || '').toLowerCase() === 'topics') {
    return ['📚 AI 早茶 · 可选主题'].concat(TOPICS.map((item) => `· ${item.zh}（${item.id}）`)).join('\n');
  }
  const card = topic ? pickCard(CARDS, topic) : cardForDay(CARDS);
  if (!card) {
    return `没有找到主题「${topic}」。可用：${TOPICS.map((item) => item.zh).join('、')}；或 /ainews learn topics 看卡片名。`;
  }
  return cardText(card, { showAnswer: true });
}

function buildTools(ctx, service) {
  return [
    {
      name: 'ainews_brief',
      description: 'Get this week\'s top AI news from public RSS feeds (Hugging Face, OpenAI, Google AI, MIT Tech Review, Hacker News), ranked by source weight, freshness and topic, computed locally with no token cost until you summarize it.',
      parameters: {
        days: { type: 'integer', description: 'Look-back window in days, 1–30. Default 7 (this week).' },
        count: { type: 'integer', description: 'How many headlines to return, 1–20. Default 5.' },
        topic: { type: 'string', description: 'Optional keyword filter, e.g. "agent", "模型", "safety".' },
      },
      output: textOutput('Ranked AI news digest'),
      presentCall: presentCall('AI 早茶 · 本周要闻'),
      async execute(args) {
        const news = await service.refresh({ force: false });
        const days = parseCount(args?.days, 7, 1, 30);
        const count = parseCount(args?.count, 5, 1, 20);
        const { lines } = briefLines(news, { days, count, topic: String(args?.topic || ''), now: Date.now() });
        return { text: lines.join('\n') };
      },
    },
    {
      name: 'ainews_learn',
      description: 'Show one short AI-basics card: a one-liner, an everyday analogy, a self-check question and its answer. Use it when the user wants to learn something small.',
      parameters: {
        topic: { type: 'string', description: 'Card id or topic id (base, arch, train, serve, app). Omit for today\'s card; use "topics" to list them. Use "random" for a random card.' },
      },
      output: textOutput('One AI-basics card'),
      presentCall: presentCall('AI 早茶 · 今日一学'),
      async execute(args) {
        const topic = String(args?.topic || '').trim();
        if (topic.toLowerCase() === 'random') {
          const card = randomCard(CARDS, '');
          return { text: cardText(card, { showAnswer: true }) };
        }
        return { text: learnText(topic) };
      },
    },
    {
      name: 'ainews_quiz',
      description: 'Ask a few self-check questions from the AI-basics deck, with the answers at the end. Great for a two-minute review.',
      parameters: {
        topic: { type: 'string', description: 'Optional card id or topic id to quiz on; omit for a mixed quiz.' },
        count: { type: 'integer', description: 'Number of questions, 1–5. Default 3.' },
      },
      output: textOutput('Self-check quiz with answers'),
      presentCall: presentCall('AI 早茶 · 小测'),
      async execute(args) {
        const topic = String(args?.topic || '').trim();
        const count = parseCount(args?.count, 3, 1, 5);
        return { text: quizText(topic, count, Date.now()) };
      },
    },
    {
      name: 'ainews_sources',
      description: 'Report the health of every news source: item count, last fetch time, cache hit, staleness and offline state.',
      parameters: {},
      output: textOutput('News source health'),
      presentCall: presentCall('AI 早茶 · 信源状态'),
      async execute() {
        const news = await service.refresh({ force: false });
        return { text: sourcesText(news, Date.now()) };
      },
    },
  ];
}

/**
 * One JSON snapshot for the canvas view: the same ranking the tools use, plus
 * today's card. The browser cannot run session commands, so the panel reads
 * this route instead.
 */
async function buildReport(service, { days = 7, count = 5, now = Date.now(), nextCard = false, translations = {} } = {}) {
  const news = await service.refresh({ force: false });
  const pool = filterByTopic(news.items, '').filter((item) => isAiRelated(`${item.title} ${item.summary}`));
  const ranked = rank(pool, { days, count, now });
  const items = withKeywords(ranked.slice(0, count)).map((item) => ({
    title: item.title,
    source: item.sourceName,
    date: shortDate(item.date),
    keyword: item.keyword,
    why: item.why,
    zh: translations[translationKey(item.title)] ?? '',
  }));
  const card = nextCard ? randomCard(CARDS, cardForDay(CARDS, now)?.id) : cardForDay(CARDS, now);
  return {
    week: weekNumber(now),
    days,
    fetchedAt: news.fetchedAt,
    offline: news.offline === true,
    cachedOnly: news.cachedOnly === true,
    items,
    failures: (Array.isArray(news.failures) ? news.failures : []).map((failure) => `${failure.name}: ${failure.error}`),
    lesson: card ? {
      id: card.id,
      topic: topicName(card.topic, 'zh'),
      title: card.title.zh,
      one: card.one,
      q: card.q,
      a: card.a,
    } : null,
  };
}

function buildCommand(service) {
  return {
    definitionId: 'dsh-ainews:command',
    name: 'ainews',
    description: 'AI 早茶：/ainews（面板数据）、/ainews brief [天数] [条数]、/ainews learn [主题|random|topics]、/ainews quiz [数量]、/ainews sources',
    handler: async (invocation) => {
      const words = String(invocation?.rawInput || '').trim().split(/\s+/).filter(Boolean);
      const sub = (words[0] || 'panel').toLowerCase();
      try {
        if (sub === 'brief') {
          const news = await service.refresh({ force: true });
          const { lines } = briefLines(news, {
            days: parseCount(words[1], 7, 1, 30),
            count: parseCount(words[2], 5, 1, 20),
            now: Date.now(),
          });
          return { kind: 'success', text: lines.join('\n') };
        }
        if (sub === 'learn') {
          return { kind: 'success', text: learnText(words.slice(1).join(' ')) };
        }
        if (sub === 'quiz') {
          return { kind: 'success', text: quizText('', parseCount(words[1], 3, 1, 5), Date.now()) };
        }
        if (sub === 'sources') {
          const news = await service.refresh({ force: false });
          return { kind: 'success', text: sourcesText(news, Date.now()) };
        }
        if (sub === 'card') {
          const card = randomCard(CARDS, '');
          return { kind: 'success', text: cardText(card, { showAnswer: true }) };
        }
        if (sub === 'news') {
          const news = await service.refresh({ force: false });
          return { kind: 'success', text: newsPayload(news, { now: Date.now() }) };
        }
        if (sub === 'next') {
          const card = randomCard(CARDS, '');
          return { kind: 'success', text: learnPayload(card) };
        }
        const news = await service.refresh({ force: false });
        return { kind: 'success', text: newsPayload(news, { now: Date.now() }) };
      } catch (error) {
        return { kind: 'error', text: `AI 早茶出错了：${error instanceof Error ? error.message : String(error)}` };
      }
    },
  };
}

export const PLUGIN_NAME = 'dsh-ainews';
export const WEEK_NAMES = DAY_NAMES;

export function apply(ctx, config) {
  const service = createNewsService(ctx);
  const translator = createTranslator({
    llm: () => safeGet(ctx, 'llm'),
    file: `${dataDirectory(ctx)}/translations.json`,
    configured: {
      provider: typeof config?.translation?.provider === 'string' ? config.translation.provider : '',
      model: typeof config?.translation?.model === 'string' ? config.translation.model : '',
    },
  });

  ctx.inject(['tools'], (scope) => {
    for (const definition of buildTools(ctx, service)) {
      scope.tools.register(definition);
    }
  });

  ctx.inject(['commands'], (scope) => {
    scope.commands.register(buildCommand(service));
  });

  // The canvas view lives outside any session, so it reads one JSON route
  // instead of running a session command. Older hosts without the web server
  // simply skip this block and keep the tools/command surfaces.
  try {
    ctx.inject(['webServer'], (scope) => {
      scope.effect(() => scope.webServer.register({
        kind: 'exact',
        path: `/${PLUGIN_NAME}/api/report`,
        async handler(req, res) {
          res.setHeader('content-type', 'application/json; charset=utf-8');
          res.setHeader('cache-control', 'no-store');
          if (!sameOrigin(req)) {
            res.statusCode = 403;
            res.end(JSON.stringify({ error: 'cross-origin request refused' }));
            return;
          }
          if (req.method !== 'GET' && req.method !== 'HEAD') {
            res.statusCode = 405;
            res.end(JSON.stringify({ error: 'method not allowed' }));
            return;
          }
          try {
            const url = new URL(req.url || '/', 'http://localhost');
            const nextCard = url.searchParams.get('next') === '1';
            const report = await buildReport(service, { nextCard, translations: translator.snapshot() });
            res.end(JSON.stringify(report));
          } catch (error) {
            res.statusCode = 503;
            res.end(JSON.stringify({ error: error instanceof Error ? error.message : String(error) }));
          }
        },
      }), 'dsh-ainews: report route');

      // One headline, one model call, only when the reader asks. The client
      // caches the answer too, so this route mostly serves the persisted cache.
      scope.effect(() => scope.webServer.register({
        kind: 'exact',
        path: `/${PLUGIN_NAME}/api/translate`,
        async handler(req, res) {
          res.setHeader('content-type', 'application/json; charset=utf-8');
          res.setHeader('cache-control', 'no-store');
          if (!sameOrigin(req)) {
            res.statusCode = 403;
            res.end(JSON.stringify({ error: 'cross-origin request refused' }));
            return;
          }
          if (req.method !== 'POST') {
            res.statusCode = 405;
            res.end(JSON.stringify({ error: 'method not allowed' }));
            return;
          }
          const body = await readJsonBody(req);
          if (typeof body?.title !== 'string' || body.title.trim().length === 0) {
            res.statusCode = 400;
            res.end(JSON.stringify({ error: 'a title is required' }));
            return;
          }
          try {
            const result = await translator.translate(body.title);
            if (typeof result.zh !== 'string') {
              res.statusCode = 502;
              res.end(JSON.stringify({ ok: false, error: result.error ?? 'translation failed' }));
              return;
            }
            res.end(JSON.stringify({ ok: true, zh: result.zh, cached: result.cached === true }));
          } catch (error) {
            res.statusCode = 502;
            res.end(JSON.stringify({ ok: false, error: error instanceof Error ? error.message : String(error) }));
          }
        },
      }), 'dsh-ainews: translate route');
    });
  } catch {
    /* host without webServer: the canvas stays empty and shows its own hint */
  }

  if (typeof ctx.provide === 'function') {
    ctx.provide('ainews', {
      directory: () => service.directory,
      refresh: (options) => service.refresh(options || {}),
      cards: CARDS,
      topics: TOPICS,
    });
  }
}

export { briefLines, newsPayload, learnPayload, sourcesText, quizText, learnText, weekNumber, parseCount };
