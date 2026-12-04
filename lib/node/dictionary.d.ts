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
export declare const DICTIONARY_MAX_FROM = 64;
/** Longest accepted spoken form, in characters. */
export declare const DICTIONARY_MAX_TO = 256;
/** Settings value of an empty dictionary. */
export declare const DEFAULT_DICTIONARY = "";
/** Script a source token is written in. */
export type DictionaryScript = 'latin' | 'cyrillic';
/** Decoded dictionary settings: usable entries and whether the text was a JSON array. */
export interface DictionaryDecode {
    /** Entries that pass validation, in first-seen order. */
    entries: DictionaryEntry[];
    /** True when the text is not a JSON array, so nothing could be read. */
    malformed: boolean;
    /** Array elements that failed validation, a form collision or a duplicate. */
    dropped: number;
}
/** One `from → to` mapping with optional Russian inflected forms. */
export interface DictionaryEntry {
    /** Source token, as typed. */
    from: string;
    /** Spoken replacement, as typed; may carry one `+` stress mark. */
    to: string;
    /** Additional Russian word forms that share the replacement. */
    forms?: string[] | undefined;
}
/** Field of an entry a validation issue belongs to. */
export type DictionaryIssueField = 'from' | 'to' | 'forms';
/** Why one dictionary entry, or a pair of entries, is invalid. */
export type DictionaryIssueCode = 'from-invalid' | 'to-empty' | 'to-long' | 'stress-invalid' | 'forms-latin-only' | 'form-invalid' | 'form-duplicate' | 'form-collision' | 'from-duplicate';
/** One validation issue, addressable back to the entry and form it names. */
export interface DictionaryIssue {
    /** Index of the entry in the list it was validated with. */
    entry: number;
    /** Field the issue belongs to. */
    field: DictionaryIssueField;
    /** Index inside `forms` for a form-level issue. */
    form?: number | undefined;
    /** Stable reason; the browser maps it to localized copy. */
    code: DictionaryIssueCode;
}
/** Return the forms of an entry, defaulting to none. */
export declare function entryForms(entry: DictionaryEntry): string[];
/**
 * The script a source token is written in, or null when it is not one valid
 * token: one word of letters and digits with at least one letter, parts joined
 * by internal ASCII hyphens, all letters from one script, at most 64 chars.
 * @param from - candidate source token.
 * @returns the script, or null when the token is invalid.
 */
export declare function keyScript(from: string): DictionaryScript | null;
/**
 * The spoken form of `to` with a well-formed stress mark removed.
 * @param to - spoken replacement as typed.
 * @returns the mark-free spoken form, or the reason the mark is malformed.
 */
export declare function spokenForm(to: string): {
    spoken: string;
} | {
    code: 'stress-invalid';
};
/**
 * Validate one entry on its own: source token, spoken form and inflected forms.
 * @param entry - the entry to check.
 * @returns every issue found; the entry is valid when empty.
 */
export declare function entryIssues(entry: DictionaryEntry): DictionaryIssue[];
/**
 * Validate a whole dictionary: every entry on its own, one primary per word,
 * and no inflected form competing with another entry's word or form.
 * @param entries - the dictionary in display order.
 * @returns every issue, with the entry index filled in.
 */
export declare function dictionaryIssues(entries: DictionaryEntry[]): DictionaryIssue[];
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
export declare function decodeDictionaryConfig(raw: string): DictionaryDecode;
/**
 * Decode the settings field into entries, ignoring malformed text.
 * @param raw - the settings value.
 * @returns the usable entries in first-seen order.
 */
export declare function parseDictionaryConfig(raw: string): DictionaryEntry[];
/**
 * Serialize entries into the JSON string the settings field stores.
 * @param entries - entries in display order.
 * @returns canonical JSON; empty forms are omitted.
 */
export declare function serializeDictionary(entries: DictionaryEntry[]): string;
