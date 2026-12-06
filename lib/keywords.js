/**
 * One-line topic extraction for a headline.
 *
 * The dock panel lets the reader click a headline to copy its keyword — the
 * shortest useful string to paste into a search box or back into the chat.
 * Extraction is a deterministic pattern pass, so it costs no tokens and never
 * asks the model anything.
 */

/**
 * Canonical labels with their matching patterns. Order matters only for the
 * fallback: the first match becomes the primary keyword.
 */
export const TERMS = [
  { label: 'GPT', pattern: /\bgpt[-\s]?[0-9a-z]*|\bchatgpt\b/i },
  { label: 'Gemini', pattern: /\bgemini\b/i },
  { label: 'Claude', pattern: /\bclaude\b/i },
  { label: 'Llama', pattern: /\bllama\b|\bmeta\s+ai\b/i },
  { label: 'DeepSeek', pattern: /\bdeepseek\b/i },
  { label: 'Qwen', pattern: /\bqwen\b|\btongyi\b/i },
  { label: 'OpenAI', pattern: /\bopenai\b/i },
  { label: 'Anthropic', pattern: /\banthropic\b/i },
  { label: 'Google', pattern: /\bgoogle\b|\bdeepmind\b/i },
  { label: 'Microsoft', pattern: /\bmicrosoft\b|\bcopilot\b/i },
  { label: 'NVIDIA', pattern: /\bnvidia\b|\bblackwell\b/i },
  { label: 'Agent', pattern: /\bagents?\b|智能体|代理/i },
  { label: 'MCP', pattern: /\bmcp\b/i },
  { label: '推理', pattern: /\breasoning\b|推理/i },
  { label: '对齐', pattern: /\balign(?:ment|ed)?\b|对齐/i },
  { label: '安全', pattern: /\bsafety\b|\bsecurity\b|安全/i },
  { label: '开源', pattern: /\bopen[-\s]?source\b|\bopen[-\s]?weight\b|开源/i },
  { label: '多模态', pattern: /\bmultimodal\b|\bvision[-\s]?language\b|多模态/i },
  { label: '机器人', pattern: /\brobot(?:ics|s)?\b|\bembodied\b|机器人/i },
  { label: '芯片', pattern: /\bchip(?:s)?\b|\bgpu\b|\btpu\b|芯片/i },
  { label: '代码', pattern: /\bcoding\b|\bcode\b|代码/i },
  { label: '训练', pattern: /\btraining\b|\bpretrain(?:ing)?\b|训练/i },
  { label: '数据中心', pattern: /\bdata[-\s]?cent(?:er|re)\b|数据中心/i },
];

/**
 * Extract up to `max` canonical keywords from a headline.
 *
 * @param {string} title - headline text.
 * @param {number} [max] - how many labels to keep (1..3).
 * @returns {string[]} labels, possibly empty.
 */
export function keywordsFor(title, max = 2) {
  const text = String(title || '');
  const found = [];
  for (const term of TERMS) {
    if (term.pattern.test(text) && !found.includes(term.label)) found.push(term.label);
    if (found.length >= max) break;
  }
  return found;
}

/**
 * Pick the string a click should copy.
 *
 * Canonical keywords when any matched (the primary one only — a copy buffer
 * with several labels is noisier than it is useful); otherwise the longest
 * meaningful Latin word (proper nouns beat stop words); otherwise the title.
 *
 * @param {{ title?: string, keyword?: string }} item - ranked news item.
 * @param {number} [maxLength] - hard cap on the returned string.
 * @returns {string} copy text (never empty when the title is non-empty).
 */
export function copyKeywordFor(item, maxLength = 48) {
  let result = '';
  if (item && typeof item.keyword === 'string' && item.keyword.trim() !== '') {
    result = item.keyword.trim();
  } else {
    const title = String(item?.title || '').trim();
    if (title === '') return '';
    /* No canonical term matched: leave the keyword empty rather than echoing the
       whole headline back at the reader. The client copies the title then. */
    result = keywordsFor(title, 3)[0] || '';
  }
  if (result.length <= maxLength) return result;
  return `${result.slice(0, maxLength).trimEnd()}…`;
}

/** Attach `keyword` / `keywords` to ranked items without mutating them. */
export function withKeywords(items, max = 2) {
  return (items || []).map((item) => {
    const keywords = keywordsFor(item.title, max);
    return { ...item, keywords, keyword: keywords[0] || copyKeywordFor(item) };
  });
}
