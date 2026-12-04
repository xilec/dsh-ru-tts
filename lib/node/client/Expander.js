import { jsx as _jsx, jsxs as _jsxs } from "react/jsx-runtime";
import { IconChevronRightOutlineRegular } from '@deepseek-ai/dsh-client-ui-primitives';
/**
 * Render one collapsible block.
 * @param props - title, optional hint and body.
 * @returns a native details element with the card's styling hooks.
 */
export function Expander({ title, hint, children }) {
    return (_jsxs("details", { className: "ru-tts-expander", children: [_jsxs("summary", { className: "ru-tts-expanderSummary", children: [_jsx(IconChevronRightOutlineRegular, { className: "ru-tts-expanderChevron", size: 15 }), _jsx("span", { children: title })] }), _jsxs("div", { className: "ru-tts-expanderBody", children: [hint === undefined ? null : _jsx("p", { className: "ru-tts-readingHint", children: hint }), children] })] }));
}
//# sourceMappingURL=Expander.js.map