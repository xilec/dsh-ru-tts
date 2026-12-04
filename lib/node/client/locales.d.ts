/**
 * Browser copy. The interface ships in English; Russian appears only in the
 * sample sentence the engine actually speaks.
 * @module dsh-ru-tts/client/locales
 */
/** Locale namespace owned by this plugin. */
export declare const NS = "settings.ru-tts";
/** Keys rendered by the card and the speak action. */
export type RuTtsLocaleKey = 'speak' | 'stop' | 'synthesizing' | 'emptyText' | 'retry' | 'error.notReady' | 'error.badRequest' | 'error.timeout' | 'error.engine' | 'error.service' | 'error.generic' | 'statusReady' | 'statusNotReady' | 'servicePath' | 'servicePathHint' | 'bundlePath' | 'bundlePathHint' | 'onnxRuntimePath' | 'onnxRuntimePathHint' | 'voice' | 'voiceHint' | 'maxChars' | 'maxCharsHint' | 'timeoutMs' | 'timeoutMsHint' | 'bundleUrl' | 'bundleUrlHint' | 'overridden' | 'reset' | 'invalidNumber' | 'readOnly' | 'unavailable' | 'save' | 'saving' | 'saveFailed' | 'audition' | 'auditioning' | 'auditionHint' | 'bundleSection' | 'bundleInstalled' | 'bundleMissing' | 'bundleDownload' | 'bundleCancel' | 'bundleProgress' | 'bundleFailed' | 'bundlePhase' | 'play' | 'pause' | 'progress' | 'rate' | 'volume' | 'mute' | 'unmute' | 'buffered' | 'answer' | 'of' | 'previous' | 'next' | 'jump' | 'close' | 'jumpMissing' | 'engineSettings' | 'readingSection' | 'voiceDefault' | 'codeBlockMode' | 'codeBlockModeHint' | 'englishReading' | 'englishReadingHint' | 'tableMode' | 'tableModeHint' | 'engineHint' | 'modelSection' | 'modelHint' | 'modelEntryLabel' | 'modelDefaultLabel' | 'modelAddLabel' | 'modelAddPlaceholder' | 'modelAddAction' | 'modelRemove' | 'modelAddHint' | 'modelEditHint' | 'modelInvalid' | 'modelCatalogUnavailable' | 'modelNoMatches' | 'playbackSection' | 'playbackHint' | 'codeBlockLabel' | 'codeBlockBrief' | 'codeBlockFull' | 'codeBlockHint' | 'englishLabel' | 'englishAuto' | 'englishNative' | 'englishNarrated' | 'englishHint' | 'tableLabel' | 'tableFull' | 'tableAnnounce' | 'tableSkip' | 'tableHint' | 'dictionarySection' | 'dictionaryHint' | 'dictionaryEmpty' | 'dictionaryInvalidStored' | 'dictionaryDropped' | 'dictionaryFrom' | 'dictionaryFromHint' | 'dictionaryFromInvalid' | 'dictionaryFromDuplicate' | 'dictionaryTo' | 'dictionaryToHint' | 'dictionaryToEmpty' | 'dictionaryToLong' | 'dictionaryStressInvalid' | 'dictionaryForms' | 'dictionaryFormsHint' | 'dictionaryFormsLatinOnly' | 'dictionaryFormInvalid' | 'dictionaryFormDuplicate' | 'dictionaryFormCollision' | 'dictionaryAdd' | 'dictionaryEdit' | 'dictionarySave' | 'dictionaryCancel' | 'dictionaryDelete' | 'auditionSampleLabel' | 'auditionSampleHint' | 'cacheSection' | 'cacheHint' | 'cacheMaxAgeDays' | 'cacheMaxAgeDaysHint' | 'cacheMaxBytes' | 'cacheMaxBytesHint' | 'cacheUsage' | 'cacheFiles' | 'cacheClear' | 'cacheClearing' | 'cacheClearFailed';
/** English dictionary. */
export declare const en: Record<RuTtsLocaleKey, string>;
/** The platform requires both baseline seats; English serves both here. */
export declare const zh: Record<RuTtsLocaleKey, string>;
declare module '@deepseek-ai/dsh-client-ui-slots' {
    interface LocaleNamespaceMap {
        /** dsh-ru-tts card and speak-action copy. */
        'settings.ru-tts': RuTtsLocaleKey;
    }
}
