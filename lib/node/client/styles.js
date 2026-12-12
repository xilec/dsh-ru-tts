/** Plugin-owned stylesheet, injected for the lifetime of the client plugin. */
export const CSS = `
.ru-tts-root { display: inline-flex; align-items: center; gap: 4px; order: 1; }
/* The host renders usage and the message clock in the row's last cell. Put
   the speak entry directly in front of it, whatever the other icons do. */
[data-clock='end']:has(.ru-tts-root) > :last-child { order: 2; }
.ru-tts-button {
  display: inline-flex; align-items: center; justify-content: center;
  width: 28px; height: 28px; padding: 6px;
  border: none; border-radius: var(--dsw-radius-sm);
  background: transparent; color: var(--dsw-alias-label-tertiary); cursor: pointer;
}
.ru-tts-button:hover { background: var(--dsw-alias-interactive-bg-hover); }
.ru-tts-button:focus-visible { outline: 2px solid var(--dsw-alias-brand-primary); outline-offset: 1px; }
.ru-tts-button[aria-pressed="true"] { color: var(--dsw-alias-brand-primary); }
.ru-tts-failure { display: inline-flex; color: var(--dsw-alias-state-error-primary); }
.ru-tts-banner {
  margin: 0 0 12px; padding: 8px 10px; font-size: 12px; line-height: 18px;
  border: 1px solid var(--dsw-alias-border-l2); border-radius: var(--dsw-radius-sm);
  color: var(--dsw-alias-label-secondary);
}
.ru-tts-banner-warn { color: var(--dsw-alias-state-error-primary); }
.ru-tts-bundle, .ru-tts-audition {
  display: flex; flex-direction: column; gap: 8px; margin-top: 16px;
  padding-top: 12px; border-top: 1px solid var(--dsw-alias-border-l2);
}
.ru-tts-bundleTitle { margin: 0; font-size: 14px; color: var(--dsw-alias-label-primary); }
.ru-tts-cacheUsage { margin: 0; font-size: 12px; color: var(--dsw-alias-label-secondary); }
.ru-tts-bundleMeta, .ru-tts-auditionHint {
  margin: 0; font-size: 12px; line-height: 18px; color: var(--dsw-alias-label-tertiary);
}
.ru-tts-fieldError { margin: 0; font-size: 12px; color: var(--dsw-alias-state-error-primary); }
.ru-tts-progress { width: 100%; height: 8px; accent-color: var(--dsw-alias-brand-primary); }
.ru-tts-bundleFile { margin: 0; font-size: 12px; line-height: 18px; color: var(--dsw-alias-label-tertiary); font-variant-numeric: tabular-nums; overflow-wrap: anywhere; }
.ru-tts-bundleActions { display: flex; align-items: center; gap: 12px; flex-wrap: wrap; }
.ru-tts-accentPicker { display: inline-flex; align-items: center; gap: 8px; flex-wrap: wrap; }
.ru-tts-modeTitle { font-size: 12px; color: var(--dsw-alias-label-secondary); }
.ru-tts-mode { display: inline-flex; overflow: hidden; border: 1px solid var(--dsw-alias-border-l2); border-radius: var(--dsw-radius-sm); }
.ru-tts-modeButton { height: 28px; padding: 0 10px; border: 0; border-right: 1px solid var(--dsw-alias-border-l2); background: transparent; color: var(--dsw-alias-label-secondary); font-size: 12px; cursor: pointer; }
.ru-tts-modeButton:last-child { border-right: 0; }
.ru-tts-modeButton:hover:not(:disabled) { background: var(--dsw-alias-button-tool-bar-hover); }
.ru-tts-modeButtonActive { background: var(--dsw-alias-button-tool-bar-fill); color: var(--dsw-alias-label-primary); }
.ru-tts-modeButton:disabled { opacity: 0.6; cursor: default; }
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
/* The dock's own slot host: a plain block, so losing its layout (the composer
   chain hides its fallback while a takeover is elected) is observable. While
   that slot is hidden the same card leads the composer seat, above the elected
   takeover; the seat's own gap keeps the spacing. */
.ru-tts-dockHost { display: block; }
.ru-tts-dock {
  display: flex; flex-direction: column; gap: 6px;
  /* Same content width and horizontal placement as the composer card. */
  width: calc(100% - var(--dsh-composer-side-clearance, 0px) - var(--dsh-composer-side-clearance, 0px));
  max-width: var(--dsh-composer-card-max-width, 100%);
  margin: 0 auto;
  padding: 8px var(--dsh-composer-dock-inset, 0px);
  box-sizing: border-box;
  /* Read-aloud copy follows the chat's content font size, not a fixed px. */
  font-size: var(--dsh-content-font-size, 14px);
  line-height: calc(20px + var(--dsh-content-font-delta, 0px));
  border: 1px solid var(--dsw-alias-border-l2); border-radius: var(--dsw-radius-sm);
  background: var(--dsw-alias-bg-layer-2); color: var(--dsw-alias-label-primary);
}
.ru-tts-dockIdentity { display: flex; align-items: center; gap: 10px; min-width: 0; }
.ru-tts-dockOrdinal { flex: none; color: var(--dsw-alias-label-tertiary); }
.ru-tts-dockExcerpt {
  flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap;
}
.ru-tts-dockActions { display: inline-flex; align-items: center; gap: 2px; flex: none; }
.ru-tts-dockBuffering { display: inline-flex; align-items: center; justify-content: center; width: 16px; height: 16px; flex: none; }
.ru-tts-bufferingSpinner {
  width: 11px; height: 11px; box-sizing: border-box; border-radius: 50%;
  border: 2px solid var(--dsw-alias-border-l2); border-top-color: var(--dsw-alias-brand-primary);
  animation: ru-tts-spin 700ms linear infinite;
}
@keyframes ru-tts-spin { to { transform: rotate(360deg); } }
@media (prefers-reduced-motion: reduce) { .ru-tts-bufferingSpinner { animation: none; } }
.ru-tts-visuallyHidden {
  position: absolute; width: 1px; height: 1px; padding: 0; margin: -1px;
  overflow: hidden; clip: rect(0 0 0 0); white-space: nowrap; border: 0;
}
.ru-tts-dockAction, .ru-tts-barAction, .ru-tts-dockClose {
  display: inline-flex; align-items: center; justify-content: center;
  width: 22px; height: 22px; padding: 2px; border: none; border-radius: var(--dsw-radius-sm);
  background: transparent; color: var(--dsw-alias-label-secondary); cursor: pointer;
}
.ru-tts-dockAction:hover, .ru-tts-barAction:hover, .ru-tts-dockClose:hover {
  background: var(--dsw-alias-interactive-bg-hover);
}
.ru-tts-dockAction:disabled { opacity: 0.4; cursor: default; }
.ru-tts-barPlay { width: 30px; height: 30px; }
.ru-tts-playerBar { display: flex; align-items: center; gap: 10px; }
.ru-tts-trackWrap { display: flex; align-items: center; gap: 8px; flex: 1; min-width: 0; }
.ru-tts-track {
  flex: 1; min-width: 60px; height: 6px; appearance: none; border-radius: 3px;
  background-color: var(--dsw-alias-border-l3);
  background-image: linear-gradient(
    to right,
    var(--dsw-alias-brand-primary) 0 var(--ru-tts-played, 0%),
    color-mix(in srgb, var(--dsw-alias-brand-primary) 45%, var(--dsw-alias-bg-layer-2)) var(--ru-tts-played, 0%) var(--ru-tts-received, 0%),
    var(--dsw-alias-border-l2) var(--ru-tts-received, 0%) 100%
  );
}
.ru-tts-track::-webkit-slider-thumb { appearance: none; width: 12px; height: 12px; border-radius: 50%; background: var(--dsw-alias-brand-primary); }
.ru-tts-time { flex: none; color: var(--dsw-alias-label-tertiary); }
.ru-tts-option { display: inline-flex; align-items: center; gap: 6px; }
.ru-tts-rate {
  width: 52px; height: 22px; padding: 0 6px; box-sizing: border-box;
  font-size: 11px; font-variant-numeric: tabular-nums;
  background: var(--dsw-alias-bg-layer-2); color: var(--dsw-alias-label-primary);
  border: 1px solid var(--dsw-alias-border-l2); border-radius: var(--dsw-radius-sm);
}
.ru-tts-volume { width: 72px; accent-color: var(--dsw-alias-brand-primary); }
.ru-tts-muted { position: relative; color: var(--dsw-alias-state-error-primary); }
.ru-tts-muted::after {
  content: ''; position: absolute; width: 18px; height: 1.5px;
  background: currentColor; transform: rotate(-45deg);
}
.ru-tts-dockError, .ru-tts-dockHint { color: var(--dsw-alias-state-error-primary); }
.ru-tts-jumpTarget { outline: 2px solid var(--dsw-alias-brand-primary); }
/* The latched current-word paint. It is the only style the highlight applies:
   the range and its text nodes stay untouched. */
::highlight(ru-tts-current-word) { background-color: rgb(255 200 0 / 45%); }
/* Speak overlay at the start of a visible answer. The row gains a positioning
   context and an absolutely positioned host; the button never takes layout. */
.ru-tts-answerRow { position: relative; }
.ru-tts-answerOverlay { position: absolute; top: -2px; left: -12px; z-index: 2; display: inline-flex; }
.ru-tts-answerOverlayInner { display: inline-flex; opacity: 0; transition: opacity 160ms ease; }
.ru-tts-answerOverlayInner[data-flash="true"],
.ru-tts-answerOverlayInner:hover,
.ru-tts-answerOverlayInner:focus-within { opacity: 1; }
/* The reveal sits on top of the text, so the control carries its own opaque
   surface and a soft edge instead of reading as a glyph on the first line. */
.ru-tts-answerOverlay .ru-tts-button {
  background: var(--dsw-alias-bg-layer-2);
  box-shadow: 0 1px 4px color-mix(in srgb, var(--dsw-alias-label-primary) 22%, transparent);
}
.ru-tts-answerOverlay .ru-tts-button:hover {
  /* The hover token is translucent; keep the base surface underneath so the
     first line of the answer never shows through the revealed control. */
  background-color: var(--dsw-alias-bg-layer-2);
  background-image: linear-gradient(
    var(--dsw-alias-interactive-bg-hover),
    var(--dsw-alias-interactive-bg-hover)
  );
}

@media (hover: none) { .ru-tts-answerOverlayInner { opacity: 1; } }
@media (prefers-reduced-motion: reduce) { .ru-tts-answerOverlayInner { transition: none; } }
.ru-tts-details > summary { cursor: pointer; font-size: 12px; color: var(--dsw-alias-label-secondary); }
.ru-tts-reading { display: flex; flex-direction: column; gap: 8px; margin-top: 16px; padding-top: 12px; border-top: 1px solid var(--dsw-alias-border-l2); }
.ru-tts-choice { display: flex; flex-direction: column; gap: 2px; font-size: 12px; }
.ru-tts-choice select { height: 32px; padding: 0 8px; box-sizing: border-box; color: var(--dsw-alias-label-primary); background: var(--dsw-alias-bg-layer-2); border: 1px solid var(--dsw-alias-border-l2); border-radius: var(--dsw-radius-sm); }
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
.ru-tts-modelRow > .ru-tts-bundleButton { align-self: flex-end; }
.ru-tts-modelPicker { position: relative; flex: 1 1 auto; min-width: 160px; }
.ru-tts-modelInput { width: 100%; height: 32px; box-sizing: border-box; padding: 0 8px; font-size: 12px; color: var(--dsw-alias-label-primary); background: var(--dsw-alias-bg-layer-2); border: 1px solid var(--dsw-alias-border-l2); border-radius: var(--dsw-radius-sm); }
.ru-tts-modelOptions { position: absolute; z-index: 20; top: calc(100% + 2px); left: 0; right: 0; max-height: 240px; overflow: auto; padding: 4px; box-sizing: border-box; background: var(--dsw-alias-bg-layer-2); border: 1px solid var(--dsw-alias-border-l2); border-radius: var(--dsw-radius-sm); }
.ru-tts-modelOption { display: flex; flex-direction: column; align-items: flex-start; gap: 2px; width: 100%; padding: 6px 8px; text-align: left; border: none; border-radius: var(--dsw-radius-sm); background: transparent; cursor: pointer; }
.ru-tts-modelOption:hover, .ru-tts-modelOptionActive { background: var(--dsw-alias-interactive-bg-hover); }
.ru-tts-modelOptionName { font-size: 13px; color: var(--dsw-alias-label-primary); }
.ru-tts-modelOptionMeta { font-size: 11px; color: var(--dsw-alias-label-tertiary); }
.ru-tts-modelOptionMeta code { font-family: ui-monospace, monospace; }
.ru-tts-modelOptionEmpty { margin: 0; padding: 8px; font-size: 12px; color: var(--dsw-alias-label-tertiary); }
.ru-tts-modelOptionError { display: block; margin-top: 2px; color: var(--dsw-alias-state-error-primary); font-size: 11px; }
.ru-tts-select { height: 32px; padding: 0 8px; box-sizing: border-box; color: var(--dsw-alias-label-primary); background: var(--dsw-alias-bg-layer-2); border: 1px solid var(--dsw-alias-border-l2); border-radius: var(--dsw-radius-sm); }
.ru-tts-bundleButton { align-self: flex-start; height: 28px; padding: 0 12px; font-size: 12px; border: 1px solid var(--dsw-alias-border-l2); border-radius: var(--dsw-radius-sm); background: var(--dsw-alias-button-tool-bar-fill); color: var(--dsw-alias-label-primary); cursor: pointer; }
.ru-tts-bundleButton:hover:not(:disabled) { background: var(--dsw-alias-button-tool-bar-hover); }
.ru-tts-bundleButton:disabled { opacity: 0.6; cursor: default; }
.ru-tts-barOptions { display: flex; align-items: center; gap: 12px; flex-wrap: wrap; }
.ru-tts-auditionInput { max-width: 560px; width: 100%; box-sizing: border-box; padding: 5px 7px; font-size: 12px; color: var(--dsw-alias-label-primary); background: var(--dsw-alias-bg-layer-2); border: 1px solid var(--dsw-alias-border-l2); border-radius: var(--dsw-radius-sm); }
.ru-tts-dictionaryTable { display: flex; flex-direction: column; max-width: 900px; }
.ru-tts-dictionaryTableHead, .ru-tts-dictionaryRow { display: grid; grid-template-columns: minmax(80px, 1fr) minmax(100px, 1.3fr) minmax(70px, 1fr) 64px; align-items: center; }
.ru-tts-dictionaryTableHead { padding: 4px 0 6px; border-bottom: 1px solid var(--dsw-alias-border-l3); font-size: 11px; color: var(--dsw-alias-label-tertiary); }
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
.ru-tts-iconButton { display: inline-flex; align-items: center; justify-content: center; width: 24px; height: 24px; padding: 0; border: none; border-radius: var(--dsw-radius-sm); background: transparent; color: var(--dsw-alias-label-tertiary); cursor: pointer; }
.ru-tts-iconButton:hover:not(:disabled) { background: var(--dsw-alias-interactive-bg-hover); color: var(--dsw-alias-label-primary); }
.ru-tts-iconButtonDanger:hover:not(:disabled) { color: var(--dsw-alias-state-error-primary); }
.ru-tts-iconButton:disabled { opacity: 0.6; cursor: default; }
.ru-tts-dictionaryForm { display: flex; flex-direction: column; gap: 8px; max-width: 900px; }
.ru-tts-dictionaryInput { width: 100%; box-sizing: border-box; padding: 5px 7px; font-size: 12px; color: var(--dsw-alias-label-primary); background: var(--dsw-alias-bg-layer-2); border: 1px solid var(--dsw-alias-border-l2); border-radius: var(--dsw-radius-sm); }
.ru-tts-dictionaryInput:disabled { opacity: 0.6; cursor: default; }
.ru-tts-dictionaryActions { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; }
/* The preview header sensor: no box, so the action list keeps its layout. */
.ru-tts-docSensor { display: none; }
/* The read-aloud control over the document's top-left corner. It is a direct
   child of the preview's content row, which is positioned and isolated, so the
   inset is measured from the row’s corner and the layer sits above the body. */
.ru-tts-docControl {
  position: absolute; inset-block-start: 8px; inset-inline-start: 8px; z-index: 2;
  display: inline-flex; align-items: center; justify-content: center;
  width: 24px; height: 24px; padding: 0;
  border: 1px solid var(--dsw-alias-border-l2); border-radius: var(--dsw-radius-sm);
  background: var(--dsw-alias-bg-layer-2); color: var(--dsw-alias-label-secondary);
  box-sizing: border-box; cursor: pointer; opacity: 0; pointer-events: none;
  transition: opacity 120ms ease-out;
}
.ru-tts-docControl:hover { color: var(--dsw-alias-label-primary); }
.ru-tts-docControl:focus-visible { outline: 2px solid var(--dsw-alias-brand-primary); outline-offset: 1px; }
.ru-tts-docControl[data-active="true"] { color: var(--dsw-alias-brand-primary); }
[data-textpreview-content]:hover > .ru-tts-docControl,
[data-textpreview-content] > .ru-tts-docControl:focus-visible,
[data-textpreview-content] > .ru-tts-docControl[data-active="true"] { opacity: 1; pointer-events: auto; }
@media (hover: none) { .ru-tts-docControl { opacity: 1; pointer-events: auto; } }
@media (prefers-reduced-motion: reduce) { .ru-tts-docControl { transition: none; } }
/* The player card: a child of the right Sidebar’s panel, pinned to its bottom
   edge and spanning the panel’s full width. The panel paints no background of
   its own at this layer, so the card brings one. */
.ru-tts-docDock {
  position: absolute; inset-inline: 0; bottom: 0;
  display: flex; flex-direction: column; gap: 4px;
  padding: 8px 10px; box-sizing: border-box;
  font-size: 12px; line-height: 18px;
  border-top: 1px solid var(--dsw-alias-border-l2);
  background: var(--dsw-alias-bg-layer-2); color: var(--dsw-alias-label-primary);
  pointer-events: auto;
}
.ru-tts-docIdentity { display: flex; align-items: center; gap: 8px; min-width: 0; }
.ru-tts-docTitle { flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-weight: 600; }
.ru-tts-docBadge {
  flex: none; padding: 0 6px; border-radius: 999px;
  background: var(--dsw-alias-button-tool-bar-fill); color: var(--dsw-alias-label-secondary);
}
.ru-tts-docState { flex: none; color: var(--dsw-alias-label-tertiary); }
.ru-tts-docVoice { display: inline-flex; align-items: center; flex: none; min-width: 0; }
.ru-tts-docVoiceSelect {
  max-width: 120px; height: 22px; padding: 0 4px; box-sizing: border-box;
  font-size: 11px; background: var(--dsw-alias-bg-layer-2); color: var(--dsw-alias-label-primary);
  border: 1px solid var(--dsw-alias-border-l2); border-radius: var(--dsw-radius-sm);
}
.ru-tts-docError { color: var(--dsw-alias-state-error-primary); }
.ru-tts-docNote {
  flex: 1 1 auto; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap;
  color: var(--dsw-alias-label-tertiary);
}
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