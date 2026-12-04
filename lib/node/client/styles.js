/** Plugin-owned stylesheet, injected for the lifetime of the client plugin. */
export const CSS = `
.ru-tts-root { display: inline-flex; align-items: center; gap: 4px; }
.ru-tts-button {
  display: inline-flex; align-items: center; justify-content: center;
  width: 28px; height: 28px; padding: 6px;
  border: none; border-radius: var(--dsw-radius-sm);
  background: transparent; color: var(--dsw-alias-label-tertiary); cursor: pointer;
}
.ru-tts-button:hover { background: var(--dsw-alias-interactive-bg-hover); }
.ru-tts-button:focus-visible { outline: 2px solid var(--dsw-alias-brand-primary); outline-offset: 1px; }
.ru-tts-button[aria-pressed="true"] { color: var(--dsw-alias-brand-primary); }
.ru-tts-failure { display: inline-flex; color: var(--dsw-alias-label-error); }
.ru-tts-banner {
  margin: 0 0 12px; padding: 8px 10px; font-size: 12px; line-height: 18px;
  border: 1px solid var(--dsw-alias-border-l2); border-radius: var(--dsw-radius-sm);
  color: var(--dsw-alias-label-secondary);
}
.ru-tts-banner-warn { color: var(--dsw-alias-label-error); }
.ru-tts-bundle, .ru-tts-audition {
  display: flex; flex-direction: column; gap: 8px; margin-top: 16px;
  padding-top: 12px; border-top: 1px solid var(--dsw-alias-border-l2);
}
.ru-tts-bundleTitle { margin: 0; font-size: 14px; color: var(--dsw-alias-label-primary); }
.ru-tts-cacheUsage { margin: 0; font-size: 12px; color: var(--dsw-alias-label-secondary); }
.ru-tts-bundleMeta, .ru-tts-auditionHint {
  margin: 0; font-size: 12px; line-height: 18px; color: var(--dsw-alias-label-tertiary);
}
.ru-tts-fieldError { margin: 0; font-size: 12px; color: var(--dsw-alias-label-error); }
.ru-tts-progress { width: 100%; height: 10px; accent-color: var(--dsw-alias-brand-primary); }
.ru-tts-buttonLabeled {
  align-self: flex-start; height: 28px; padding: 0 14px; font-size: 12px;
  border: 1px solid var(--dsw-alias-border-l2); border-radius: var(--dsw-radius-sm);
  background: var(--dsw-alias-button-tool-bar-fill); color: var(--dsw-alias-label-primary); cursor: pointer;
}
.ru-tts-buttonLabeled:hover:not(:disabled) { background: var(--dsw-alias-button-tool-bar-hover); }
.ru-tts-buttonLabeled:disabled { opacity: 0.6; cursor: default; }
@media (hover: hover) {
  [data-actions-reveal="hover"]:has(.ru-tts-button[aria-pressed="true"]) .actions { opacity: 1; }
  [data-actions-reveal="hover"]:has(.ru-tts-button[aria-pressed="true"]) .actions { opacity: 1; }
}
.ru-tts-dock {
  display: flex; flex-direction: column; gap: 6px; width: 100%;
  padding: 8px 12px; box-sizing: border-box;
  border: 1px solid var(--dsw-alias-border-l2); border-radius: var(--dsw-radius-sm);
  background: var(--dsw-alias-bg-l2); color: var(--dsw-alias-label-primary);
}
.ru-tts-dockIdentity { display: flex; align-items: center; gap: 10px; min-width: 0; }
.ru-tts-dockOrdinal { flex: none; font-size: 11px; color: var(--dsw-alias-label-tertiary); }
.ru-tts-dockExcerpt {
  flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-size: 12px;
}
.ru-tts-dockActions { display: inline-flex; align-items: center; gap: 2px; flex: none; }
.ru-tts-dockAction, .ru-tts-barAction, .ru-tts-dockClose {
  display: inline-flex; align-items: center; justify-content: center;
  width: 22px; height: 22px; padding: 2px; border: none; border-radius: var(--dsw-radius-sm);
  background: transparent; color: var(--dsw-alias-label-secondary); cursor: pointer;
}
.ru-tts-dockAction:hover, .ru-tts-barAction:hover, .ru-tts-dockClose:hover {
  background: var(--dsw-alias-interactive-bg-hover);
}
.ru-tts-dockAction:disabled { opacity: 0.4; cursor: default; }
.ru-tts-playerBar { display: flex; align-items: center; gap: 8px; }
.ru-tts-trackWrap { display: flex; align-items: center; gap: 8px; flex: 1; min-width: 0; }
.ru-tts-track {
  flex: 1; min-width: 60px; height: 6px; appearance: none; border-radius: 3px;
  background: linear-gradient(
    to right,
    var(--dsw-alias-brand-primary) 0 var(--ru-tts-played, 0%),
    color-mix(in srgb, var(--dsw-alias-brand-primary) 45%, var(--dsw-alias-bg-l2)) var(--ru-tts-played, 0%) var(--ru-tts-received, 0%),
    var(--dsw-alias-border-l2) var(--ru-tts-received, 0%) 100%
  );
}
.ru-tts-track::-webkit-slider-thumb { appearance: none; width: 12px; height: 12px; border-radius: 50%; background: var(--dsw-alias-brand-primary); }
.ru-tts-time { flex: none; font-size: 11px; color: var(--dsw-alias-label-tertiary); }
.ru-tts-option { display: inline-flex; align-items: center; gap: 2px; font-size: 11px; }
.ru-tts-rate { width: 42px; padding: 2px 4px; font-size: 11px; background: transparent; color: inherit; border: 1px solid var(--dsw-alias-border-l2); border-radius: var(--dsw-radius-sm); }
.ru-tts-volume { width: 72px; accent-color: var(--dsw-alias-brand-primary); }
.ru-tts-muted { position: relative; color: var(--dsw-alias-label-error); }
.ru-tts-muted::after {
  content: ''; position: absolute; width: 18px; height: 1.5px;
  background: currentColor; transform: rotate(-45deg);
}
.ru-tts-dockError, .ru-tts-dockHint { font-size: 11px; color: var(--dsw-alias-label-error); }
.ru-tts-jumpTarget { outline: 2px solid var(--dsw-alias-brand-primary); }
.ru-tts-processRow { position: relative; }
.ru-tts-headerAction, .ru-tts-startMount { position: absolute; top: 0; display: inline-flex; }
.ru-tts-startAction { display: inline-flex; align-items: center; justify-content: center; width: 18px; height: 18px; padding: 2px; border: none; background: transparent; color: var(--dsw-alias-label-tertiary); cursor: pointer; }
.ru-tts-startActionActive { color: var(--dsw-alias-brand-primary); }
.ru-tts-details > summary { cursor: pointer; font-size: 12px; color: var(--dsw-alias-label-secondary); }
.ru-tts-reading { display: flex; flex-direction: column; gap: 8px; margin-top: 16px; padding-top: 12px; border-top: 1px solid var(--dsw-alias-border-l2); }
.ru-tts-choice { display: flex; flex-direction: column; gap: 2px; font-size: 12px; }
.ru-tts-choice select { padding: 4px 6px; color: var(--dsw-alias-label-primary); background: var(--dsw-alias-bg-l2); border: 1px solid var(--dsw-alias-border-l2); border-radius: var(--dsw-radius-sm); }
.ru-tts-choice small { color: var(--dsw-alias-label-tertiary); }
.ru-tts-expander { border-top: 1px solid var(--dsw-alias-border-l2); margin-top: 12px; padding-top: 10px; }
.ru-tts-expanderSummary { display: flex; align-items: center; gap: 6px; cursor: pointer; font-size: 12px; color: var(--dsw-alias-label-secondary); list-style: none; }
.ru-tts-expanderSummary::-webkit-details-marker { display: none; }
.ru-tts-expanderSummary:focus-visible { outline: 2px solid var(--dsw-alias-brand-primary); outline-offset: 2px; }
.ru-tts-expanderChevron { flex: none; color: var(--dsw-alias-label-tertiary); transition: transform 120ms ease; }
.ru-tts-expander[open] .ru-tts-expanderChevron { transform: rotate(90deg); }
.ru-tts-expanderBody { display: flex; flex-direction: column; gap: 10px; margin-top: 10px; }
.ru-tts-readingField { display: flex; flex-direction: column; gap: 4px; }
.ru-tts-readingLabel { font-size: 12px; color: var(--dsw-alias-label-primary); }
.ru-tts-readingHint { margin: 0; font-size: 12px; line-height: 18px; color: var(--dsw-alias-label-tertiary); }
.ru-tts-modelRow { display: flex; align-items: flex-end; gap: 10px; flex-wrap: wrap; }
.ru-tts-modelRow > .ru-tts-choice, .ru-tts-modelRow > .ru-tts-readingField { flex: 1 1 200px; min-width: 160px; }
.ru-tts-modelAddRow { display: flex; align-items: center; gap: 6px; }
.ru-tts-modelAddRow > .ru-tts-bundleButton, .ru-tts-modelRow > .ru-tts-bundleButton { height: 32px; }
.ru-tts-modelPicker { position: relative; flex: 1 1 auto; min-width: 160px; }
.ru-tts-modelInput { width: 100%; box-sizing: border-box; padding: 5px 7px; font-size: 12px; color: var(--dsw-alias-label-primary); background: var(--dsw-alias-bg-l2); border: 1px solid var(--dsw-alias-border-l2); border-radius: var(--dsw-radius-sm); }
.ru-tts-modelOptions { position: absolute; z-index: 20; top: calc(100% + 2px); left: 0; right: 0; max-height: 240px; overflow: auto; padding: 4px; box-sizing: border-box; background: var(--dsw-alias-bg-l2); border: 1px solid var(--dsw-alias-border-l2); border-radius: var(--dsw-radius-sm); }
.ru-tts-modelOption { display: flex; flex-direction: column; align-items: flex-start; gap: 2px; width: 100%; padding: 6px 8px; text-align: left; border: none; border-radius: var(--dsw-radius-sm); background: transparent; cursor: pointer; }
.ru-tts-modelOption:hover, .ru-tts-modelOptionActive { background: var(--dsw-alias-interactive-bg-hover); }
.ru-tts-modelOptionName { font-size: 13px; color: var(--dsw-alias-label-primary); }
.ru-tts-modelOptionMeta { font-size: 11px; color: var(--dsw-alias-label-tertiary); }
.ru-tts-modelOptionMeta code { font-family: var(--dsw-font-mono, monospace); }
.ru-tts-modelOptionEmpty { margin: 0; padding: 8px; font-size: 12px; color: var(--dsw-alias-label-tertiary); }
.ru-tts-modelOptionError { display: block; margin-top: 2px; color: var(--dsw-alias-label-error); font-size: 11px; }
.ru-tts-select { padding: 4px 6px; color: var(--dsw-alias-label-primary); background: var(--dsw-alias-bg-l2); border: 1px solid var(--dsw-alias-border-l2); border-radius: var(--dsw-radius-sm); }
.ru-tts-bundleButton { align-self: flex-start; height: 28px; padding: 0 12px; font-size: 12px; border: 1px solid var(--dsw-alias-border-l2); border-radius: var(--dsw-radius-sm); background: var(--dsw-alias-button-tool-bar-fill); color: var(--dsw-alias-label-primary); cursor: pointer; }
.ru-tts-bundleButton:hover:not(:disabled) { background: var(--dsw-alias-button-tool-bar-hover); }
.ru-tts-bundleButton:disabled { opacity: 0.6; cursor: default; }
.ru-tts-barOptions { display: flex; align-items: center; gap: 12px; flex-wrap: wrap; }
.ru-tts-optionSuffix { font-size: 11px; color: var(--dsw-alias-label-tertiary); }
.ru-tts-auditionInput { max-width: 560px; width: 100%; box-sizing: border-box; padding: 5px 7px; font-size: 12px; color: var(--dsw-alias-label-primary); background: var(--dsw-alias-bg-l2); border: 1px solid var(--dsw-alias-border-l2); border-radius: var(--dsw-radius-sm); }
.ru-tts-dictionaryTable { display: flex; flex-direction: column; max-width: 900px; }
.ru-tts-dictionaryTableHead, .ru-tts-dictionaryRow { display: grid; grid-template-columns: 1fr 1.4fr 1fr auto; align-items: center; }
.ru-tts-dictionaryTableHead { font-size: 11px; color: var(--dsw-alias-label-tertiary); }
.ru-tts-dictionaryRow { padding: 6px 0; border-bottom: 1px solid var(--dsw-alias-border-l3); }
.ru-tts-dictionaryRow:last-child { border-bottom: none; }
.ru-tts-dictionaryTableHead > span, .ru-tts-dictionaryRow > :not(.ru-tts-fieldError) { min-width: 0; padding: 0 10px; }
.ru-tts-dictionaryTableHead > span:first-child, .ru-tts-dictionaryRow > :first-child { padding-left: 0; }
.ru-tts-dictionaryRowActions { padding-right: 0 !important; display: flex; align-items: center; justify-content: flex-end; gap: 2px; }
.ru-tts-dictionaryTableHead > span + span, .ru-tts-dictionaryRow > :not(:first-child):not(.ru-tts-fieldError) { border-left: 1px solid var(--dsw-alias-border-l3); }
.ru-tts-dictionaryFrom { font-size: 13px; font-weight: 600; color: var(--dsw-alias-label-primary); overflow-wrap: anywhere; }
.ru-tts-dictionaryTo { font-size: 13px; color: var(--dsw-alias-label-primary); overflow-wrap: anywhere; }
.ru-tts-dictionaryForms { font-size: 12px; color: var(--dsw-alias-label-tertiary); overflow-wrap: anywhere; }
.ru-tts-dictionaryRow .ru-tts-fieldError { grid-column: 1 / -1; }
.ru-tts-iconButton { display: inline-flex; align-items: center; justify-content: center; width: 22px; height: 22px; padding: 2px; border: none; border-radius: var(--dsw-radius-sm); background: transparent; color: var(--dsw-alias-label-tertiary); cursor: pointer; }
.ru-tts-iconButton:hover:not(:disabled) { background: var(--dsw-alias-interactive-bg-hover); color: var(--dsw-alias-label-primary); }
.ru-tts-iconButtonDanger:hover:not(:disabled) { color: var(--dsw-alias-label-error); }
.ru-tts-iconButton:disabled { opacity: 0.6; cursor: default; }
.ru-tts-dictionaryForm { display: flex; flex-direction: column; gap: 8px; max-width: 900px; }
.ru-tts-dictionaryInput { width: 100%; box-sizing: border-box; padding: 5px 7px; font-size: 12px; color: var(--dsw-alias-label-primary); background: var(--dsw-alias-bg-l2); border: 1px solid var(--dsw-alias-border-l2); border-radius: var(--dsw-radius-sm); }
.ru-tts-dictionaryInput:disabled { opacity: 0.6; cursor: default; }
.ru-tts-dictionaryActions { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; }
`;
/** Inject the stylesheet, replacing any earlier copy from a rebuild. */
export function injectStyles() {
    const existing = document.querySelector('style[data-plugin-css="dsh-ru-tts/styles"]');
    if (existing !== null)
        return () => { existing.remove(); };
    const tag = document.createElement('style');
    tag.dataset.pluginCss = 'dsh-ru-tts/styles';
    tag.textContent = CSS;
    document.head.appendChild(tag);
    return () => { tag.remove(); };
}
//# sourceMappingURL=styles.js.map