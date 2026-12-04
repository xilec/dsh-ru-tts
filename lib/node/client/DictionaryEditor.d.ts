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
import type { RuTtsLocaleKey } from './locales.ts';
/** Props of the card's dictionary section. */
export interface DictionaryEditorProps {
    /** Current JSON-string settings value (saved or staged). */
    value: string;
    /** Whether the whole form is read-only. */
    disabled: boolean;
    /** Stage a new JSON-string value in the form. */
    onChange: (value: string) => void;
    /** Localized copy lookup. */
    t: (key: RuTtsLocaleKey) => string;
}
/**
 * Render the editable dictionary list and its add/edit form.
 * @param props - staged value, disabled flag, change sink and locale lookup.
 * @returns the section the configuration card renders.
 */
export declare function DictionaryEditor({ value, disabled, onChange, t }: DictionaryEditorProps): import("react").JSX.Element;
