/**
 * Browser end-to-end: the speak button, the player and the settings card
 * driven through a real headless Chromium. Skipped unless both
 * the engine and a browser are installed.
 */

import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'

import { Browser, BROWSER_SKIP, hasBrowser } from './browser.mjs'
import { ENGINE_SKIP, Harness, WEB_BUNDLES, hasEngine } from './harness.mjs'

const SKIP = hasEngine()
  ? (hasBrowser() ? false : BROWSER_SKIP)
  : ENGINE_SKIP

/**
 * Open the app in a fresh page and dismiss the preview notice.
 * @param browser - running browser.
 * @param client - authenticated web client of the harness profile.
 * @returns the loaded page.
 */
async function openApp(browser, client) {
  const page = await browser.newPage(`${client.url('/')}?token=${client.token}`)
  await page.waitFor(`[...document.querySelectorAll('button')].some(b => b.textContent.trim() === 'Continue')`, 60_000)
  await page.clickButton('Continue')
  // The notice is a modal: until it is gone its backdrop swallows the click
  // that is meant to focus the composer.
  await page.waitFor(`document.querySelector('[role=dialog]') === null`, 60_000)
  await page.waitFor(`document.querySelector('[contenteditable="true"]') !== null`, 60_000)
  return page
}

/**
 * Open one card expander by its summary text.
 * @param page - loaded browser page.
 * @param label - expander summary text.
 */
async function openExpander(page, label) {
  const clicked = await page.evaluate(`(() => {
    const summary = [...document.querySelectorAll('summary')]
      .find(node => (node.textContent ?? '').trim() === ${JSON.stringify(label)})
    if (summary === undefined) return false
    summary.click()
    return true
  })()`)
  assert.equal(clicked, true, `no expander labelled ${label}`)
}

describe('browser end-to-end', { concurrency: false, skip: SKIP }, () => {
  it('the speak button streams audio and opens the player', async () => {
    const harness = new Harness({ profile: 'gui-speak', bundles: WEB_BUNDLES, install: true })
    const client = await harness.web()
    const browser = await Browser.launch()
    assert.ok(browser !== null)
    let page = null
    try {
      page = await openApp(browser, client)
      await page.type('[contenteditable="true"]', '[[short]] проверка озвучки')
      await page.clickButton('Send message')
      await page.waitFor(`document.querySelector('.ru-tts-root') !== null && document.querySelector('.ru-tts-startAction') !== null`, 90_000)
      const placement = await page.evaluate(`(() => {
        const start = document.querySelector('.ru-tts-startAction')
        const row = start.closest('[data-chat-flow-kind="turn-process"]')
        const label = row?.querySelector('button span[class*="_label"]')?.getBoundingClientRect()
        return {
          inRow: row !== null,
          rowText: row?.textContent ?? '',
          afterLabel: label !== undefined && start.getBoundingClientRect().left >= label.right - 1,
          alignY: label === undefined ? null : Math.round((start.getBoundingClientRect().top + start.getBoundingClientRect().height / 2 - (label.top + label.height / 2)) * 10) / 10,
          disabled: start.disabled,
        }
      })()`)
      assert.equal(placement.inRow, true, 'the compact icon must sit on the completion row')
      assert.match(placement.rowText, /Completed/, 'the row must carry the completion label')
      assert.equal(placement.afterLabel, true, 'the icon must follow the completion label')
      assert.ok(Math.abs(placement.alignY) <= 1, `the icon must share the label's vertical center (delta ${placement.alignY}px)`)
      assert.equal(placement.disabled, false, 'the completed answer must enable its header icon')
      await page.evaluate(`(() => {
        window.__ruTtsBodies = []
        const original = window.fetch
        window.fetch = async (...args) => {
          const url = String(args[0])
          if (url.includes('/api/ru-tts/stream-opus')) {
            window.__ruTtsBodies.push(JSON.parse(String(args[1].body)))
          }
          return original.apply(window, args)
        }
      })()`)
      await page.click('.ru-tts-startAction')
      await page.waitFor(
        `document.querySelector('.ru-tts-dock') !== null || document.querySelector('.ru-tts-failure') !== null`,
        120_000,
      )
      const failure = await page.evaluate(
        `document.querySelector('.ru-tts-failure')?.textContent ?? null`,
      )
      assert.equal(failure, null, `the speak entry reported ${failure}`)
      await page.waitFor('window.__ruTtsBodies.length > 0', 30_000)
      const speechBody = await page.evaluate(`window.__ruTtsBodies[0] ?? null`)
      assert.equal(speechBody?.model, 'mock-echo', `the speak request must carry the answer model: ${JSON.stringify(speechBody)} urls=${await page.evaluate('JSON.stringify(window.__ruTtsUrls)')}`)

      // The dock matches the composer card width and sits above it.
      await page.waitFor(`/\\d+:\\d\\d \\/ 0:0[1-9]/.test(document.querySelector('.ru-tts-dock')?.textContent ?? '')`, 120_000)
      const geometry = await page.evaluate(`(() => {
        const dock = document.querySelector('.ru-tts-dock').getBoundingClientRect()
        const input = document.querySelector('[contenteditable="true"]')
        const composerEl = input.closest('[class*="card"]') ?? input.closest('form') ?? input
        const composer = composerEl.getBoundingClientRect()
        const band = document.querySelector('.ru-tts-track').getBoundingClientRect()
        return { dock: { top: dock.top, bottom: dock.bottom, left: dock.left, width: dock.width },
          composer: { top: composer.top, left: composer.left, width: composer.width },
          bandWidth: band.width }
      })()`)
      assert.ok(geometry.dock.bottom <= geometry.composer.top, JSON.stringify(geometry))
      assert.ok(Math.abs(geometry.dock.width - geometry.composer.width) <= 1, JSON.stringify(geometry))
      assert.ok(Math.abs(geometry.dock.left - geometry.composer.left) <= 1, JSON.stringify(geometry))
      assert.ok(geometry.bandWidth > 0, JSON.stringify(geometry))

      await page.click('[aria-label="Mute"]')
      assert.equal(
        await page.evaluate(`document.querySelector('.ru-tts-dock [aria-label="Unmute"]')?.getAttribute('aria-pressed')`),
        'true',
      )
      assert.equal(await page.evaluate(`document.querySelector('.ru-tts-dock') !== null`), true)
      assert.equal(await page.evaluate(`document.querySelector('.ru-tts-inline') === null`), true)
      assert.equal(await page.evaluate(`document.querySelector('[aria-label="Unpin player"]') === null`), true)

      await page.screenshot(join(process.cwd(), 'tmp', 'gui-speak.png'))
      await page.click('[aria-label="Close player"]')
      await page.waitFor(`document.querySelector('.ru-tts-dock') === null`, 5_000)
    } finally {
      if (page !== null) page.close()
      if (browser !== null) await browser.close()
      await client.stop()
      await harness.dispose()
    }
  })

  it('the plugin detail page renders the configuration card', async () => {
    const harness = new Harness({ profile: 'gui-card', bundles: WEB_BUNDLES, install: true })
    const client = await harness.web()
    const browser = await Browser.launch()
    assert.ok(browser !== null)
    let page = null
    try {
      page = await openApp(browser, client)
      await page.clickButton('Plugins')
      await page.waitFor(`document.body.innerText.includes('Local Russian TTS')`, 60_000)
      await page.clickButton('View Local Russian TTS')
      await page.waitFor(`document.body.innerText.includes('Model bundle')`, 60_000)
      const text = await page.text()
      assert.match(text, /Model bundle/)
      assert.match(text, /Download model bundle|Bundle installed|No bundle installed/)
      assert.match(text, /Engine settings/)
      assert.match(text, /Neural accentuation/)
      // The bundle is the first thing to install, so it renders before the
      // engine and reading expanders.
      const order = await page.evaluate(`(() => {
        const bundle = document.querySelector('section.ru-tts-bundle')
        const expanders = [...document.querySelectorAll('details.ru-tts-expander')]
        if (bundle === null || expanders.length === 0) return null
        return expanders.every(node => (bundle.compareDocumentPosition(node) & 4) !== 0)
      })()`)
      assert.equal(order, true, 'the Model bundle section must precede every expander')
      // A cold engine with a complete bundle on disk is not an error state.
      assert.match(text, /loads the model on the first synthesis/)
      assert.match(text, /Model voice map/)
      assert.match(text, /Pronunciation dictionary/)
      assert.match(text, /Sample phrase/)
      assert.match(text, /Play sample/)
      assert.doesNotMatch(text, /Reading playback/)
      // Engine fields stay collapsed until the operator opens them.
      assert.doesNotMatch(text, /Sidecar binary/)
      assert.equal(
        await page.evaluate(`document.querySelector('.ru-tts-auditionInput')?.value ?? null`),
        'Привет! Это проверка локального синтеза речи.',
      )

      // The accentuation switch sits next to the bundle download action.
      assert.match(text, /Without NN/)
      assert.match(text, /Reduced \(int8\)/)
      assert.match(text, /Full \(fp32\)/)
      await openExpander(page, 'Engine settings')
      assert.match(await page.text(), /Bundle source/)
      await openExpander(page, 'Model voice map')
      assert.match(await page.text(), /Reading playback/)

      // The Add model field searches the Host's real model catalog rather
      // than asking for an id from memory.
      await page.waitFor(`document.querySelector('#ru-tts-model-new') !== null`, 30_000)
      await page.click('#ru-tts-model-new')
      await page.waitFor(
        `[...document.querySelectorAll('[role="option"]')].some(node => (node.textContent ?? '').includes('mock-echo'))`,
        60_000,
      )
      assert.match(
        await page.evaluate(`[...document.querySelectorAll('[role="option"]')].map(node => node.textContent ?? '').join(' ')`),
        /mock-echo/,
      )
      await page.evaluate(`document.querySelector('#ru-tts-model-new').blur()`)

      // The dictionary rows are compact, follow the add form, and remove with
      // the cross button.
      await openExpander(page, 'Pronunciation dictionary')
      await page.type('.ru-tts-dictionaryForm > .ru-tts-readingField:nth-child(1) input', 'замок')
      await page.type('.ru-tts-dictionaryForm > .ru-tts-readingField:nth-child(2) input', 'зам+ок')
      await page.clickButton('Add entry')
      const rowText = await page.evaluate(`document.querySelector('.ru-tts-dictionaryRow')?.textContent ?? ''`)
      assert.match(rowText, /замок/)
      assert.match(rowText, /зам\+ок/)
      assert.doesNotMatch(rowText, /→/)
      await page.click('[aria-label="Remove: замок"]')
      await page.waitFor(`document.querySelectorAll('.ru-tts-dictionaryRow').length === 0`, 10_000)

      const voice = await page.evaluate(`(() => {
        const select = document.querySelector('#ru-tts-voice')
        return { tag: select?.tagName ?? null, first: select?.options[0]?.value ?? null }
      })()`)
      assert.deepEqual(voice, { tag: 'SELECT', first: '' })
      let chosenVoice = ''
      if (process.env.DSH_RU_TTS_SERVICE !== undefined && process.env.TERATTS_BUNDLE !== undefined) {
        await page.waitFor(`document.querySelectorAll('#ru-tts-voice option').length > 1`, 120_000)
        chosenVoice = await page.evaluate(`(() => {
          const select = document.querySelector('#ru-tts-voice')
          const option = [...select.options].find(node => node.value !== '')
          select.value = option.value
          select.dispatchEvent(new Event('change', { bubbles: true }))
          return option.value
        })()`)
        assert.notEqual(chosenVoice, '')
      }
      const selected = await page.evaluate(`(() => {
        const group = label => [...document.querySelectorAll('[role="radiogroup"]')]
          .find(node => node.getAttribute('aria-labelledby')?.startsWith(label))
        const checked = node => node === undefined ? null : node.querySelector('[aria-checked="true"]')?.textContent ?? null
        return { code: checked(group('ru-tts-code-block')), english: checked(group('ru-tts-english-reading')), table: checked(group('ru-tts-table-mode')) }
      })()`)
      assert.deepEqual(selected, { code: 'Briefly', english: 'Auto', table: 'Announce' })
      await page.clickButton('Read fully')
      assert.equal(
        await page.evaluate(`[...document.querySelectorAll('[role="radio"]')].find(node => node.textContent === 'Read fully')?.getAttribute('aria-checked')`),
        'true',
      )
      await page.clickButton('Save')
      await page.waitFor(
        `[...document.querySelectorAll('button')].find(node => node.textContent.trim() === 'Save')?.disabled === true`,
        30_000,
      )
      if (chosenVoice !== '') {
        assert.match(
          readFileSync(join(harness.profileDir, 'cordis.patch.yml'), 'utf8'),
          new RegExp(`"voice":"${chosenVoice}"`),
        )
      }
      // Leave the card and open it again: the saved value must survive the
      // remount, not just the local form state.
      assert.match(
        readFileSync(join(harness.profileDir, 'cordis.patch.yml'), 'utf8'),
        /"codeBlockMode":"full"/,
      )
      await page.clickButton('Plugins')
      await page.waitFor(`document.body.innerText.includes('Local Russian TTS')`, 30_000)
      await page.waitFor(`document.body.innerText.includes('Reading')`, 60_000)
      await openExpander(page, 'Model voice map')
      await page.waitFor(`document.querySelector('#ru-tts-model-entry') !== null`, 30_000)
      // Every control in the model row shares one height and one baseline:
      // the entry select, the search input and both action buttons.
      const modelRow = await page.evaluate(`(() => {
        const byText = label => [...document.querySelectorAll('button')].find(node => node.textContent.trim() === label)
        const measured = el => {
          const box = el?.getBoundingClientRect()
          return box ? { top: Math.round(box.top), bottom: Math.round(box.bottom), height: Math.round(box.height) } : null
        }
        return {
          select: measured(document.querySelector('#ru-tts-model-entry')),
          input: measured(document.querySelector('#ru-tts-model-new')),
          add: measured(byText('Add')),
          remove: measured(byText('Remove model')),
        }
      })()`)
      const controls = Object.values(modelRow)
      assert.ok(controls.every(control => control !== null), 'the model row controls must render')
      const heights = controls.map(control => control.height)
      const bottoms = controls.map(control => control.bottom)
      assert.ok(
        Math.max(...heights) - Math.min(...heights) <= 1,
        `the model row controls must share one height (got ${JSON.stringify(heights)})`,
      )
      assert.ok(
        Math.max(...bottoms) - Math.min(...bottoms) <= 1,
        `the model row controls must share one baseline (got ${JSON.stringify(bottoms)})`,
      )
      assert.equal(
        await page.evaluate(`[...document.querySelectorAll('[role="radio"]')].find(node => node.textContent === 'Read fully')?.getAttribute('aria-checked')`),
        'true',
      )
      if (chosenVoice !== '') {
        assert.equal(
          await page.evaluate(`document.querySelector('#ru-tts-voice')?.value ?? null`),
          chosenVoice,
        )
      }
      // The audition is the card's own player: it must inherit the shared
      // speed and volume, not just the voice. The Host call is stubbed so the
      // assertion does not pay for a second synthesis.
      const audition = await page.evaluate(`(async () => {
        window.__auditionAudios = []
        window.__auditionRequests = []
        window.Audio = class {
          constructor() {
            this.volume = 1
            this.defaultPlaybackRate = 1
            this.playbackRate = 1
            window.__auditionAudios.push(this)
          }
          play() { return Promise.resolve() }
          pause() {}
        }
        const originalFetch = window.fetch
        window.fetch = async (...args) => {
          const url = String(args[0])
          if (url.includes('/api/ru-tts/synthesize')) {
            window.__auditionRequests.push(JSON.parse(String(args[1].body)))
            return new Response(new Blob([new Uint8Array([0])]), { status: 200 })
          }
          return originalFetch.apply(window, args)
        }
        const setValue = (selector, value) => {
          const input = document.querySelector(selector)
          const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set
          setter.call(input, value)
          input.dispatchEvent(new Event('input', { bubbles: true }))
        }
        setValue('#ru-tts-playback-rate', '1.5')
        setValue('#ru-tts-playback-volume', '0.4')
        const button = [...document.querySelectorAll('button')].find(node => node.textContent.trim() === 'Play sample')
        if (button === undefined) return null
        button.click()
        const deadline = Date.now() + 10_000
        while (window.__auditionAudios.length === 0 && Date.now() < deadline) {
          await new Promise(resolve => setTimeout(resolve, 50))
        }
        const audio = window.__auditionAudios[0]
        return audio === undefined
          ? null
          : {
              rate: audio.playbackRate,
              defaultRate: audio.defaultPlaybackRate,
              volume: audio.volume,
              request: window.__auditionRequests[0] ?? null,
            }
      })()`)
      assert.deepEqual(
        { rate: audition?.rate, defaultRate: audition?.defaultRate, volume: audition?.volume },
        { rate: 1.5, defaultRate: 1.5, volume: 0.4 },
      )
      assert.equal(audition?.request?.voice, chosenVoice, 'the audition must speak the saved voice of its entry')
      assert.match(audition?.request?.text ?? '', /Привет!/)
      await page.evaluate(`document.querySelector('#ru-tts-voice')?.scrollIntoView({ block: 'center' })`)
      await page.screenshot(join(process.cwd(), 'tmp', 'gui-card.png'))
    } finally {
      if (page !== null) page.close()
      if (browser !== null) await browser.close()
      await client.stop()
      await harness.dispose()
    }
  })
})
