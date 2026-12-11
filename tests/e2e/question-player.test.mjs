/**
 * Browser end-to-end of the player while a composer takeover is open.
 *
 * A pending `ask_user_question` call replaces the composer card with the
 * question panel. The composer chain keeps the replaced fallback mounted but
 * hidden, so a dock that stays in its own slot cannot be seen: playback has to
 * move the one player surface into the visible composer seat and put it back
 * when the question panel closes. Needs a browser, not the engine: the
 * synthesis request is stubbed.
 */

import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { join } from 'node:path'

import { Browser, BROWSER_SKIP, hasBrowser } from './browser.mjs'
import { Harness, WEB_BUNDLES, openApp } from './harness.mjs'
import { ASK_QUESTIONS, SCRIPTS } from './mock-llm/index.mjs'

const SKIP = hasBrowser() ? false : BROWSER_SKIP

/** Capture synthesis request bodies and fail the take instead of synthesizing. */
const STUB_FETCH = `(() => {
  window.__ruTtsBodies = []
  const original = window.fetch
  window.fetch = async (...args) => {
    const url = String(args[0])
    if (url.includes('/api/ru-tts/stream-opus')) {
      window.__ruTtsBodies.push(JSON.parse(String(args[1]?.body ?? '{}')))
      return new Response(JSON.stringify({ error: { code: 'engine-failed', message: 'stub' } }), {
        status: 500, headers: { 'content-type': 'application/json' },
      })
    }
    return original.apply(window, args)
  }
})()`

/** The question card's close action; its label depends on the pending dismissal. */
const DISMISS_CONTROL = '[data-question-key] header > div:last-child > button:last-child'

/**
 * Ask a question and start reading the answer above the pending panel.
 * @param page - loaded browser page.
 */
async function startTakeDuringQuestion(page) {
  await page.type('[contenteditable="true"]', '[[ask]] проверка вопроса')
  await page.clickButton('Send message')

  // The question panel elects the composer chain and hides its fallback,
  // which owns the slot the dock normally renders in.
  await page.waitFor(`document.querySelector('[data-question-key]') !== null`, 90_000)
  await page.waitFor(
    `getComputedStyle(document.querySelector('[data-chain-overlay-fallback]')).display === 'none'`,
    10_000,
  )
  assert.ok(
    (await page.evaluate(`(document.querySelector('[data-question-key]')?.innerText ?? '')`))
      .includes(ASK_QUESTIONS[0].question),
    'the question panel must show the asked question',
  )

  // The answer above the panel still offers its speak button.
  await page.waitFor(`document.querySelector('.ru-tts-answerOverlay .ru-tts-button') !== null`, 60_000)
  await page.evaluate(STUB_FETCH)
  await pressClearOfComposer(page, '.ru-tts-answerOverlay .ru-tts-button')
  await page.waitFor(`window.__ruTtsBodies.length > 0`, 30_000)
  assert.equal(
    (await page.evaluate(`window.__ruTtsBodies[0]`))?.text,
    SCRIPTS.ask,
    'the button must speak the answer the question interrupts',
  )
}

/**
 * Press one element after bringing it to the top of the transcript, clear of
 * the sticky composer seat that holds the question panel.
 * @param page - loaded browser page.
 * @param selector - CSS selector of the control.
 */
async function pressClearOfComposer(page, selector) {
  const box = await page.evaluate(`(() => {
    const element = document.querySelector(${JSON.stringify(selector)})
    if (element === null) return null
    element.scrollIntoView({ block: 'start' })
    const rect = element.getBoundingClientRect()
    const x = rect.x + rect.width / 2
    const y = rect.y + rect.height / 2
    const hit = document.elementFromPoint(x, y)
    return { x, y, reachable: hit !== null && (hit === element || element.contains(hit)) }
  })()`)
  assert.notEqual(box, null, `no element matches ${selector}`)
  assert.equal(box.reachable, true, `${selector} is covered at its center`)
  for (const type of ['mousePressed', 'mouseReleased']) {
    await page.connection.send('Input.dispatchMouseEvent', {
      type, x: box.x, y: box.y, button: 'left', clickCount: 1,
    })
  }
}

/** Dismiss the pending question panel and wait until the composer returns. */
async function dismissQuestionPanel(page) {
  assert.match(
    await page.evaluate(
      `document.querySelector(${JSON.stringify(DISMISS_CONTROL)})?.getAttribute('aria-label') ?? ''`,
    ),
    /close|dismiss/i,
    'the last header action must be the close control',
  )
  await pressClearOfComposer(page, DISMISS_CONTROL)
  await page.waitFor(`document.querySelector('[data-question-key]') === null`, 10_000)
}
describe('speech dock during a composer takeover', { concurrency: false, skip: SKIP }, () => {
  it('keeps the player visible while the question panel replaces the composer', async () => {
    const harness = new Harness({ profile: 'question-dock', bundles: WEB_BUNDLES, install: true })
    const client = await harness.web()
    const browser = await Browser.launch()
    assert.ok(browser !== null)
    let page = null
    try {
      page = await openApp(browser, client)
      await startTakeDuringQuestion(page)

      // The take opens the one player surface in the visible composer seat,
      // above the question panel, instead of inside the hidden fallback.
      await page.waitFor(`(() => {
        const dock = document.querySelector('.ru-tts-dock')
        return dock !== null && dock.getClientRects().length > 0
      })()`, 30_000)
      const layout = await page.evaluate(`(() => {
        const dock = document.querySelector('.ru-tts-dock')
        const frame = document.querySelector('[data-question-key]')
        const bounds = dock.getBoundingClientRect()
        const frameBounds = frame.getBoundingClientRect()
        const hit = document.elementFromPoint(
          bounds.left + bounds.width / 2, bounds.top + bounds.height / 2,
        )
        return {
          inSeat: dock.closest('[data-composer-seat]') !== null,
          inHiddenFallback: dock.closest('[data-chain-overlay-fallback]') !== null,
          hitInside: hit !== null && dock.contains(hit),
          dock: {
            top: Math.round(bounds.top), bottom: Math.round(bounds.bottom),
            left: Math.round(bounds.left), width: Math.round(bounds.width),
          },
          frameTop: Math.round(frameBounds.top),
          frameHeight: Math.round(frameBounds.height),
          viewportBottom: window.innerHeight,
        }
      })()`)
      assert.equal(layout.inHiddenFallback, false,
        `the dock must leave the hidden composer fallback: ${JSON.stringify(layout)}`)
      assert.equal(layout.inSeat, true,
        `the dock must render in the composer seat: ${JSON.stringify(layout)}`)
      assert.equal(layout.hitInside, true,
        `the dock must be the top surface at its own center: ${JSON.stringify(layout)}`)
      assert.ok(layout.dock.bottom <= layout.frameTop + 1,
        `the dock must sit above the question panel: ${JSON.stringify(layout)}`)
      assert.ok(layout.dock.top >= 0 && layout.dock.bottom <= layout.viewportBottom,
        `the dock must stay inside the viewport: ${JSON.stringify(layout)}`)
      assert.equal(
        await page.evaluate(`document.querySelectorAll('.ru-tts-dock').length`),
        1,
        'a takeover must not duplicate the player surface',
      )

      // The transport is interactive in the new seat, not just painted.
      await page.click('.ru-tts-dock [aria-label="Mute"]')
      assert.equal(
        await page.evaluate(
          `document.querySelector('.ru-tts-dock [aria-label="Unmute"]')?.getAttribute('aria-pressed')`,
        ),
        'true',
        'the moved dock must accept pointer input',
      )
      await page.screenshot(join(process.cwd(), 'tmp', 'question-player.png'))

      // Closing the panel gives the composer back; the dock returns to its own
      // slot above the input card without closing or losing the take.
      await dismissQuestionPanel(page)
      await page.waitFor(`(() => {
        const dock = document.querySelector('.ru-tts-dock')
        return dock !== null && dock.getClientRects().length > 0
          && dock.closest('[data-chain-overlay-fallback]') !== null
      })()`, 15_000)
      const restored = await page.evaluate(`(() => {
        const dock = document.querySelector('.ru-tts-dock')
        const input = document.querySelector('[contenteditable="true"]')
        const card = input.closest('[class*="card"]') ?? input
        const dockBounds = dock.getBoundingClientRect()
        const cardBounds = card.getBoundingClientRect()
        return {
          dockBottom: Math.round(dockBounds.bottom),
          cardTop: Math.round(cardBounds.top),
          dockWidth: Math.round(dockBounds.width),
          cardWidth: Math.round(cardBounds.width),
        }
      })()`)
      assert.ok(restored.dockBottom <= restored.cardTop, JSON.stringify(restored))
      assert.ok(Math.abs(restored.dockWidth - restored.cardWidth) <= 1, JSON.stringify(restored))
      assert.equal(
        await page.evaluate(`document.querySelector('.ru-tts-dock [aria-label="Unmute"]') !== null`),
        true,
        'the same take must stay open after the panel closes',
      )
      assert.equal(
        await page.evaluate(`document.querySelectorAll('.ru-tts-dock').length`),
        1,
        'exactly one dock must remain after the panel closes',
      )
      assert.equal(
        await page.evaluate(`document.querySelectorAll('.ru-tts-dockHostTakeover').length`),
        0,
        'the seat portal must be removed when the dock returns',
      )
    } finally {
      if (page !== null) page.close()
      if (browser !== null) await browser.close()
      await client.stop()
      await harness.dispose()
    }
  })
  it('removes the floating player when it closes during a question', async () => {
    const harness = new Harness({ profile: 'question-dock-close', bundles: WEB_BUNDLES, install: true })
    const client = await harness.web()
    const browser = await Browser.launch()
    assert.ok(browser !== null)
    let page = null
    try {
      page = await openApp(browser, client)
      await startTakeDuringQuestion(page)
      await page.waitFor(`(() => {
        const dock = document.querySelector('.ru-tts-dock')
        return dock !== null && dock.getClientRects().length > 0
      })()`, 30_000)
      await page.click('.ru-tts-dock [aria-label="Close player"]')
      await page.waitFor(`document.querySelectorAll('.ru-tts-dock').length === 0`, 10_000)
      assert.equal(
        await page.evaluate(`document.querySelectorAll('.ru-tts-dockHost').length`),
        0,
        'closing the player must unmount both slot hosts',
      )
      assert.equal(
        await page.evaluate(`document.querySelector('[data-question-key]') !== null`),
        true,
        'closing the player must not dismiss the question',
      )
      await dismissQuestionPanel(page)
    } finally {
      if (page !== null) page.close()
      if (browser !== null) await browser.close()
      await client.stop()
      await harness.dispose()
    }
  })
  it('moves the open player into the seat when a question arrives', async () => {
    const harness = new Harness({ profile: 'question-dock-arrive', bundles: WEB_BUNDLES, install: true })
    const client = await harness.web()
    const browser = await Browser.launch()
    assert.ok(browser !== null)
    let page = null
    try {
      page = await openApp(browser, client)
      await page.type('[contenteditable="true"]', '[[short]] проверка плеера')
      await page.clickButton('Send message')
      await page.waitFor(`document.querySelector('.ru-tts-answerOverlay .ru-tts-button') !== null`, 60_000)
      await page.evaluate(STUB_FETCH)
      await pressClearOfComposer(page, '.ru-tts-answerOverlay .ru-tts-button')
      await page.waitFor(`(() => {
        const dock = document.querySelector('.ru-tts-dock')
        return dock !== null && dock.getClientRects().length > 0
          && dock.closest('[data-chain-overlay-fallback]') !== null
      })()`, 30_000)
      const before = await page.evaluate(`(() => {
        const dock = document.querySelector('.ru-tts-dock')
        return {
          index: dock.dataset.ruTtsIndex,
          excerpt: dock.querySelector('.ru-tts-dockExcerpt')?.textContent ?? '',
        }
      })()`)

      // A question elects the composer chain while the take is open: the same
      // player must move into the seat, above the panel, without restarting.
      await page.type('[contenteditable="true"]', '[[ask]] проверка при открытом плеере')
      await page.clickButton('Send message')
      await page.waitFor(`document.querySelector('[data-question-key]') !== null`, 90_000)
      await page.waitFor(`(() => {
        const dock = document.querySelector('.ru-tts-dock')
        return dock !== null && dock.getClientRects().length > 0
          && dock.closest('[data-composer-seat]') !== null
          && dock.closest('[data-chain-overlay-fallback]') === null
      })()`, 15_000)
      const after = await page.evaluate(`(() => {
        const dock = document.querySelector('.ru-tts-dock')
        return {
          index: dock.dataset.ruTtsIndex,
          excerpt: dock.querySelector('.ru-tts-dockExcerpt')?.textContent ?? '',
          dockBottom: Math.round(dock.getBoundingClientRect().bottom),
          frameTop: Math.round(document.querySelector('[data-question-key]').getBoundingClientRect().top),
          docks: document.querySelectorAll('.ru-tts-dock').length,
        }
      })()`)
      assert.equal(after.index, before.index, 'the arriving question must not start another take')
      assert.equal(after.excerpt, before.excerpt, 'the take must keep its answer')
      assert.ok(after.dockBottom <= after.frameTop + 1, JSON.stringify(after))
      assert.equal(after.docks, 1, 'the takeover must not duplicate the player surface')
      await page.click('.ru-tts-dock [aria-label="Mute"]')
      assert.equal(
        await page.evaluate(`document.querySelector('.ru-tts-dock [aria-label="Unmute"]') !== null`),
        true,
        'the moved dock must accept pointer input',
      )
      await dismissQuestionPanel(page)
    } finally {
      if (page !== null) page.close()
      if (browser !== null) await browser.close()
      await client.stop()
      await harness.dispose()
    }
  })
})
