import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { apply, parseCount, weekNumber } from '../index.js';

const DAY = 86_400_000;

function rssFor(title, { date = new Date(), summary = 'AI model news' } = {}) {
  return `<?xml version="1.0"?><rss version="2.0"><channel>
    <item><title>${title}</title><link>https://example.com/${encodeURIComponent(title)}</link>
    <description>${summary}</description><pubDate>${date.toUTCString()}</pubDate></item>
  </channel></rss>`;
}

/** Fake host context that records tool/command/route registrations. */
function fakeContext(home) {
  const tools = [];
  const commands = [];
  const routes = [];
  const ctx = {
    get(key) {
      if (key === 'profileContext') return { home, name: 'test' };
      return undefined;
    },
    provide() {},
    inject(deps, callback) {
      const scope = { effect: (factory) => factory() };
      for (const dep of deps) {
        if (dep === 'tools') scope.tools = { register: (definition) => tools.push(definition) };
        else if (dep === 'commands') scope.commands = { register: (definition) => commands.push(definition) };
        else if (dep === 'webServer') scope.webServer = { register: (route) => { routes.push(route); return () => {}; } };
        else return;
      }
      callback(scope);
    },
    effect: (factory) => factory(),
    on() {},
  };
  apply(ctx);
  return { tools, commands, routes };
}

/** Drive a registered webServer route with a minimal request/response pair. */
function callRoute(route, url = route.path, method = 'GET') {
  return new Promise((resolve) => {
    const response = {
      statusCode: 200,
      headers: {},
      setHeader(name, value) {
        this.headers[name] = value;
      },
      end(chunk) {
        resolve({ status: this.statusCode, headers: this.headers, body: String(chunk || '') });
      },
    };
    route.handler({ method, url }, response);
  });
}

async function withHome(fn) {
  const home = await mkdtemp(join(tmpdir(), 'ainews-home-'));
  try {
    const result = fn(home);
    return result instanceof Promise ? await result : result;
  } finally {
    await rm(home, { recursive: true, force: true });
  }
}

function stubFetch(titles) {
  const original = globalThis.fetch;
  globalThis.fetch = async (url) => {
    const key = String(url);
    const index = Object.keys(titles).findIndex((part) => key.includes(part));
    const title = index >= 0 ? titles[Object.keys(titles)[index]] : 'AI fallback story';
    return {
      status: 200,
      ok: true,
      headers: { get: () => null },
      text: async () => rssFor(title),
    };
  };
  return () => {
    globalThis.fetch = original;
  };
}

test('/ainews prints the news payload with headline, keyword and source rows', async () => {
  await withHome(async (home) => {
    const restore = stubFetch({
      'huggingface.co': 'HF ships a new vision model',
      'openai.com': 'OpenAI launches an agent benchmark',
      'blog.google': 'Google announces Gemini API update',
      'technologyreview': 'MIT review: the year of tool use',
      'ycombinator': 'LLM agents quietly take over dev tools',
    });
    try {
      const { commands } = fakeContext(home);
      const result = await commands[0].handler({ rawInput: '' });
      assert.equal(result.kind, 'success');
      const text = result.text;
      assert.match(text, /^标题\|AI 新闻 · 第 \d+ 周\|\d+ 条 · 0 token$/m);
      const rows = text.split('\n').filter((line) => line.startsWith('条目|'));
      assert.equal(rows.length, 5);
      for (const row of rows) {
        assert.equal(row.split('|').length, 6, row);
      }
      assert.ok(rows.some((row) => row.includes('OpenAI')));
      assert.ok(rows.some((row) => row.includes('Agent') || row.includes('OpenAI')));
      assert.match(text, /^尾注\|抓取于 .+ · 5 源$/m);
      assert.doesNotMatch(text, /画布\|/);
    } finally {
      restore();
    }
  });
});

test('/ainews news is the same zero-token panel path as the default command', async () => {
  await withHome(async (home) => {
    const restore = stubFetch({ 'openai.com': 'OpenAI ships a reasoning model' });
    try {
      const { commands } = fakeContext(home);
      const result = await commands[0].handler({ rawInput: 'news' });
      assert.equal(result.kind, 'success');
      assert.match(result.text, /^标题\|AI 新闻/m);
      assert.match(result.text, /^条目\|1\|OpenAI ships a reasoning model\|OpenAI\|/m);
    } finally {
      restore();
    }
  });
});

test('/ainews brief force-refreshes and returns a numbered digest', async () => {
  await withHome(async (home) => {
    const restore = stubFetch({
      'huggingface.co': 'HF ships a new vision model',
      'openai.com': 'OpenAI launches an agent benchmark',
      'blog.google': 'Google announces Gemini API update',
      'technologyreview': 'MIT review: the year of tool use',
      'ycombinator': 'LLM agents quietly take over dev tools',
    });
    try {
      const { commands } = fakeContext(home);
      const result = await commands[0].handler({ rawInput: 'brief 7 3' });
      assert.equal(result.kind, 'success');
      const body = result.text.split('\n');
      assert.match(body[0], /AI 早茶 · 第 \d+ 周 · 最近 7 天/);
      const numbered = body.filter((line) => /^\d+\. /.test(line));
      assert.equal(numbered.length, 3);
      assert.match(result.text, /本地计算 0 token/);
    } finally {
      restore();
    }
  });
});

test('/ainews sources reports every source state', async () => {
  await withHome(async (home) => {
    const restore = stubFetch({});
    try {
      const { commands } = fakeContext(home);
      const result = await commands[0].handler({ rawInput: 'sources' });
      assert.equal(result.kind, 'success');
      for (const name of ['Hugging Face', 'OpenAI', 'Google AI', 'MIT Tech Review', 'Hacker News']) {
        assert.match(result.text, new RegExp(`· ${name}：\\d+ 条`));
      }
    } finally {
      restore();
    }
  });
});

test('/ainews learn and /ainews next return card payloads', async () => {
  await withHome(async (home) => {
    const restore = stubFetch({});
    try {
      const { commands } = fakeContext(home);
      const learn = await commands[0].handler({ rawInput: 'learn' });
      assert.equal(learn.kind, 'success');
      assert.match(learn.text, /自查：/);
      assert.match(learn.text, /答案：/);

      const next = await commands[0].handler({ rawInput: 'next' });
      assert.equal(next.kind, 'success');
      const fields = next.text.split('|');
      assert.equal(fields.length, 6, next.text);
      assert.equal(fields[0], '知识');
      assert.ok(fields[1].length > 0);
      assert.ok(fields[3].length > 0);
      assert.ok(fields[4].length > 0);

      const topics = await commands[0].handler({ rawInput: 'learn topics' });
      assert.match(topics.text, /可选主题/);
      assert.match(topics.text, /基础概念/);
    } finally {
      restore();
    }
  });
});

test('offline mode degrades to a warning instead of throwing', async () => {
  await withHome(async (home) => {
    const original = globalThis.fetch;
    globalThis.fetch = async () => {
      throw new Error('network down');
    };
    try {
      const { commands } = fakeContext(home);
      const result = await commands[0].handler({ rawInput: '' });
      assert.equal(result.kind, 'success');
      assert.match(result.text, /^警示\|/m);
      assert.match(result.text, /离线缓存/);
      assert.match(result.text, /^条目\|/m);
    } finally {
      globalThis.fetch = original;
    }
  });
});

test('tools execute against the same local pipeline', async () => {
  await withHome(async (home) => {
    const restore = stubFetch({
      'huggingface.co': 'HF ships a new vision model',
      'openai.com': 'OpenAI launches an agent benchmark',
    });
    try {
      const { tools } = fakeContext(home);
      const byName = Object.fromEntries(tools.map((tool) => [tool.name, tool]));
      const brief = await byName.ainews_brief.execute({ days: 7, count: 2 });
      assert.match(brief.text, /AI 早茶/);
      const learn = await byName.ainews_learn.execute({ topic: 'attention' });
      assert.match(learn.text, /注意力机制/);
      const quiz = await byName.ainews_quiz.execute({ count: 2 });
      assert.match(quiz.text, /答案/);
      const sources = await byName.ainews_sources.execute({});
      assert.match(sources.text, /信源状态/);
    } finally {
      restore();
    }
  });
});

test('helpers clamp values and compute a positive week number', () => {
  assert.equal(parseCount('3', 5, 1, 20), 3);
  assert.equal(parseCount('999', 5, 1, 20), 20);
  assert.equal(parseCount('nope', 5, 1, 20), 5);
  assert.equal(parseCount(-1, 5, 1, 20), 1);
  const week = weekNumber(Date.parse('2026-12-06T12:00:00Z'));
  assert.ok(week >= 1 && week <= 53, `week ${week}`);
  assert.equal(typeof DAY, 'number');
});

test('registers the canvas report route and answers JSON', async () => {
  await withHome(async (home) => {
    const restore = stubFetch({ huggingface: 'Hugging Face ships an open model' });
    try {
      const { routes } = fakeContext(home);
      assert.equal(routes.length, 1);
      assert.equal(routes[0].path, '/dsh-ainews/api/report');
      const response = await callRoute(routes[0]);
      assert.equal(response.status, 200);
      const payload = JSON.parse(response.body);
      assert.ok(payload.week > 0);
      assert.ok(payload.items.length >= 1);
      assert.equal(typeof payload.items[0].title, 'string');
      assert.equal(typeof payload.items[0].source, 'string');
      assert.ok(payload.lesson && payload.lesson.title);
      assert.equal(typeof payload.lesson.q, 'string');
      assert.equal(response.headers['cache-control'], 'no-store');
    } finally {
      restore();
    }
  });
});

test('the canvas route serves a different card when asked for the next one', async () => {
  await withHome(async (home) => {
    const restore = stubFetch({ huggingface: 'Hugging Face ships an open model' });
    try {
      const { routes } = fakeContext(home);
      const first = JSON.parse((await callRoute(routes[0], '/dsh-ainews/api/report')).body);
      const next = JSON.parse((await callRoute(routes[0], '/dsh-ainews/api/report?next=1')).body);
      assert.ok(first.lesson && next.lesson);
      assert.notEqual(first.lesson.id, next.lesson.id);
    } finally {
      restore();
    }
  });
});

test('the canvas route rejects non-GET requests', async () => {
  await withHome(async (home) => {
    const { routes } = fakeContext(home);
    const response = await callRoute(routes[0], routes[0].path, 'POST');
    assert.equal(response.status, 405);
    assert.match(response.body, /method not allowed/);
  });
});
