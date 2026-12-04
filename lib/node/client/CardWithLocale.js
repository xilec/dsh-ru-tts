import { jsx as _jsx } from "react/jsx-runtime";
/**
 * Configuration card with a guaranteed translation function.
 *
 * The Plugins page owns its own locale wiring for the detail surface, so a
 * card slot cannot rely on the platform-provided `t` reaching our dictionary.
 * This wrapper uses the shipped English copy directly; the dock and speak
 * actions keep using the platform binding.
 * @module dsh-ru-tts/client/CardWithLocale
 */
import { BundleConfigCard } from "./BundleConfigCard.js";
import { en } from "./locales.js";
/** Render the card with copy from this plugin's dictionary. */
export function CardWithLocale(props) {
    const t = ((key, params) => {
        const template = en[key] ?? String(key);
        if (params === undefined)
            return template;
        return template.replace(/\{(\w+)\}/g, (match, name) => {
            const value = params?.[name];
            return value === undefined ? match : String(value);
        });
    });
    return _jsx(BundleConfigCard, { ...props, t: t });
}
//# sourceMappingURL=CardWithLocale.js.map