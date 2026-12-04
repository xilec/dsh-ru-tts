import { jsx as _jsx, jsxs as _jsxs } from "react/jsx-runtime";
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
import { useState } from 'react';
import { decodeDictionaryConfig, dictionaryIssues, entryForms, serializeDictionary, } from "../dictionary.js";
import { IconCloseFillRegular, IconEditOutlineRegular } from '@deepseek-ai/dsh-client-ui-primitives';
import { Expander } from "./Expander.js";
/** Locale key explaining one validation code. */
const ERROR_KEYS = {
    'from-invalid': 'dictionaryFromInvalid',
    'to-empty': 'dictionaryToEmpty',
    'to-long': 'dictionaryToLong',
    'stress-invalid': 'dictionaryStressInvalid',
    'forms-latin-only': 'dictionaryFormsLatinOnly',
    'form-invalid': 'dictionaryFormInvalid',
    'form-duplicate': 'dictionaryFormDuplicate',
    'form-collision': 'dictionaryFormCollision',
    'from-duplicate': 'dictionaryFromDuplicate',
};
/** An empty draft. */
const EMPTY_DRAFT = { editing: null, from: '', to: '', forms: '' };
/** Split the comma-separated forms input into entries. */
function splitForms(text) {
    return text
        .split(',')
        .map(form => form.trim())
        .filter(form => form !== '');
}
/** Render one issue with the copy for its code. */
function issueText(issue, t) {
    return t(ERROR_KEYS[issue.code]);
}
/**
 * Render the editable dictionary list and its add/edit form.
 * @param props - staged value, disabled flag, change sink and locale lookup.
 * @returns the section the configuration card renders.
 */
export function DictionaryEditor({ value, disabled, onChange, t }) {
    const [draft, setDraft] = useState(EMPTY_DRAFT);
    const [errors, setErrors] = useState([]);
    const decoded = decodeDictionaryConfig(value);
    const entries = decoded.entries;
    const storedIssues = dictionaryIssues(entries);
    /** Start editing one stored entry. */
    const startEdit = (index) => {
        const entry = entries[index];
        if (entry === undefined)
            return;
        setErrors([]);
        setDraft({
            editing: index,
            from: entry.from,
            to: entry.to,
            forms: entryForms(entry).join(', '),
        });
    };
    /** Remove one stored entry. */
    const remove = (index) => {
        const next = entries.filter((_, current) => current !== index);
        setErrors([]);
        setDraft(EMPTY_DRAFT);
        onChange(serializeDictionary(next));
    };
    /** Validate the draft against the stored entries and stage it. */
    const submit = () => {
        const candidate = {
            from: draft.from.trim(),
            to: draft.to.trim(),
            forms: splitForms(draft.forms),
        };
        const list = draft.editing === null
            ? [...entries, candidate]
            : entries.map((entry, index) => (index === draft.editing ? candidate : entry));
        const index = draft.editing ?? entries.length;
        // Entry-level issues plus collisions with every other stored entry.
        const issues = dictionaryIssues(list).filter(issue => issue.entry === index);
        if (issues.length > 0) {
            setErrors(issues);
            return;
        }
        setErrors([]);
        setDraft(EMPTY_DRAFT);
        onChange(serializeDictionary(list));
    };
    /** Discard the draft and its errors. */
    const cancel = () => {
        setErrors([]);
        setDraft(EMPTY_DRAFT);
    };
    /** Update the draft and clear errors from the previous submit. */
    const updateDraft = (patch) => {
        setErrors([]);
        setDraft(current => ({ ...current, ...patch }));
    };
    const draftIssue = (field) => errors.find(issue => issue.field === field);
    const fromIssue = draftIssue('from');
    const toIssue = draftIssue('to');
    const formsIssue = draftIssue('forms');
    return (_jsxs(Expander, { title: t('dictionarySection'), hint: t('dictionaryHint'), children: [decoded.malformed ? _jsx("p", { className: "ru-tts-fieldError", role: "status", children: t('dictionaryInvalidStored') }) : null, !decoded.malformed && decoded.dropped > 0
                ? _jsx("p", { className: "ru-tts-fieldError", role: "status", children: t('dictionaryDropped') })
                : null, _jsxs("div", { className: "ru-tts-dictionaryForm", children: [_jsxs("label", { className: "ru-tts-readingField", children: [_jsx("span", { className: "ru-tts-readingLabel", children: t('dictionaryFrom') }), _jsx("input", { className: "ru-tts-dictionaryInput", value: draft.from, disabled: disabled, spellCheck: false, onChange: (event) => { updateDraft({ from: event.currentTarget.value }); } }), _jsx("span", { className: "ru-tts-readingHint", children: t('dictionaryFromHint') }), fromIssue === undefined ? null : _jsx("span", { className: "ru-tts-fieldError", children: issueText(fromIssue, t) })] }), _jsxs("label", { className: "ru-tts-readingField", children: [_jsx("span", { className: "ru-tts-readingLabel", children: t('dictionaryTo') }), _jsx("input", { className: "ru-tts-dictionaryInput", value: draft.to, disabled: disabled, spellCheck: false, onChange: (event) => { updateDraft({ to: event.currentTarget.value }); } }), _jsx("span", { className: "ru-tts-readingHint", children: t('dictionaryToHint') }), toIssue === undefined ? null : _jsx("span", { className: "ru-tts-fieldError", children: issueText(toIssue, t) })] }), _jsxs("label", { className: "ru-tts-readingField", children: [_jsx("span", { className: "ru-tts-readingLabel", children: t('dictionaryForms') }), _jsx("input", { className: "ru-tts-dictionaryInput", value: draft.forms, disabled: disabled, spellCheck: false, onChange: (event) => { updateDraft({ forms: event.currentTarget.value }); } }), _jsx("span", { className: "ru-tts-readingHint", children: t('dictionaryFormsHint') }), formsIssue === undefined ? null : _jsx("span", { className: "ru-tts-fieldError", children: issueText(formsIssue, t) })] }), _jsxs("div", { className: "ru-tts-dictionaryActions", children: [_jsx("button", { type: "button", className: "ru-tts-bundleButton", disabled: disabled, onClick: submit, children: draft.editing === null ? t('dictionaryAdd') : t('dictionarySave') }), draft.editing === null
                                ? null
                                : (_jsx("button", { type: "button", className: "ru-tts-bundleButton", disabled: disabled, onClick: cancel, children: t('dictionaryCancel') }))] })] }), entries.length === 0
                ? (decoded.malformed ? null : _jsx("p", { className: "ru-tts-bundleMeta", children: t('dictionaryEmpty') }))
                : (_jsxs("div", { className: "ru-tts-dictionaryTable", children: [_jsxs("div", { className: "ru-tts-dictionaryTableHead", "aria-hidden": "true", children: [_jsx("span", { children: t('dictionaryFrom') }), _jsx("span", { children: t('dictionaryTo') }), _jsx("span", { children: t('dictionaryForms') }), _jsx("span", {})] }), entries.map((entry, index) => {
                            const issue = storedIssues.find(stored => stored.entry === index);
                            const forms = entryForms(entry);
                            return (_jsxs("div", { className: "ru-tts-dictionaryRow", children: [_jsx("span", { className: "ru-tts-dictionaryFrom", children: entry.from }), _jsx("span", { className: "ru-tts-dictionaryTo", children: entry.to }), _jsx("span", { className: "ru-tts-dictionaryForms", children: forms.length === 0 ? '' : forms.join(', ') }), _jsxs("div", { className: "ru-tts-dictionaryRowActions", children: [_jsx("button", { type: "button", className: "ru-tts-iconButton", "aria-label": `${t('dictionaryEdit')}: ${entry.from}`, title: t('dictionaryEdit'), disabled: disabled, onClick: () => { startEdit(index); }, children: _jsx(IconEditOutlineRegular, { size: 14 }) }), _jsx("button", { type: "button", className: "ru-tts-iconButton ru-tts-iconButtonDanger", "aria-label": `${t('dictionaryDelete')}: ${entry.from}`, title: t('dictionaryDelete'), disabled: disabled, onClick: () => { remove(index); }, children: _jsx(IconCloseFillRegular, { size: 14 }) })] }), issue === undefined ? null : _jsx("p", { className: "ru-tts-fieldError", children: issueText(issue, t) })] }, `${entry.from}-${String(index)}`));
                        })] }))] }));
}
//# sourceMappingURL=DictionaryEditor.js.map