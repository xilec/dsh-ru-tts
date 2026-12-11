/**
 * Scripted model provider for end-to-end tests.
 *
 * The plugin registers one `mock` provider route whose single model answers
 * with a fixed script chosen by a marker in the latest user message, so a test
 * never needs a network model, an API key or a paid quota. Markers:
 *
 * - `[[short]]` — one short Russian sentence;
 * - `[[rich]]` — a long Markdown reply with headings, emphasis, a table, a
 *   list, a code fence, a link and an image (the speakable-text cases);
 * - `[[long]]` — a five-paragraph Markdown reply, long enough to be cut into
 *   more than one engine chunk; the Host folds paragraph breaks into line
 *   breaks, so the engine sees one long paragraph;
 * - `[[slow]]` — a short reply held open for about a second, so a browser test
 *   can observe the running state before the answer settles;
 * - `[[say]]` — a tool call to `ru-tts-say` followed by a final answer;
 * - `[[ask]]` — a tool call to `ask_user_question`, which leaves the turn
 *   waiting for a human answer while the browser shows the question card.
 *
 * The plugin is a plain Cordis plugin on purpose: the profile loads it by path,
 * so it needs no build step and no runtime dependency of its own.
 * @module dsh-ru-tts/e2e/mock-llm
 */

/** Provider route the adapter owns. */
export const PROVIDER = 'mock'

/** Model id the profile selects by default. */
export const MODEL = 'mock-echo'

/** Text the adapter speaks for the final answer of a `[[say]]` turn. */
export const SAY_TOOL_TEXT = 'Проверка инструмента озвучки.'

/** Fixed replies keyed by marker. */
export const SCRIPTS = {
  short: 'Привет! Короткая фраза для проверки синтеза.',
  rich: [
    '## Итог',
    '',
    'Плагин **работает** и *проверен* на живом движке: строка с `inline code` остаётся словами.',
    '',
    '| Параметр | Значение |',
    '| --- | --- |',
    '| Частота | 44100 Гц |',
    '| Каналы | 1 |',
    '',
    '1. Первый пункт списка.',
    '2. Второй пункт списка.',
    '',
    '- Пункт с [ссылкой](https://example.com/very/long/path?query=1).',
    '- Пункт с картинкой ![схема](https://example.com/diagram.png) пропускается.',
    '',
    '> Цитата остаётся словами.',
    '',
    '```ts',
    'const unspeakable = true',
    '```',
    '',
    'Финальная строка после блока кода.',
  ].join('\n'),
  long: [
    'Первый абзац проверяет, что длинный текст режется на куски по границам предложений. Он даёт длину, чтобы синтез занял заметно больше одной секунды, и не должен терять слова на стыках. Этого достаточно, чтобы текст перешёл порог одного куска.',
    'Второй абзац проверяет паузу между кусками: склейка не должна терять слова на стыке. Здесь важно, чтобы последняя фраза куска звучала целиком.',
    'Третий абзац повторяет простые слова: дом, лес, река, поле, небо. Эти слова легко узнать на слух даже после сжатия.',
    'Четвёртый абзац проверяет цифры и знаки: 2026 год, 44,1 килогерца, 100 процентов. Цифры должны читаться так же, как в обычном ответе.',
    'Пятый абзац закрывает текст и подтверждает, что последняя фраза слышна целиком. Если это так, склейка кусков работает правильно.',
  ].join('\n\n'),
  say: 'Сейчас озвучу проверочную фразу.',
  ask: 'Уточню детали перед продолжением.',
  slow: 'Медленный ответ для проверки появления кнопки.'
}

/** Tool the `[[say]]` script calls. */
export const SAY_TOOL = 'ru-tts-say'

/** Tool the `[[ask]]` script calls to wait for a human answer. */
export const ASK_TOOL = 'ask_user_question'

/** Question batch the `[[ask]]` script asks; one single-select question. */
export const ASK_QUESTIONS = [{
  id: 'dock-check',
  header: 'Проверка',
  question: 'Продолжать проверку плеера?',
  options: [
    { label: 'Да (Recommended)', description: 'Продолжить сценарий.' },
    { label: 'Нет', description: 'Остановиться.' },
  ],
}]

/** Pick the script for one request from the markers anywhere in its user messages. */
export function scripts(messages) {
  const texts = userTexts(messages)
  const picks = []
  for (const text of texts) {
    if (text.includes('[[rich]]')) picks.push({ text: SCRIPTS.rich })
    else if (text.includes('[[long]]')) picks.push({ text: SCRIPTS.long })
    else if (text.includes('[[slow]]')) picks.push({ text: SCRIPTS.slow, slow: true })
    else if (text.includes('[[say]]')) {
      picks.push({ text: SCRIPTS.say, tool: { name: SAY_TOOL, arguments: { text: SAY_TOOL_TEXT } } })
    } else if (text.includes('[[ask]]')) {
      picks.push({ text: SCRIPTS.ask, tool: { name: ASK_TOOL, arguments: { questions: ASK_QUESTIONS } } })
    } else if (text.includes('[[short]]')) picks.push({ text: SCRIPTS.short })
  }
  return picks
}

/** The single script for one request; the newest marker wins. */
export function scriptFor(messages) {
  const picks = scripts(messages)
  return picks.at(-1) ?? { text: SCRIPTS.short }
}

/**
 * Every user message text, oldest first. Runtime-context reminders arrive as
 * user messages after the real prompt, so a marker search must look through
 * all of them instead of trusting the last one.
 */
function userTexts(messages) {
  if (!Array.isArray(messages)) return []
  const texts = []
  for (const message of messages) {
    if (message?.role !== 'user') continue
    texts.push((message.content ?? [])
      .filter(block => block?.type === 'text')
      .map(block => block.text)
      .join('\n'))
  }
  return texts
}

/** Text of the newest user message; tool-result turns return an empty string. */
function lastUserText(messages) {
  if (!Array.isArray(messages)) return ''
  for (let index = messages.length - 1; index >= 0; index -= 1) {
    const message = messages[index]
    if (message?.role === 'tool') return ''
    if (message?.role !== 'user') continue
    return (message.content ?? [])
      .filter(block => block?.type === 'text')
      .map(block => block.text)
      .join('\n')
  }
  return ''
}

/** Whether the newest message is a tool result, i.e. the tool already ran. */
function afterToolResult(messages) {
  return Array.isArray(messages) && messages.at(-1)?.role === 'tool'
}

/** One scripted model route. */
export class MockAdapter {
  /** Describe the provider route. */
  providerInfo(provider) {
    return { id: provider, name: 'Mock model (scripted)' }
  }

  /** No route-specific retry policy: the mock never fails on transport. */
  providerRetryPolicy() {
    return undefined
  }

  /** No image pricing: the mock speaks text only. */
  imageRequestPricing() {
    return undefined
  }

  /** Keep request images at their normalized size. */
  imageRequestTarget(_provider, _model, image) {
    return { width: image.width, height: image.height, maxImageBytes: image.bytes, imageTargetBytes: image.bytes }
  }

  /** Advertise the single model so catalog-driven pickers can select it. */
  async listModels(provider) {
    // The catalog rejects metadata whose provider does not name the route.
    return [{ provider, id: MODEL, name: 'Mock Echo' }]
  }

  /** Exact-route metadata; the mock has no context or pricing declarations. */
  async resolveModel(provider, model) {
    return { provider, id: model, name: 'Mock Echo' }
  }

  /** Bind this generation's metadata and dispatch. */
  async prepareCall(provider, model) {
    return { model: await this.resolveModel(provider, model), stream: options => this.stream(options) }
  }

  /** Stream one scripted answer. */
  async *stream(options) {
    const done = afterToolResult(options.messages)
    const script = done ? { text: 'Готово.' } : scriptFor(options.messages)
    const slow = script.slow === true
    let index = 0

    // Hold the running state open long enough for a browser to render it, so
    // the overlay's finish flash has a real transition to observe.
    if (slow) await new Promise(resolve => setTimeout(resolve, 700))
    yield { type: 'block-start', index, blockType: 'text' }
    yield { type: 'text-delta', index, text: script.text }
    yield { type: 'block-end', index, block: { type: 'text', text: script.text } }
    if (slow) await new Promise(resolve => setTimeout(resolve, 700))

    if (script.tool !== undefined) {
      index += 1
      const id = `mock-call-${options.sessionId ?? 'local'}`
      const args = JSON.stringify(script.tool.arguments)
      yield { type: 'block-start', index, blockType: 'tool-call' }
      yield { type: 'tool-call-delta', index, id, name: script.tool.name, argumentsDelta: args }
      yield { type: 'block-end', index, block: { type: 'tool-call', id, name: script.tool.name, arguments: args } }
    }

    yield { type: 'usage', usage: { inputTokens: 1, outputTokens: 1 } }
    yield { type: 'finish', reason: { kind: script.tool === undefined ? 'stop' : 'tool-calls' } }
  }
}

/** Cordis plugin name. */
export const name = 'mock-llm'

/** The mock needs the `llm` service before it can register. */
export const inject = ['llm']

/**
 * Register the mock route.
 * @param ctx - plugin context.
 */
export function apply(ctx) {
  ctx.llm.registerAdapter([PROVIDER], createAdapter())
}

/** Create the scripted adapter the plugin registers. */
export function createAdapter() {
  return new MockAdapter()
}
