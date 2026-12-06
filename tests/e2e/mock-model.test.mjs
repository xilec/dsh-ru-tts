/**
 * The scripted provider turns every assistant reply into a fixture, so these
 * tests assert the pipeline without a network model, an API key or a quota.
 */

import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { Harness } from './harness.mjs'
import { MODEL, PROVIDER, SAY_TOOL_TEXT, SCRIPTS, createAdapter, scriptFor } from './mock-llm/index.mjs'

describe('scripted model provider', { concurrency: false }, () => {
  it('selects the newest marker across user messages', () => {
    const messages = [
      { role: 'user', content: [{ type: 'text', text: '[[rich]] расскажи' }] },
      { role: 'user', content: [{ type: 'text', text: '<system-reminder>context</system-reminder>' }] },
    ]
    assert.equal(scriptFor(messages).text, SCRIPTS.rich)
    assert.equal(scriptFor([{ role: 'user', content: [{ type: 'text', text: 'no marker' }] }]).text, SCRIPTS.short)
    assert.deepEqual(scriptFor([{ role: 'user', content: [{ type: 'text', text: '[[say]] старт' }] }]).tool, {
      name: 'ru-tts-say',
      arguments: { text: SAY_TOOL_TEXT },
    })
  })

  it('advertises catalog metadata the model picker accepts', async () => {
    // The GUI catalog rejects a model whose `provider` does not name the route.
    const models = await createAdapter().listModels(PROVIDER)
    assert.deepEqual(models, [{ provider: PROVIDER, id: MODEL, name: 'Mock Echo' }])
  })

  it('answers a headless turn with the scripted short phrase', async () => {
    const harness = new Harness({ profile: 'mock-short' })
    try {
      const run = await harness.headless('[[short]] поздоровайся')
      assert.equal(run.code, 0, run.stderr)
      assert.equal(run.text, SCRIPTS.short)
    } finally {
      await harness.dispose()
    }
  })

  it('answers a headless turn with the full Markdown reply', async () => {
    const harness = new Harness({ profile: 'mock-rich' })
    try {
      const run = await harness.headless('[[rich]] покажи форматирование')
      assert.equal(run.code, 0, run.stderr)
      assert.equal(run.text, SCRIPTS.rich)
      assert.match(run.text, /```ts/)
      assert.match(run.text, /!\[схема\]\(https:\/\//)
    } finally {
      await harness.dispose()
    }
  })
})
