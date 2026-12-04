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
  | 'statusReady' | 'statusNotReady'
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
  | 'bundleCancel' | 'bundleProgress' | 'bundleFailed' | 'bundlePhase'
  | 'play' | 'pause' | 'progress' | 'rate' | 'volume' | 'mute' | 'unmute'
  | 'buffered' | 'answer' | 'of' | 'previous' | 'next' | 'jump' | 'close'
  | 'jumpMissing' | 'engineSettings' | 'readingSection' | 'voiceDefault'
  | 'codeBlockMode' | 'codeBlockModeHint' | 'englishReading' | 'englishReadingHint'
  | 'tableMode' | 'tableModeHint'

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
  statusReady: 'Engine is ready.',
  statusNotReady: 'Engine is not ready:',
  servicePath: 'Sidecar binary',
  servicePathHint: 'Leave blank to use the workspace build or DSH_RU_TTS_SERVICE.',
  bundlePath: 'Model bundle',
  bundlePathHint: 'TeraTTSv2 bundle directory. Blank uses $XDG_DATA_HOME/ruvox/teratts.',
  onnxRuntimePath: 'ONNX Runtime library',
  onnxRuntimePathHint: 'Absolute path to libonnxruntime.so. Blank inherits ORT_DYLIB_PATH.',
  voice: 'Voice',
  voiceHint: 'Voice id from the bundle manifest. Blank uses the first voice.',
  maxChars: 'Max characters per request',
  maxCharsHint: 'Longer replies are spoken from the beginning up to this budget.',
  timeoutMs: 'Request timeout (ms)',
  timeoutMsHint: 'Upper bound on one synthesis, including the first model load.',
  bundleUrl: 'Bundle release URL',
  bundleUrlHint: 'Release base used to download manifest.json and its assets.',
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
  bundleSection: 'Model bundle download',
  bundleInstalled: 'A verified bundle is installed.',
  bundleMissing: 'No verified bundle is installed.',
  bundleDownload: 'Download bundle',
  bundleCancel: 'Cancel download',
  bundleProgress: 'Download progress',
  bundleFailed: 'Download failed:',
  bundlePhase: 'Phase:',
  play: 'Play',
  pause: 'Pause',
  progress: 'Speech position',
  rate: 'Speed',
  volume: 'Volume',
  mute: 'Mute',
  unmute: 'Unmute',
  buffered: 'buffering',
  answer: 'Answer',
  of: 'of',
  previous: 'Previous answer',
  next: 'Next answer',
  jump: 'Jump to message',
  close: 'Close player',
  jumpMissing: 'That message is not in the loaded transcript.',
  engineSettings: 'Engine settings',
  readingSection: 'Reading',
  voiceDefault: 'Bundle default',
  codeBlockMode: 'Code blocks',
  codeBlockModeHint: 'brief announces a fence; full reads its lines.',
  englishReading: 'English text',
  englishReadingHint: 'auto, native or narrated.',
  tableMode: 'Tables',
  tableModeHint: 'full reads rows, announce skips them, skip omits them.',
}


declare module '@deepseek-ai/dsh-client-ui-slots' {
  interface LocaleNamespaceMap {
    /** dsh-ru-tts card and speak-action copy. */
    'settings.ru-tts': RuTtsLocaleKey
  }
}
