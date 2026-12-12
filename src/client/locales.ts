/**
 * Browser copy. The interface ships in English; Russian appears only in the
 * sample sentence the engine actually speaks.
 * @module dsh-ru-tts/client/locales
 */

import type {} from '@deepseek-ai/dsh-client-ui-slots'

/** Locale namespace owned by this plugin. */
export const NS = 'settings.ru-tts'

/** Keys rendered by the card and the speak action. */
export type RuTtsLocaleKey =
  | 'speak' | 'stop' | 'synthesizing' | 'emptyText' | 'retry'
  | 'error.notReady' | 'error.badRequest' | 'error.timeout' | 'error.engine'
  | 'error.service' | 'error.generic'
  | 'error.bundleSource' | 'error.bundleManifest' | 'error.bundleDownload' | 'error.bundleIntegrity'
  | 'error.bundleSpace' | 'error.bundleBusy' | 'error.bundleComponent' | 'error.bundleVariant'
  | 'statusReady' | 'statusNotReady' | 'statusCold'
  | 'servicePath' | 'servicePathHint'
  | 'bundlePath' | 'bundlePathHint'
  | 'onnxRuntimePath' | 'onnxRuntimePathHint'
  | 'voice' | 'voiceHint'
  | 'maxChars' | 'maxCharsHint'
  | 'timeoutMs' | 'timeoutMsHint'
  | 'bundleUrl' | 'bundleUrlHint'
  | 'overridden' | 'reset' | 'invalidNumber'
  | 'readOnly' | 'unavailable' | 'save' | 'saving' | 'saveFailed'
  | 'audition' | 'auditioning' | 'auditionHint'
  | 'bundleSection' | 'bundleInstalled' | 'bundleMissing' | 'bundleDownload'
  | 'bundleCancel' | 'bundleProgress' | 'bundleFailed'
  | 'bundleAlreadyInstalled' | 'accentAlreadyInstalled'
  | 'bundlePresent' | 'bundleAbsent' | 'bundleAbsentHint' | 'bundleRetry'
  | 'bundleVersionLabel' | 'bundleVoicesLabel' | 'bundleFiles'
  | 'accentSection' | 'accentAbsent' | 'accentAbsentHint' | 'accentPresent' | 'accentPresentHint'
  | 'accentVariantLabel' | 'accentUrl' | 'accentUrlHint'
  | 'modeLabel' | 'modeNone' | 'modeInt8' | 'modeFp32'
  | 'bundlePhase.manifest' | 'bundlePhase.download' | 'bundlePhase.verify' | 'bundlePhase.install'
  | 'play' | 'pause' | 'progress' | 'rate' | 'volume' | 'mute' | 'unmute'
  | 'bufferingHint' | 'answer' | 'of' | 'previous' | 'next' | 'close'
  | 'jumpMissing' | 'highlight' | 'stopHighlight' | 'highlightUnavailable'
  | 'engineSettings' | 'readingSection' | 'voiceDefault'
  | 'codeBlockMode' | 'codeBlockModeHint' | 'englishReading' | 'englishReadingHint'
  | 'tableMode' | 'tableModeHint'
  | 'engineHint' | 'enginePathsHint' | 'engineLabel' | 'engineGigaEdge' | 'engineTeraTts' | 'engineLatinNote'
  | 'bundleTagLabel' | 'voiceLabelFemale' | 'voiceLabelMale' | 'voiceUnavailable'
  | 'modelSection' | 'modelHint' | 'modelEntryLabel' | 'modelDefaultLabel'
  | 'modelAddLabel' | 'modelAddPlaceholder' | 'modelAddAction' | 'modelRemove'
  | 'modelAddHint' | 'modelEditHint' | 'modelInvalid' | 'modelCatalogUnavailable' | 'modelNoMatches'
  | 'playbackSection' | 'playbackHint'
  | 'codeBlockLabel' | 'codeBlockBrief' | 'codeBlockFull' | 'codeBlockHint'
  | 'englishLabel' | 'englishAuto' | 'englishNative' | 'englishNarrated' | 'englishHint'
  | 'tableLabel' | 'tableFull' | 'tableAnnounce' | 'tableSkip' | 'tableHint'
  | 'dictionarySection' | 'dictionaryHint' | 'dictionaryEmpty' | 'dictionaryInvalidStored' | 'dictionaryDropped'
  | 'dictionaryFrom' | 'dictionaryFromHint' | 'dictionaryFromInvalid' | 'dictionaryFromDuplicate'
  | 'dictionaryTo' | 'dictionaryToHint' | 'dictionaryToEmpty' | 'dictionaryToLong' | 'dictionaryStressInvalid'
  | 'dictionaryForms' | 'dictionaryFormsHint' | 'dictionaryFormsLatinOnly'
  | 'dictionaryFormInvalid' | 'dictionaryFormDuplicate' | 'dictionaryFormCollision'
  | 'dictionaryAdd' | 'dictionaryEdit' | 'dictionarySave' | 'dictionaryCancel' | 'dictionaryDelete'
  | 'auditionSampleLabel' | 'auditionSampleHint'
  | 'cacheSection' | 'cacheHint' | 'cacheMaxAgeDays' | 'cacheMaxAgeDaysHint'
  | 'cacheMaxBytes' | 'cacheMaxBytesHint' | 'cacheUsage' | 'cacheFiles' | 'cacheClear'
  | 'cacheClearing' | 'cacheClearFailed'
  | 'docRead' | 'docStop' | 'docPreparing' | 'docPlaying' | 'docPaused'
  | 'docStopped' | 'docEnded' | 'docSelection' | 'docVoice' | 'docUnreadable' | 'docTruncated'

/** English dictionary. */
export const en: Record<RuTtsLocaleKey, string> = {
  speak: 'Read aloud',
  stop: 'Stop',
  synthesizing: 'Synthesizing…',
  emptyText: 'This message carries no speakable text.',
  retry: 'Try again',
  'error.notReady': 'The local engine is not ready. Check the model bundle on the plugin card.',
  'error.badRequest': 'This text could not be spoken as-is.',
  'error.timeout': 'The engine did not answer in time.',
  'error.engine': 'The engine failed to synthesize this text.',
  'error.service': 'The speech sidecar could not be started.',
  'error.generic': 'Speech synthesis failed.',
  'error.bundleSource': 'That bundle source is not usable. Use an https URL (http is allowed on loopback only).',
  'error.bundleManifest': 'The release manifest is not valid for this plugin version.',
  'error.bundleDownload': 'The download could not finish. Check the connection and try again.',
  'error.bundleIntegrity': 'A downloaded file did not match the manifest; nothing was installed.',
  'error.bundleSpace': 'Not enough free disk space for the bundle.',
  'error.bundleBusy': 'A download is already running.',
  'error.bundleComponent': 'That bundle belongs to a different engine or component. Clear an explicit bundle path or use the release tag the field hint names.',
  'error.bundleVariant': 'That accent variant is not published by the release (expected int8 or fp32).',
  statusReady: 'Engine is ready.',
  statusNotReady: 'Engine is not ready:',
  statusCold: 'Model bundle is installed; the engine loads the model on the first synthesis.',
  servicePath: 'Sidecar binary',
  servicePathHint:
    'Leave blank to use the packaged, workspace or DSH_RU_TTS_SERVICE build.',
  bundlePath: 'Model bundle',
  bundlePathHint: 'TeraTTSv2 bundle directory. Blank uses $XDG_DATA_HOME/ruvox/teratts.',
  onnxRuntimePath: 'ONNX Runtime library',
  onnxRuntimePathHint:
    'Absolute path to the ONNX Runtime shared library (libonnxruntime.so or onnxruntime.dll). Blank inherits ORT_DYLIB_PATH.',
  voice: 'Voice',
  voiceHint: 'Voice id from the bundle manifest. Blank uses the first voice.',
  maxChars: 'Max characters per request',
  maxCharsHint: 'Longer replies are spoken from the beginning up to this budget.',
  timeoutMs: 'Request timeout (ms)',
  timeoutMsHint: 'Upper bound on one synthesis, including the first model load.',
  bundleUrl: 'Bundle source',
  bundleUrlHint: 'Release base URL that serves the model manifest.json. Leave blank to use the selected engine release (gigaedge-models-v1 or teratts-models-v1).',
  overridden: 'Overridden',
  reset: 'Reset to default',
  invalidNumber: 'Enter a number, or leave blank to use the default.',
  readOnly: 'This deployment stores settings read-only.',
  unavailable: 'This plugin is not loaded, so it cannot be configured right now.',
  save: 'Save',
  saving: 'Saving…',
  saveFailed: 'The deployment did not accept these values; they were left for you to correct.',
  audition: 'Play sample',
  auditioning: 'Preparing sample…',
  auditionHint: 'Speaks a sample sentence with the saved engine settings and voice.',
  bundleSection: 'Model bundle',
  bundleInstalled: 'A verified bundle is installed.',
  bundleMissing: 'No verified bundle is installed.',
  bundleDownload: 'Download model bundle',
  bundleAlreadyInstalled: 'The model bundle is already installed. Nothing to download.',
  accentAlreadyInstalled: 'The selected accentuation configuration is already installed.',
  bundleCancel: 'Cancel download',
  bundleProgress: 'Download progress',
  bundleFailed: 'Download failed:',
  'bundlePhase.manifest': 'Reading the manifest…',
  'bundlePhase.download': 'Downloading…',
  'bundlePhase.verify': 'Verifying…',
  'bundlePhase.install': 'Installing…',
  bundlePresent: 'Bundle installed.',
  bundleAbsent: 'No bundle installed.',
  bundleAbsentHint: 'The engine needs its model bundle (GigaEdge about 220 MB, TeraTTSv2 about 410 MB). Download it once and the plugin installs it for this machine.',
  bundleRetry: 'Retry download',
  bundleVersionLabel: 'Version',
  bundleVoicesLabel: 'Voices',
  bundleFiles: 'Files',
  accentSection: 'Neural accentuation',
  accentAbsent: 'Neural accentuation is not installed.',
  accentAbsentHint: 'The engine stresses text with its dictionary. Pick a neural variant next to the download action to install it.',
  accentPresent: 'Neural accentuation installed.',
  accentPresentHint: 'Stress and homographs are handled by the RUAccent pipeline.',
  accentVariantLabel: 'Variant',
  accentUrl: 'Accent source',
  accentUrlHint: 'Release base URL that serves the accent manifest.json. Leave blank to use the ruaccent-nn-v1 release.',
  modeLabel: 'Accentuation',
  modeNone: 'Without NN',
  modeInt8: 'Reduced (int8)',
  modeFp32: 'Full (fp32)',
  play: 'Play',
  pause: 'Pause',
  progress: 'Speech position',
  rate: 'Speed',
  volume: 'Volume',
  mute: 'Mute',
  unmute: 'Unmute',
  bufferingHint: 'Buffering audio…',
  answer: 'Answer',
  of: 'of',
  previous: 'Previous answer',
  next: 'Next answer',
  close: 'Close player',
  jumpMissing: 'This answer is outside the loaded messages.',
  highlight: 'Highlight current word',
  stopHighlight: 'Stop highlighting',
  highlightUnavailable: 'This browser cannot highlight the text; the button scrolls to the answer.',
  engineSettings: 'Engine settings',
  engineLabel: 'Engine',
  engineGigaEdge: 'GigaEdge TTS',
  engineTeraTts: 'TeraTTSv2',
  engineHint: 'Selects the speech engine and its bundle. The sidecar restarts with the chosen engine.',
  engineLatinNote: 'GigaEdge speaks Russian and narrates Latin text letter by letter. TeraTTSv2 also reads English natively.',
  bundleTagLabel: 'Release',
  voiceLabelFemale: 'Female',
  voiceLabelMale: 'Male',
  voiceUnavailable: 'The saved voice is not offered by this engine; it is used only after you pick it from the list.',
  readingSection: 'Reading playback',
  voiceDefault: 'Bundle default',
  codeBlockMode: 'Code blocks',
  codeBlockModeHint: 'brief announces a fence; full reads its lines.',
  englishReading: 'English text',
  englishReadingHint: 'auto, native or narrated.',
  tableMode: 'Tables',
  tableModeHint: 'full reads rows, announce skips them, skip omits them.',
  enginePathsHint: 'Sidecar paths and request limits. Blank fields use the environment defaults.',
  modelSection: 'Model voice map',
  modelHint: 'Per-model reading settings. The default entry covers models without one; playback speed and volume stay global.',
  modelEntryLabel: 'Entry',
  modelDefaultLabel: 'default (fallback)',
  modelAddLabel: 'Add model',
  modelAddPlaceholder: 'Search models',
  modelAddAction: 'Add',
  modelRemove: 'Remove model',
  modelAddHint: 'Search the routable models; the id is what a speak request sends.',
  modelEditHint: 'The selected entry is staged and saved with the rest of the card.',
  modelInvalid: 'The saved map is not valid JSON. The default entry is shown until an entry is edited and saved.',
  modelCatalogUnavailable: 'Could not load the model catalog. Enter a model id manually.',
  modelNoMatches: 'No models match this search.',
  playbackSection: 'Reading playback',
  playbackHint: 'Speed and volume for every player in this browser; never per model.',
  codeBlockLabel: 'Code blocks',
  codeBlockBrief: 'Briefly',
  codeBlockFull: 'Read fully',
  codeBlockHint: 'Briefly announces a code block; Read fully speaks its lines.',
  englishLabel: 'English text',
  englishAuto: 'Auto',
  englishNative: 'As English',
  englishNarrated: 'In Russian',
  englishHint: 'Auto follows the voice; As English reads Latin prose in English; In Russian narrates it.',
  tableLabel: 'Tables',
  tableFull: 'Read',
  tableAnnounce: 'Announce',
  tableSkip: 'Skip',
  tableHint: 'Read speaks the rows; Announce says a table follows and skips it; Skip stays silent.',
  dictionarySection: 'Pronunciation dictionary',
  dictionaryHint: 'Override how a word or acronym is spoken. Entries apply to WAV and streamed playback.',
  dictionaryEmpty: 'No entries yet. Add a word and how it should be said.',
  dictionaryInvalidStored: 'The saved dictionary text is not valid JSON. Adding an entry replaces it.',
  dictionaryDropped: 'Some saved entries were invalid or repeated and are ignored; saving replaces them.',
  dictionaryFrom: 'Word',
  dictionaryFromHint: 'One Latin or Russian word: letters, digits and internal hyphens (GitHub, UTF-8, замок).',
  dictionaryFromInvalid: 'Use one Latin or Russian word, up to 64 characters.',
  dictionaryFromDuplicate: 'An entry for this word already exists.',
  dictionaryTo: 'How to pronounce',
  dictionaryToHint: 'The replacement is spoken verbatim. One + before a Russian vowel sets the stress (Москв+а).',
  dictionaryToEmpty: 'Enter the spoken form.',
  dictionaryToLong: 'The spoken form must be at most 256 characters.',
  dictionaryStressInvalid: 'A + mark must be single and immediately before a Russian vowel.',
  dictionaryForms: 'Word forms',
  dictionaryFormsHint: 'Optional Russian inflections sharing the pronunciation, separated by commas.',
  dictionaryFormsLatinOnly: 'Word forms are available for Russian entries only.',
  dictionaryFormInvalid: 'Each form must be one Russian word of letters, digits and internal hyphens.',
  dictionaryFormDuplicate: 'Each form must differ from the word and the other forms.',
  dictionaryFormCollision: 'That form is already used by another entry.',
  dictionaryAdd: 'Add entry',
  dictionaryEdit: 'Edit',
  dictionarySave: 'Save entry',
  dictionaryCancel: 'Cancel',
  dictionaryDelete: 'Remove',
  auditionSampleLabel: 'Sample phrase',
  auditionSampleHint: 'Leave empty to use the built-in Russian check phrase.',
  cacheSection: 'Speech cache',
  cacheHint: 'Replays of identical text are kept on disk until they expire or the budget is reached.',
  cacheMaxAgeDays: 'Keep takes for (days)',
  cacheMaxAgeDaysHint: 'Counted from the last play of each take.',
  cacheMaxBytes: 'Cache size limit (MiB)',
  cacheMaxBytesHint: 'Oldest takes are removed until usage falls to 80% of this limit.',
  cacheUsage: 'Cached takes',
  cacheFiles: 'files',
  cacheClear: 'Clear cache',
  cacheClearing: 'Clearing…',
  cacheClearFailed: 'The cache could not be cleared.',
  docRead: 'Read aloud',
  docStop: 'Stop reading',
  docPreparing: 'Preparing the document…',
  docPlaying: 'Reading',
  docPaused: 'Paused',
  docStopped: 'Stopped',
  docEnded: 'Finished',
  docSelection: 'Selection',
  docVoice: 'Voice',
  docUnreadable: 'The document text could not be read.',
  docTruncated: 'The file is longer than the read-aloud limit; the rest is not read.',
}

/** The platform requires both baseline seats; English serves both here. */
export const zh: Record<RuTtsLocaleKey, string> = en

declare module '@deepseek-ai/dsh-client-ui-slots' {
  interface LocaleNamespaceMap {
    /** dsh-ru-tts card and speak-action copy. */
    'settings.ru-tts': RuTtsLocaleKey
  }
}
