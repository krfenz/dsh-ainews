// Ranking for dsh-ainews: time window, source weight, topic boost, freshness
// decay, and title dedupe. Deterministic and explainable so tests can assert it.

const DAY = 86_400_000;

const TOPIC_BOOSTS = [
  { weight: 1.18, re: /(model release|launch(es|ed)?|announc(e|es|ed|ing)|unveil|introduc(e|es|ed|ing)|发布|推出|宣布)/i, label: 'official' },
  { weight: 1.12, re: /(agent|agents|tool use|function calling|mcp)/i, label: 'agents' },
  { weight: 1.1, re: /(safety|alignment|security|vulnerab|jailbreak|安全|对齐)/i, label: 'safety' },
  { weight: 1.08, re: /(reasoning|thinking|推理)/i, label: 'reasoning' },
  { weight: 1.06, re: /(open[- ]?source|开源|weights)/i, label: 'open' },
  { weight: 1.05, re: /(benchmark|sota|state[- ]of[- ]the[- ]art|榜单)/i, label: 'benchmark' },
];

export function normalizeTitle(title) {
  return String(title || '')
    .toLowerCase()
    .replace(/[\s\u3000]+/g, ' ')
    .replace(/[^\p{L}\p{N} ]+/gu, '')
    .trim();
}

function topicBoost(text) {
  let boost = 1;
  const labels = [];
  for (const rule of TOPIC_BOOSTS) {
    if (rule.re.test(text)) {
      boost *= rule.weight;
      labels.push(rule.label);
    }
  }
  return { boost: Math.min(boost, 1.5), labels };
}

export function freshness(date, now, days = 7) {
  if (!Number.isFinite(date)) return 0.6; // undated items stay eligible but rank lower
  const ageDays = (now - date) / DAY;
  if (ageDays < 0) return 1;
  if (ageDays > days) return 0;
  return Math.min(1, Math.max(0.4, 1 - (ageDays / days) * 0.6));
}

export function scoreItem(item, { now = Date.now(), days = 7 } = {}) {
  const fresh = freshness(item.date, now, days);
  if (fresh === 0) return 0;
  const text = `${item.title || ''} ${item.summary || ''}`;
  const { boost, labels } = topicBoost(text);
  const weight = Number.isFinite(item.weight) ? item.weight : 1;
  return weight * fresh * boost;
}

function explain(item, score, now, days) {
  const parts = [];
  if (Number.isFinite(item.date)) {
    const hours = Math.max(0, Math.round((now - item.date) / 3_600_000));
    parts.push(hours < 36 ? `${Math.max(1, Math.round(hours / 24))} 天内` : `${Math.round(hours / 24)} 天前`);
  } else {
    parts.push('无日期');
  }
  const { labels } = topicBoost(`${item.title || ''} ${item.summary || ''}`);
  if (labels.includes('official')) parts.push('官方发布');
  if (labels.includes('safety')) parts.push('安全相关');
  if (labels.includes('open')) parts.push('开源');
  if (labels.includes('benchmark')) parts.push('评测');
  parts.push(`score ${score.toFixed(2)}`);
  return parts.join(' · ');
}

/**
 * Rank items into a top list.
 * @param {Array<object>} items
 * @param {{days?: number, count?: number, now?: number}} options
 */
export function rank(items, options = {}) {
  const now = Number.isFinite(options.now) ? options.now : Date.now();
  const days = Number.isFinite(options.days) ? Math.min(30, Math.max(1, options.days)) : 7;
  const count = Number.isFinite(options.count) ? Math.min(20, Math.max(1, options.count)) : 5;

  const best = new Map();
  for (const item of Array.isArray(items) ? items : []) {
    if (!item || typeof item.title !== 'string' || !item.title.trim()) continue;
    const score = scoreItem(item, { now, days });
    if (score <= 0) continue;
    const key = normalizeTitle(item.title);
    const previous = best.get(key);
    if (!previous || score > previous.score) {
      best.set(key, { ...item, score, ageDays: Number.isFinite(item.date) ? (now - item.date) / DAY : null });
    }
  }
  return [...best.values()]
    .sort((a, b) => b.score - a.score || (b.date ?? 0) - (a.date ?? 0) || a.title.localeCompare(b.title))
    .slice(0, count)
    .map((item) => ({ ...item, why: explain(item, item.score, now, days) }));
}

/** Bucket ranked items into the last `days` days for the heat canvas. */
export function heatByDay(items, { now = Date.now(), days = 7 } = {}) {
  const buckets = Array.from({ length: days }, () => 0);
  for (const item of Array.isArray(items) ? items : []) {
    if (!Number.isFinite(item.date)) continue;
    const ageDays = Math.floor((now - item.date) / DAY);
    if (ageDays >= 0 && ageDays < days) buckets[days - 1 - ageDays] += 1;
  }
  return buckets;
}
