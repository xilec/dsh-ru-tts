/**
 * Pronunciation-dictionary editor for the Plugins-page configuration card.
 *
 * The settings primitive renders text and number fields only, so the entry
 * list is a JSON string the card stores as one text field and this component
 * owns the structured editing. Every mutation serializes valid entries back
 * into that field, which keeps the normal settings save path untouched.
 *
 * Validation mirrors RuVox's dictionary rules (`src/dictionary.ts`), and an
 * invalid entry never reaches the field, so a save cannot store one.
 * @module dsh-ru-tts/client/DictionaryEditor
 */

import { useState } from 'react'
import {
  decodeDictionaryConfig, dictionaryIssues, entryForms, serializeDictionary,
} from '../dictionary.ts'
import { IconCloseFillRegular, IconEditOutlineRegular } from '@deepseek-ai/dsh-client-ui-primitives'
import type { DictionaryEntry, DictionaryIssue, DictionaryIssueCode } from '../dictionary.ts'
import { Expander } from './Expander.tsx'
import type { RuTtsLocaleKey } from './locales.ts'

/** Locale key explaining one validation code. */
const ERROR_KEYS: Record<DictionaryIssueCode, RuTtsLocaleKey> = {
  'from-invalid': 'dictionaryFromInvalid',
  'to-empty': 'dictionaryToEmpty',
  'to-long': 'dictionaryToLong',
  'stress-invalid': 'dictionaryStressInvalid',
  'forms-latin-only': 'dictionaryFormsLatinOnly',
  'form-invalid': 'dictionaryFormInvalid',
  'form-duplicate': 'dictionaryFormDuplicate',
  'form-collision': 'dictionaryFormCollision',
  'from-duplicate': 'dictionaryFromDuplicate',
}

/** Props of the card's dictionary section. */
export interface DictionaryEditorProps {
  /** Current JSON-string settings value (saved or staged). */
  value: string
  /** Whether the whole form is read-only. */
  disabled: boolean
  /** Stage a new JSON-string value in the form. */
  onChange: (value: string) => void
  /** Localized copy lookup. */
  t: (key: RuTtsLocaleKey) => string
}

/** The add/edit form's local draft. */
interface Draft {
  /** Entry being edited, or null while adding. */
  editing: number | null
  from: string
  to: string
  forms: string
}

/** An empty draft. */
const EMPTY_DRAFT: Draft = { editing: null, from: '', to: '', forms: '' }

/** Split the comma-separated forms input into entries. */
function splitForms(text: string): string[] {
  return text
    .split(',')
    .map(form => form.trim())
    .filter(form => form !== '')
}

/** Render one issue with the copy for its code. */
function issueText(issue: DictionaryIssue, t: DictionaryEditorProps['t']): string {
  return t(ERROR_KEYS[issue.code])
}

/**
 * Render the editable dictionary list and its add/edit form.
 * @param props - staged value, disabled flag, change sink and locale lookup.
 * @returns the section the configuration card renders.
 */
export function DictionaryEditor({ value, disabled, onChange, t }: DictionaryEditorProps) {
  const [draft, setDraft] = useState<Draft>(EMPTY_DRAFT)
  const [errors, setErrors] = useState<DictionaryIssue[]>([])
  const decoded = decodeDictionaryConfig(value)
  const entries = decoded.entries
  const storedIssues = dictionaryIssues(entries)

  /** Start editing one stored entry. */
  const startEdit = (index: number): void => {
    const entry = entries[index]
    if (entry === undefined) return
    setErrors([])
    setDraft({
      editing: index,
      from: entry.from,
      to: entry.to,
      forms: entryForms(entry).join(', '),
    })
  }

  /** Remove one stored entry. */
  const remove = (index: number): void => {
    const next = entries.filter((_, current) => current !== index)
    setErrors([])
    setDraft(EMPTY_DRAFT)
    onChange(serializeDictionary(next))
  }

  /** Validate the draft against the stored entries and stage it. */
  const submit = (): void => {
    const candidate: DictionaryEntry = {
      from: draft.from.trim(),
      to: draft.to.trim(),
      forms: splitForms(draft.forms),
    }
    const list = draft.editing === null
      ? [...entries, candidate]
      : entries.map((entry, index) => (index === draft.editing ? candidate : entry))
    const index = draft.editing ?? entries.length
    // Entry-level issues plus collisions with every other stored entry.
    const issues = dictionaryIssues(list).filter(issue => issue.entry === index)
    if (issues.length > 0) {
      setErrors(issues)
      return
    }
    setErrors([])
    setDraft(EMPTY_DRAFT)
    onChange(serializeDictionary(list))
  }

  /** Discard the draft and its errors. */
  const cancel = (): void => {
    setErrors([])
    setDraft(EMPTY_DRAFT)
  }

  /** Update the draft and clear errors from the previous submit. */
  const updateDraft = (patch: Partial<Draft>): void => {
    setErrors([])
    setDraft(current => ({ ...current, ...patch }))
  }

  const draftIssue = (field: DictionaryIssue['field']): DictionaryIssue | undefined =>
    errors.find(issue => issue.field === field)

  const fromIssue = draftIssue('from')
  const toIssue = draftIssue('to')
  const formsIssue = draftIssue('forms')

  return (
    <Expander title={t('dictionarySection')} hint={t('dictionaryHint')}>
      {decoded.malformed ? <p className="ru-tts-fieldError" role="status">{t('dictionaryInvalidStored')}</p> : null}
      {!decoded.malformed && decoded.dropped > 0
        ? <p className="ru-tts-fieldError" role="status">{t('dictionaryDropped')}</p>
        : null}
      <div className="ru-tts-dictionaryForm">
        <label className="ru-tts-readingField">
          <span className="ru-tts-readingLabel">{t('dictionaryFrom')}</span>
          <input
            className="ru-tts-dictionaryInput"
            value={draft.from}
            disabled={disabled}
            spellCheck={false}
            onChange={(event) => { updateDraft({ from: event.currentTarget.value }) }}
          />
          <span className="ru-tts-readingHint">{t('dictionaryFromHint')}</span>
          {fromIssue === undefined ? null : <span className="ru-tts-fieldError">{issueText(fromIssue, t)}</span>}
        </label>
        <label className="ru-tts-readingField">
          <span className="ru-tts-readingLabel">{t('dictionaryTo')}</span>
          <input
            className="ru-tts-dictionaryInput"
            value={draft.to}
            disabled={disabled}
            spellCheck={false}
            onChange={(event) => { updateDraft({ to: event.currentTarget.value }) }}
          />
          <span className="ru-tts-readingHint">{t('dictionaryToHint')}</span>
          {toIssue === undefined ? null : <span className="ru-tts-fieldError">{issueText(toIssue, t)}</span>}
        </label>
        <label className="ru-tts-readingField">
          <span className="ru-tts-readingLabel">{t('dictionaryForms')}</span>
          <input
            className="ru-tts-dictionaryInput"
            value={draft.forms}
            disabled={disabled}
            spellCheck={false}
            onChange={(event) => { updateDraft({ forms: event.currentTarget.value }) }}
          />
          <span className="ru-tts-readingHint">{t('dictionaryFormsHint')}</span>
          {formsIssue === undefined ? null : <span className="ru-tts-fieldError">{issueText(formsIssue, t)}</span>}
        </label>
        <div className="ru-tts-dictionaryActions">
          <button type="button" className="ru-tts-bundleButton" disabled={disabled} onClick={submit}>
            {draft.editing === null ? t('dictionaryAdd') : t('dictionarySave')}
          </button>
          {draft.editing === null
            ? null
            : (
              <button type="button" className="ru-tts-bundleButton" disabled={disabled} onClick={cancel}>
                {t('dictionaryCancel')}
              </button>
            )}
        </div>
      </div>
      {entries.length === 0
        ? (decoded.malformed ? null : <p className="ru-tts-bundleMeta">{t('dictionaryEmpty')}</p>)
        : (
          <div className="ru-tts-dictionaryTable">
            <div className="ru-tts-dictionaryTableHead" aria-hidden="true">
              <span>{t('dictionaryFrom')}</span>
              <span>{t('dictionaryTo')}</span>
              <span>{t('dictionaryForms')}</span>
              <span />
            </div>
            {entries.map((entry, index) => {
              const issue = storedIssues.find(stored => stored.entry === index)
              const forms = entryForms(entry)
              return (
                <div className="ru-tts-dictionaryRow" key={`${entry.from}-${String(index)}`}>
                  <span className="ru-tts-dictionaryFrom">{entry.from}</span>
                  <span className="ru-tts-dictionaryTo">{entry.to}</span>
                  <span className="ru-tts-dictionaryForms">
                    {forms.length === 0 ? '' : forms.join(', ')}
                  </span>
                  <div className="ru-tts-dictionaryRowActions">
                    <button
                      type="button"
                      className="ru-tts-iconButton"
                      aria-label={`${t('dictionaryEdit')}: ${entry.from}`}
                      title={t('dictionaryEdit')}
                      disabled={disabled}
                      onClick={() => { startEdit(index) }}
                    >
                      <IconEditOutlineRegular size={14} />
                    </button>
                    <button
                      type="button"
                      className="ru-tts-iconButton ru-tts-iconButtonDanger"
                      aria-label={`${t('dictionaryDelete')}: ${entry.from}`}
                      title={t('dictionaryDelete')}
                      disabled={disabled}
                      onClick={() => { remove(index) }}
                    >
                      <IconCloseFillRegular size={14} />
                    </button>
                  </div>
                  {issue === undefined ? null : <p className="ru-tts-fieldError">{issueText(issue, t)}</p>}
                </div>
              )
            })}
          </div>
        )}
    </Expander>
  )
}
