/**
 * On-demand headline translation.
 *
 * The canvas never translates on its own: a translation happens only when the
 * reader clicks the 「译」 chip on one headline, and the result is cached so a
 * second click on the same headline costs nothing. The prompt is deliberately
 * tiny — a headline, one instruction, no context — which keeps the price per
 * translation in the low hundreds of tokens.
 *
 * Route selection is explicit-first: `translation.provider` / `translation.model`
 * from plugin config when set, otherwise the first configured provider that
 * reports at least one model. Translation is a convenience, so a missing route
 * degrades to "the host has no model configured" instead of throwing.
 */
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'

const CACHE_LIMIT = 400
const MAX_TITLE = 300

/** Stable cache key for a headline. */
export function translationKey(title) {
  return String(title ?? '')
    .replace(/\s+/g, ' ')
    .trim()
    .toLowerCase()
    .slice(0, MAX_TITLE)
}

/** Read the persisted translation map; a corrupt file is treated as empty. */
export function readTranslations(file) {
  if (typeof file !== 'string' || !existsSync(file)) return {}
  try {
    const parsed = JSON.parse(readFileSync(file, 'utf8'))
    if (parsed === null || typeof parsed !== 'object' || Array.isArray(parsed)) return {}
    const out = {}
    for (const [key, value] of Object.entries(parsed)) {
      if (typeof value === 'string' && value.trim().length > 0) out[key] = value.trim()
    }
    return out
  } catch {
    return {}
  }
}

/** Write the map atomically; persistence is best-effort. */
export function writeTranslations(file, entries) {
  try {
    mkdirSync(dirname(file), { recursive: true })
    const keys = Object.keys(entries)
    const trimmed = keys.length > CACHE_LIMIT ? keys.slice(keys.length - CACHE_LIMIT) : keys
    const payload = {}
    for (const key of trimmed) payload[key] = entries[key]
    const tmp = `${file}.tmp`
    writeFileSync(tmp, `${JSON.stringify(payload, null, 1)}\n`)
    renameSync(tmp, file)
    return true
  } catch {
    return false
  }
}

/** Strip quoting and surrounding noise a model sometimes adds. */
export function cleanTranslation(text) {
  return String(text ?? '')
    .replace(/^[\s"'“”「」]+|[\s"'“”「」]+$/g, '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 200)
}

/**
 * Pick the provider/model route for translation.
 * Returns `{ provider, model }` or `null` when the host exposes no model.
 */
export async function resolveRoute(llm, configured = {}) {
  if (typeof configured?.provider === 'string' && typeof configured?.model === 'string'
    && configured.provider.length > 0 && configured.model.length > 0) {
    return { provider: configured.provider, model: configured.model }
  }
  if (typeof llm?.listProviders !== 'function' || typeof llm?.listModels !== 'function') return null
  let providers = []
  try {
    providers = llm.listProviders()
  } catch {
    return null
  }
  for (const provider of Array.isArray(providers) ? providers : []) {
    const id = provider?.id
    if (typeof id !== 'string' || id.length === 0) continue
    try {
      const models = await llm.listModels(id)
      const model = Array.isArray(models) ? models.find(entry => typeof entry?.id === 'string')?.id : undefined
      if (typeof model === 'string' && model.length > 0) return { provider: id, model }
    } catch {
      // an unauthenticated provider must not stop the scan
    }
  }
  return null
}

/**
 * One model call for one headline. Returns `{ zh }` or `{ error }`.
 * `llm.stream` is single-attempt by contract; the caller owns the timeout.
 */
export async function translateHeadline(llm, route, title, { signal, maxTokens = 220 } = {}) {
  const text = String(title ?? '').replace(/\s+/g, ' ').trim().slice(0, MAX_TITLE)
  if (text.length === 0) return { error: 'empty headline' }
  if (typeof llm?.stream !== 'function') return { error: 'the host has no model service' }
  const messages = [
    { role: 'system', content: [{ type: 'text', text: '你是科技新闻译者。把用户给的一条 AI 新闻标题译成简体中文，只输出译文本身，不要引号、不要解释、不要保留英文原文。产品名和机构名保持通用译名。' }] },
    { role: 'user', content: [{ type: 'text', text }] },
  ]
  let out = ''
  try {
    for await (const chunk of llm.stream({ provider: route.provider, model: route.model, messages, maxTokens, ...(signal === undefined ? {} : { signal }) })) {
      if (chunk?.type === 'text-delta') out += chunk.text ?? ''
    }
  } catch (error) {
    return { error: error instanceof Error ? error.message : String(error) }
  }
  const zh = cleanTranslation(out)
  if (zh.length === 0) return { error: 'the model returned nothing' }
  return { zh }
}

/** Cache + single-flight + route resolution in one place. */
export function createTranslator({ llm, file, configured = {}, now = Date.now }) {
  // llm may be a getter: a host can mount the model service after this plugin.
  const resolveLlm = typeof llm === 'function' ? llm : () => llm
  const entries = readTranslations(file)
  const inflight = new Map()
  let route = null
  let routeTried = false
  let lastUsed = 0

  async function ensureRoute() {
    if (route !== null) return route
    if (routeTried) return null
    routeTried = true
    route = await resolveRoute(resolveLlm(), configured)
    // A host that mounts the model service late gets another chance on the next click.
    if (route === null) routeTried = false
    return route
  }

  return {
    get ready() {
      return route !== null
    },
    /** Translate one headline, or return the cached value. */
    async translate(title) {
      const key = translationKey(title)
      if (key.length === 0) return { error: 'empty headline' }
      if (typeof entries[key] === 'string') return { zh: entries[key], cached: true }
      const pending = inflight.get(key)
      if (pending !== undefined) return pending
      const call = (async () => {
        const picked = await ensureRoute()
        if (picked === null) return { error: 'no translation model is configured' }
        const result = await translateHeadline(resolveLlm(), picked, title)
        if (typeof result.zh === 'string' && result.zh.length > 0) {
          entries[key] = result.zh
          lastUsed = now()
          writeTranslations(file, entries)
        }
        return result
      })().finally(() => inflight.delete(key))
      inflight.set(key, call)
      return call
    },
    /** Cache view for the panel: headlines already translated. */
    snapshot() {
      return { ...entries }
    },
    file,
    get lastUsed() {
      return lastUsed
    },
  }
}
