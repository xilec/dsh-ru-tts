/**
 * User pronunciation dictionary, shared by the Host and browser halves.
 *
 * The rules mirror RuVox's `tts-normalize` dictionary (its
 * `user-dictionary` spec): `from` is one Latin or Russian Cyrillic token of
 * letters and digits whose parts may be joined by internal ASCII hyphens,
 * `to` is a non-empty spoken form up to 256 characters that may carry one
 * `+` stress mark before a Russian vowel, and an entry may list additional
 * Russian inflected forms that share the pronunciation. Matching is
 * case-insensitive and a user entry wins over every built-in table.
 *
 * Both bundles inline this module, so it stays pure: no Node and no DOM APIs.
 * Validation happens here so the browser can refuse a bad entry before save
 * while the Host can discard a hand-edited one without failing a synthesis.
 * @module dsh-ru-tts/dictionary
 */

/** Longest accepted source word, in characters. */
export const DICTIONARY_MAX_FROM = 64

/** Longest accepted spoken form, in characters. */
export const DICTIONARY_MAX_TO = 256

/** Settings value of an empty dictionary. */
export const DEFAULT_DICTIONARY = ''

/** Script a source token is written in. */
export type DictionaryScript = 'latin' | 'cyrillic'

/** Decoded dictionary settings: usable entries and whether the text was a JSON array. */
export interface DictionaryDecode {
  /** Entries that pass validation, in first-seen order. */
  entries: DictionaryEntry[]
  /** True when the text is not a JSON array, so nothing could be read. */
  malformed: boolean
  /** Array elements that failed validation, a form collision or a duplicate. */
  dropped: number
}

/** One `from → to` mapping with optional Russian inflected forms. */
export interface DictionaryEntry {
  /** Source token, as typed. */
  from: string
  /** Spoken replacement, as typed; may carry one `+` stress mark. */
  to: string
  /** Additional Russian word forms that share the replacement. */
  forms?: string[] | undefined
}

/** Field of an entry a validation issue belongs to. */
export type DictionaryIssueField = 'from' | 'to' | 'forms'

/** Why one dictionary entry, or a pair of entries, is invalid. */
export type DictionaryIssueCode =
  | 'from-invalid'
  | 'to-empty'
  | 'to-long'
  | 'stress-invalid'
  | 'forms-latin-only'
  | 'form-invalid'
  | 'form-duplicate'
  | 'form-collision'
  | 'from-duplicate'

/** One validation issue, addressable back to the entry and form it names. */
export interface DictionaryIssue {
  /** Index of the entry in the list it was validated with. */
  entry: number
  /** Field the issue belongs to. */
  field: DictionaryIssueField
  /** Index inside `forms` for a form-level issue. */
  form?: number | undefined
  /** Stable reason; the browser maps it to localized copy. */
  code: DictionaryIssueCode
}

/** Return the forms of an entry, defaulting to none. */
export function entryForms(entry: DictionaryEntry): string[] {
  return entry.forms ?? []
}

/** True for a Russian Cyrillic letter in either case. */
function isRussianLetter(character: string): boolean {
  return /^[а-яА-ЯёЁ]$/.test(character)
}

/**
 * The script a source token is written in, or null when it is not one valid
 * token: one word of letters and digits with at least one letter, parts joined
 * by internal ASCII hyphens, all letters from one script, at most 64 chars.
 * @param from - candidate source token.
 * @returns the script, or null when the token is invalid.
 */
export function keyScript(from: string): DictionaryScript | null {
  if (from === '' || [...from].length > DICTIONARY_MAX_FROM) return null
  let script: DictionaryScript | null = null
  // Starts empty so a leading hyphen, a doubled hyphen and a trailing hyphen
  // (checked after the loop) are all rejected.
  let segmentEmpty = true
  for (const character of from) {
    if (character === '-') {
      if (segmentEmpty) return null
      segmentEmpty = true
      continue
    }
    if (/^[0-9]$/.test(character)) {
      segmentEmpty = false
      continue
    }
    let next: DictionaryScript
    if (/^[A-Za-z]$/.test(character)) next = 'latin'
    else if (isRussianLetter(character)) next = 'cyrillic'
    else return null
    if (script !== null && script !== next) return null
    script = next
    segmentEmpty = false
  }
  if (segmentEmpty) return null
  return script
}

/**
 * The spoken form of `to` with a well-formed stress mark removed.
 * @param to - spoken replacement as typed.
 * @returns the mark-free spoken form, or the reason the mark is malformed.
 */
export function spokenForm(to: string): { spoken: string } | { code: 'stress-invalid' } {
  const spoken: string[] = []
  let stressed = false
  const characters = [...to]
  for (let index = 0; index < characters.length; index += 1) {
    const character = characters[index] ?? ''
    if (character !== '+') {
      spoken.push(character)
      continue
    }
    if (stressed) return { code: 'stress-invalid' }
    const next = characters[index + 1]
    if (next === undefined || !/[аеёиоуыэюяАЕЁИОУЫЭЮЯ]/.test(next)) return { code: 'stress-invalid' }
    stressed = true
  }
  return { spoken: spoken.join('') }
}

/**
 * Validate one entry on its own: source token, spoken form and inflected forms.
 * @param entry - the entry to check.
 * @returns every issue found; the entry is valid when empty.
 */
export function entryIssues(entry: DictionaryEntry): DictionaryIssue[] {
  const issues: DictionaryIssue[] = []
  const fromScript = keyScript(entry.from)
  if (fromScript === null) issues.push({ entry: 0, field: 'from', code: 'from-invalid' })

  const spoken = spokenForm(entry.to)
  if ('code' in spoken) {
    issues.push({ entry: 0, field: 'to', code: spoken.code })
  } else if (spoken.spoken === '') {
    issues.push({ entry: 0, field: 'to', code: 'to-empty' })
  } else if ([...spoken.spoken].length > DICTIONARY_MAX_TO) {
    issues.push({ entry: 0, field: 'to', code: 'to-long' })
  }

  const forms = entryForms(entry)
  if (forms.length === 0) return issues
  // Inflected forms are a Russian-only feature, like in RuVox.
  if (fromScript !== 'cyrillic') {
    issues.push({ entry: 0, field: 'forms', code: 'forms-latin-only' })
    return issues
  }
  const primary = entry.from.toLowerCase()
  const seen = new Set<string>()
  for (const [index, form] of forms.entries()) {
    if (keyScript(form) !== 'cyrillic') {
      issues.push({ entry: 0, field: 'forms', form: index, code: 'form-invalid' })
      continue
    }
    const key = form.toLowerCase()
    if (key === primary || seen.has(key)) {
      issues.push({ entry: 0, field: 'forms', form: index, code: 'form-duplicate' })
    }
    seen.add(key)
  }
  return issues
}

/**
 * Validate a whole dictionary: every entry on its own, one primary per word,
 * and no inflected form competing with another entry's word or form.
 * @param entries - the dictionary in display order.
 * @returns every issue, with the entry index filled in.
 */
export function dictionaryIssues(entries: DictionaryEntry[]): DictionaryIssue[] {
  const issues: DictionaryIssue[] = []
  const primary = new Set<string>()
  for (const [index, entry] of entries.entries()) {
    for (const issue of entryIssues(entry)) issues.push({ ...issue, entry: index })
    const key = entry.from.toLowerCase()
    if (primary.has(key)) {
      issues.push({ entry: index, field: 'from', code: 'from-duplicate' })
    } else {
      primary.add(key)
    }
  }
  const formOwner = new Map<string, number>()
  for (const [index, entry] of entries.entries()) {
    const own = entry.from.toLowerCase()
    for (const form of entryForms(entry)) {
      if (keyScript(form) !== 'cyrillic') continue
      const key = form.toLowerCase()
      if (key === own) continue
      const owner = formOwner.get(key)
      if (primary.has(key) || (owner !== undefined && owner !== index)) {
        issues.push({ entry: index, field: 'forms', code: 'form-collision' })
      }
      if (owner === undefined) formOwner.set(key, index)
    }
  }
  return issues
}

/**
 * Decode the JSON-string settings field into entries.
 *
 * A blank value is an empty dictionary. Malformed JSON and a non-array value
 * are reported as `malformed`; entries that fail validation are dropped and
 * counted in `dropped`, so a hand-edited config cannot make every synthesis
 * fail.
 * Duplicate primary words keep the last entry, matching RuVox's replacement
 * rule.
 * @param raw - the settings value.
 * @returns the entries in first-seen order, whether the text was unusable, and
 * how many array elements were dropped.
 */
export function decodeDictionaryConfig(raw: string): DictionaryDecode {
  const text = raw.trim()
  if (text === '') return { entries: [], malformed: false, dropped: 0 }
  let parsed: unknown
  try {
    parsed = JSON.parse(text)
  } catch {
    return { entries: [], malformed: true, dropped: 0 }
  }
  if (!Array.isArray(parsed)) return { entries: [], malformed: true, dropped: 0 }
  const kept = new Map<string, DictionaryEntry>()
  for (const value of parsed) {
    const entry = coerceEntry(value)
    if (entry === null || entryIssues(entry).length > 0) continue
    kept.set(entry.from.toLowerCase(), entry)
  }
  const entries = [...kept.values()]
  const primary = new Set(entries.map(entry => entry.from.toLowerCase()))
  const formOwner = new Map<string, number>()
  const accepted: DictionaryEntry[] = []
  for (const [index, entry] of entries.entries()) {
    const own = entry.from.toLowerCase()
    let collides = false
    for (const form of entryForms(entry)) {
      if (keyScript(form) !== 'cyrillic') continue
      const key = form.toLowerCase()
      if (key === own) continue
      const owner = formOwner.get(key)
      if (primary.has(key) || (owner !== undefined && owner !== index)) collides = true
    }
    if (collides) continue
    for (const form of entryForms(entry)) {
      const key = form.toLowerCase()
      if (!formOwner.has(key)) formOwner.set(key, index)
    }
    accepted.push(entry)
  }
  return { entries: accepted, malformed: false, dropped: parsed.length - accepted.length }
}

/**
 * Decode the settings field into entries, ignoring malformed text.
 * @param raw - the settings value.
 * @returns the usable entries in first-seen order.
 */
export function parseDictionaryConfig(raw: string): DictionaryEntry[] {
  return decodeDictionaryConfig(raw).entries
}

/** Narrow one JSON array element onto an entry, or null when it has no shape. */
function coerceEntry(value: unknown): DictionaryEntry | null {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) return null
  const record = value as Record<string, unknown>
  if (typeof record.from !== 'string' || typeof record.to !== 'string') return null
  const forms = record.forms
  if (forms === undefined) return { from: record.from, to: record.to }
  if (!Array.isArray(forms) || forms.some(form => typeof form !== 'string')) return null
  return { from: record.from, to: record.to, forms: forms as string[] }
}

/**
 * Serialize entries into the JSON string the settings field stores.
 * @param entries - entries in display order.
 * @returns canonical JSON; empty forms are omitted.
 */
export function serializeDictionary(entries: DictionaryEntry[]): string {
  return JSON.stringify(entries.map(entry => {
    const forms = entryForms(entry)
    return forms.length === 0
      ? { from: entry.from, to: entry.to }
      : { from: entry.from, to: entry.to, forms }
  }))
}
