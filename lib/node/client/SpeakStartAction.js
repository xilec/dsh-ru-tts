import { jsx as _jsx } from "react/jsx-runtime";
/**
 * Compact speak icon on the turn's completion row.
 *
 * DSH 0.2.3 has no dedicated slot above an assistant answer, so this entry
 * mounts a small copy of the speak action into the visible `turn-process` row.
 * That row exists only after the turn closes, which keeps the icon inert while
 * the final answer is still running.
 * @module dsh-ru-tts/client/SpeakStartAction
 */
import { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { SpeakAction } from "./SpeakAction.js";
/** Mount the compact action into the matching completion row. */
export function SpeakStartAction(props) {
    const { messageId, useChat } = props;
    const find = (snapshot) => {
        for (const node of snapshot.nodes.values()) {
            if (node.kind !== 'assistant-step' || node.visibility !== 'visible')
                continue;
            const data = node.data;
            if (data.finalNode?.messageId === messageId)
                return { node, data };
        }
        return undefined;
    };
    const key = useChat(snapshot => find(snapshot)?.node.key);
    const turn = useChat(snapshot => find(snapshot)?.data.turn);
    const ready = useChat(snapshot => {
        const found = find(snapshot);
        return found !== undefined && found.data.status !== 'running';
    });
    const [mount, setMount] = useState(null);
    useEffect(() => {
        if (key === undefined || turn === undefined) {
            setMount(null);
            return undefined;
        }
        let row = null;
        let container = null;
        let observer = null;
        let resize = null;
        const place = () => {
            if (container === null || row === null)
                return;
            const bounds = row.getBoundingClientRect();
            const label = row.querySelector('button span[class*="_label"]');
            const chevron = row.querySelector('button > svg');
            const labelBounds = label?.getBoundingClientRect();
            const chevronBounds = chevron?.getBoundingClientRect();
            const horizontal = chevronBounds !== undefined && chevronBounds.width > 0 ? chevronBounds : labelBounds;
            // The speaker glyph shares the text's optical center, not the chevron's
            // slightly lower box; the icon must not sink below the label.
            const vertical = labelBounds !== undefined && labelBounds.height > 0 ? labelBounds : horizontal;
            const size = container.offsetHeight;
            const center = vertical === undefined
                ? bounds.height / 2
                : vertical.top - bounds.top + vertical.height / 2;
            container.style.top = `${Math.max(0, Math.min(center - size / 2, bounds.height - size))}px`;
            const wanted = horizontal === undefined
                ? bounds.width - 28
                : horizontal.right - bounds.left + 6;
            container.style.left = `${Math.max(2, Math.min(wanted, bounds.width - 28))}px`;
        };
        const attach = () => {
            if (container !== null)
                return true;
            row = document.querySelector(`[data-chat-flow-kind="turn-process"][data-chat-turn="${turn}"]`);
            if (row === null)
                return false;
            row.classList.add('ru-tts-processRow');
            container = document.createElement('div');
            container.className = 'ru-tts-headerAction';
            row.append(container);
            place();
            resize = new ResizeObserver(place);
            resize.observe(row);
            setMount(container);
            return true;
        };
        if (!attach()) {
            const seat = document.querySelector(`[data-chat-node-key="${CSS.escape(key)}"]`);
            if (seat !== null) {
                row = seat;
                container = document.createElement('div');
                container.className = 'ru-tts-startMount';
                seat.prepend(container);
                setMount(container);
            }
            else {
                observer = new MutationObserver(() => {
                    if (!attach())
                        return;
                    observer?.disconnect();
                    observer = null;
                });
                observer.observe(document.body, { childList: true, subtree: true });
            }
        }
        return () => {
            observer?.disconnect();
            resize?.disconnect();
            container?.remove();
            row?.classList.remove('ru-tts-processRow');
            setMount(null);
        };
    }, [key, turn]);
    if (mount === null)
        return null;
    return createPortal(_jsx(SpeakAction, { ...props, compact: true, disabled: !ready }), mount);
}
//# sourceMappingURL=SpeakStartAction.js.map