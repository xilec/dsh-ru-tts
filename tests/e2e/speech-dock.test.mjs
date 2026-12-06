/**
 * Browser end-to-end: the session speech dock driven through headless Chromium.
 *
 * One case sends two answers, starts the first take, pauses it, then walks the
 * queue forward and back, checks the buffer band and the input-card geometry,
 * jumps to the speaking answer, and closes the dock. Skipped unless both the
 * engine and a browser exist.
 */

import assert from 'node:assert/strict'
import { join } from 'node:path'
import { describe, it } from 'node:test'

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
  await page.waitFor(`document.querySelector('[role=dialog]') === null`, 60_000)
  await page.waitFor(`document.querySelector('[contenteditable="true"]') !== null`, 60_000)
  return page
}

describe('speech dock end-to-end', { concurrency: false, skip: SKIP }, () => {
  it('keeps one dock across answers, seeks and re-pins', async () => {
    const harness = new Harness({ profile: 'e2e-speech-dock', bundles: WEB_BUNDLES, install: true })
    const client = await harness.web()
    const browser = await Browser.launch()
    assert.ok(browser !== null)
    let page = null
    try {
      page = await openApp(browser, client)
      for (const text of ['[[long]] первый ответ для очереди', '[[long]] второй ответ для очереди']) {
        await page.type('[contenteditable="true"]', text)
        await page.clickButton('Send message')
        await page.waitFor(`document.querySelectorAll('.ru-tts-root').length >= ${text.includes('первый') ? 1 : 2}`, 120_000)
      }
      await page.waitFor(`document.querySelectorAll('.ru-tts-root').length === 2`, 120_000)

      // The first answer opens the dock before audio exists; the buffer band
      // fills as encoded frames arrive.
      await page.click('.ru-tts-root')
      await page.waitFor(`document.querySelector('.ru-tts-dock') !== null`, 30_000)
      await page.waitFor(`/Answer 1 of 2/.test(document.querySelector('.ru-tts-dock')?.textContent ?? '')`, 10_000)
      await page.waitFor(`Number(document.querySelector('.ru-tts-dock')?.dataset.ruTtsBuffered) > 0.5`, 120_000)
      assert.match(
        await page.evaluate(`document.querySelector('.ru-tts-dock')?.textContent ?? ''`),
        /\d+:\d\d \/ \d+:\d\d/,
      )
      // A decoder that never advances would still satisfy a duration check.
      await page.waitFor(`Number(document.querySelector('.ru-tts-dock')?.dataset.ruTtsCurrent) > 0`, 30_000)
      assert.equal(
        await page.evaluate(`document.querySelector('.ru-tts-dock')?.dataset.ruTtsStatus`),
        'playing',
      )
      const geometry = await page.evaluate(`(() => {
        const dock = document.querySelector('.ru-tts-dock').getBoundingClientRect()
        const composer = (document.querySelector('[contenteditable="true"]').closest('form') ?? document.querySelector('[contenteditable="true"]')).getBoundingClientRect()
        const band = document.querySelector('.ru-tts-dock .ru-tts-track').getBoundingClientRect()
        return { dockBottom: dock.bottom, composerTop: composer.top, width: dock.width, composerWidth: composer.width, band: band.width }
      })()`)
      assert.ok(geometry.dockBottom <= geometry.composerTop, JSON.stringify(geometry))
      assert.ok(geometry.width >= geometry.composerWidth - 1, JSON.stringify(geometry))
      assert.ok(geometry.band > 0, JSON.stringify(geometry))

      // The buffering spinner owns a fixed slot immediately before the
      // previous-answer control; its appearance must not move the transport.
      const bufferingSlot = await page.evaluate(`(() => {
        const slot = document.querySelector('.ru-tts-dockActions .ru-tts-dockBuffering')
        const previous = document.querySelector('.ru-tts-dock [aria-label="Previous answer"]')
        if (slot === null || previous === null) return null
        const s = slot.getBoundingClientRect()
        const p = previous.getBoundingClientRect()
        return {
          width: Math.round(s.width),
          right: Math.round(s.right),
          previousLeft: Math.round(p.left),
          before: (slot.compareDocumentPosition(previous) & 4) !== 0,
        }
      })()`)
      assert.deepEqual(
        { width: bufferingSlot?.width, before: bufferingSlot?.before },
        { width: 16, before: true },
        `the buffering slot must be a fixed 16px control before Previous: ${JSON.stringify(bufferingSlot)}`,
      )
      assert.ok(
        bufferingSlot.right <= bufferingSlot.previousLeft + 1,
        `the buffering slot must not overlap Previous: ${JSON.stringify(bufferingSlot)}`,
      )
      assert.equal(
        await page.evaluate(`document.querySelector('.ru-tts-dock')?.dataset.ruTtsStatus === 'error'`),
        false,
      )

      // Pause before the short take auto-advances, then exercise the transport.
      await page.click('.ru-tts-dock [aria-label="Pause"]')
      await page.evaluate(`(() => {
        const input = document.querySelector('.ru-tts-dock .ru-tts-rate')
        const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set
        setter.call(input, '1.5')
        input.dispatchEvent(new Event('input', { bubbles: true }))
      })()`)
      await page.waitFor(`document.querySelector('.ru-tts-dock .ru-tts-rate')?.value === '1.5'`, 5_000)
      assert.equal(await page.evaluate(`localStorage.getItem('ru-tts.rate')`), '1.5')

      await page.evaluate(`document.querySelector('.ru-tts-dock .ru-tts-track').focus()`)
      await page.evaluate(`document.querySelector('.ru-tts-dock .ru-tts-track').dispatchEvent(new KeyboardEvent('keydown', { key: 'Home', bubbles: true }))`)
      await page.waitFor(`(document.querySelector('.ru-tts-dock .ru-tts-time')?.textContent ?? '').startsWith('0:00')`, 5_000)

      // Forward and back through the queue without unpinning.
      await page.click('.ru-tts-dock [aria-label="Next answer"]')
      await page.waitFor(`/Answer 2 of 2/.test(document.querySelector('.ru-tts-dock')?.textContent ?? '')`, 30_000)
      try {
        await page.waitFor(`Number(document.querySelector('.ru-tts-dock')?.dataset.ruTtsDuration) > 0`, 120_000)
      } catch (error) {
        console.log('AFTER-NEXT', await page.evaluate(`JSON.stringify(document.querySelector('.ru-tts-dock').dataset)`))
        await page.screenshot(join(process.cwd(), 'tmp', 'e2e-speech-dock-failed.png'))
        throw error
      }
      await page.click('.ru-tts-dock [aria-label="Previous answer"]')
      await page.waitFor(`/Answer 1 of 2/.test(document.querySelector('.ru-tts-dock')?.textContent ?? '')`, 30_000)
      // A short viewport reproduces the tooltip feedback loop: the control's
      // hint must float above the composer without moving the dock.
      await page.connection.send('Emulation.setDeviceMetricsOverride', {
        width: 768, height: 603, deviceScaleFactor: 1, mobile: false,
      })
      await page.connection.send('Emulation.setEmulatedMedia', {
        features: [{ name: 'any-hover', value: 'hover' }],
      })
      await page.hover('.ru-tts-dock [aria-label="Jump to answer"]')
      await page.waitFor(
        `document.querySelector('[role="tooltip"]')?.textContent === 'Jump to answer'`,
        5_000,
      )
      const tops = []
      for (let sample = 0; sample < 5; sample += 1) {
        await new Promise(resolve => setTimeout(resolve, 100))
        tops.push(await page.evaluate(`document.querySelector('.ru-tts-dock').getBoundingClientRect().top`))
      }
      assert.ok(Math.max(...tops) - Math.min(...tops) <= 1, `dock oscillated: ${tops.join(', ')}`)

      await page.click('.ru-tts-dock [aria-label="Jump to answer"]')
      await page.waitFor(`document.querySelector('.ru-tts-jumpTarget') !== null`, 5_000)

      // The dock is the only player surface: no inline transport, no pin toggle.
      assert.equal(await page.evaluate(`document.querySelector('.ru-tts-inline') === null`), true)
      assert.equal(await page.evaluate(`document.querySelector('[aria-label="Unpin player"]') === null`), true)
      assert.equal(await page.evaluate(`document.querySelector('.ru-tts-dock') !== null`), true)
      // A pause that races the play request must not surface as a playback error.
      assert.equal(
        await page.evaluate(`document.querySelector('.ru-tts-dock')?.dataset.ruTtsStatus === 'error'`),
        false,
      )
      await page.screenshot(join(process.cwd(), 'tmp', 'e2e-speech-dock.png'))
      await page.click('[aria-label="Close player"]')
      await page.waitFor(`document.querySelector('.ru-tts-dock') === null`, 5_000)
    } finally {
      if (page !== null) page.close()
      if (browser !== null) await browser.close()
      await client.stop()
      await harness.dispose()
    }
  })
})
