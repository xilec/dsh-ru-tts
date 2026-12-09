/**
 * Browser end-to-end of the answer speak overlay.
 *
 * One flat button must sit at the start of every visible answer, flash once
 * when its own answer settles, hide until hovered or focused, and speak its
 * own message. The turn-process header must no longer carry a speak icon.
 * Needs a browser, not the engine: the synthesis request is stubbed.
 */

import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { join } from 'node:path'

import { Browser, BROWSER_SKIP, hasBrowser } from './browser.mjs'
import { Harness, WEB_BUNDLES, openApp } from './harness.mjs'
import { SCRIPTS } from './mock-llm/index.mjs'

const SKIP = hasBrowser() ? false : BROWSER_SKIP


/** Read every overlay host with its row geometry and visibility state. */
const OVERLAY_LAYOUT = `(() => {
  return [...document.querySelectorAll('.ru-tts-answerOverlay')].map(host => {
    const row = host.closest('[data-chat-flow-kind="assistant-step"]')
    const inner = host.querySelector('.ru-tts-answerOverlayInner')
    const bounds = host.getBoundingClientRect()
    const rowBounds = row?.getBoundingClientRect()
    return {
      rowKind: row?.getAttribute('data-chat-flow-kind') ?? null,
      rowPart: row?.getAttribute('data-chat-group-part') ?? null,
      rowText: (row?.innerText ?? '').trim(),
      messageId: host.getAttribute('data-ru-tts-message'),
      leftGap: rowBounds === undefined ? null : Math.round(bounds.left - rowBounds.left),
      topGap: rowBounds === undefined ? null : Math.round(bounds.top - rowBounds.top),
      firstChild: row?.firstElementChild === host,
      flash: inner?.dataset.flash ?? null,
      opacity: inner === null ? null : getComputedStyle(inner).opacity,
    }
  })
})()`

/** Move the pointer to one viewport point. */
async function movePointer(page, x, y) {
  await page.connection.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x, y })
}

/** @returns the alpha channel of a computed color; 1 when it is opaque. */
function alphaOf(color) {
  const match = /rgba?\(([^)]+)\)/.exec(color)
  if (match === null) return Number.NaN
  const parts = match[1].split(',').map(part => Number.parseFloat(part))
  return parts.length === 4 ? parts[3] : 1
}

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

describe('answer speak overlay', { concurrency: false, skip: SKIP }, () => {
  it('overlays every visible answer, flashes on finish and speaks its own message', async () => {
    const harness = new Harness({ profile: 'overlay', bundles: WEB_BUNDLES, install: true })
    const client = await harness.web()
    const browser = await Browser.launch()
    assert.ok(browser !== null)
    let page = null
    try {
      page = await openApp(browser, client)

      // A turn with an intermediate reply: both the sentence before the tool
      // call and the closing answer get their own button.
      await page.type('[contenteditable="true"]', '[[say]] проверка наложения')
      await page.clickButton('Send message')
      await page.waitFor(
        `document.querySelectorAll('.ru-tts-answerOverlay').length === 2
          && document.querySelectorAll('.ru-tts-answerOverlayInner').length === 2`,
        90_000,
      )

      const layout = await page.evaluate(OVERLAY_LAYOUT)
      assert.equal(layout.length, 2, JSON.stringify(layout))
      assert.ok(layout[0].rowText.includes(SCRIPTS.say), layout[0].rowText)
      assert.match(layout[1].rowText, /Готово\./)
      for (const overlay of layout) {
        assert.equal(overlay.rowKind, 'assistant-step', JSON.stringify(overlay))
        assert.equal(overlay.rowPart, 'response', JSON.stringify(overlay))
        assert.equal(overlay.firstChild, true, 'the overlay must precede the answer content')
        assert.ok(overlay.leftGap !== null && overlay.leftGap < 0 && overlay.leftGap >= -16,
          `the button must start just left of the text: ${JSON.stringify(overlay)}`)
        assert.ok(overlay.topGap !== null && overlay.topGap >= -6 && overlay.topGap <= 6,
          `the button must share the first line: ${JSON.stringify(overlay)}`)
      }
      assert.notEqual(layout[0].messageId, layout[1].messageId)
      assert.equal(
        await page.evaluate(`document.querySelector('[data-chat-flow-kind="turn-process"] .ru-tts-button') === null`),
        true,
        'the process-disclosure header must carry no speak button',
      )

      // The intermediate answer speaks its own prose, not the closing answer.
      await page.evaluate(STUB_FETCH)
      await page.click('.ru-tts-answerOverlay .ru-tts-button')
      await page.waitFor(`window.__ruTtsBodies.length > 0`, 30_000)
      const intermediateBody = await page.evaluate(`window.__ruTtsBodies[0]`)
      assert.equal(intermediateBody?.text, SCRIPTS.say, JSON.stringify(intermediateBody))
      assert.equal(intermediateBody?.model, 'mock-echo', JSON.stringify(intermediateBody))

      // The failed take opened the dock; close it so the composer returns to
      // its normal height and the newest answer's button stays clickable.
      if (await page.evaluate(`document.querySelector('[aria-label="Close player"]') !== null`)) {
        await page.click('[aria-label="Close player"]')
        await page.waitFor(`document.querySelector('.ru-tts-dock') === null`, 5_000)
      }

      // A slowly streamed answer keeps its running state visible long enough
      // for the finish flash to be observable.
      await page.type('[contenteditable="true"]', '[[slow]] проверка вспышки')
      await page.clickButton('Send message')
      await page.waitFor(`document.querySelectorAll('.ru-tts-answerOverlay').length === 3`, 90_000)
      await page.waitFor(
        `document.querySelector('.ru-tts-answerOverlayInner[data-flash="true"]') !== null`,
        10_000,
      )
      const flashSurface = await page.evaluate(`(() => {
        const inner = document.querySelector('.ru-tts-answerOverlayInner[data-flash="true"]')
        const button = inner.querySelector('.ru-tts-button')
        const style = getComputedStyle(button)
        return { opacity: getComputedStyle(inner).opacity, background: style.backgroundColor }
      })()`)
      assert.equal(flashSurface.opacity, '1', 'the flash must reveal the button without hover')
      assert.equal(alphaOf(flashSurface.background), 1, 'the revealed button must carry an opaque surface')
      await page.screenshot(join(process.cwd(), 'tmp', 'speak-overlay-flash.png'))
      await page.waitFor(
        `[...document.querySelectorAll('.ru-tts-answerOverlayInner')].every(inner => inner.dataset.flash !== 'true')`,
        8_000,
      )
      const lastInner = `[...document.querySelectorAll('.ru-tts-answerOverlayInner')].at(-1)`
      await page.waitFor(`getComputedStyle(${lastInner}).opacity === '0'`, 5_000)

      // Hover reveals the first answer's button and leaving hides it again.
      await page.hover('.ru-tts-answerOverlay')
      await page.waitFor(`getComputedStyle(document.querySelector('.ru-tts-answerOverlayInner')).opacity === '1'`, 3_000)
      const hoverSurface = await page.evaluate(`(() => {
        const inner = document.querySelector('.ru-tts-answerOverlayInner')
        const style = getComputedStyle(inner.querySelector('.ru-tts-button'))
        return { opacity: getComputedStyle(inner).opacity, background: style.backgroundColor, image: style.backgroundImage }
      })()`)
      assert.equal(hoverSurface.opacity, '1', 'hover must reveal the button')
      assert.equal(alphaOf(hoverSurface.background), 1, 'the hovered button must keep an opaque surface')
      assert.match(hoverSurface.image, /linear-gradient/, 'the hover tint must sit on the opaque surface')
      await movePointer(page, 2, 2)
      await page.waitFor(`getComputedStyle(document.querySelector('.ru-tts-answerOverlayInner')).opacity === '0'`, 3_000)

      // Keyboard focus reveals the same button even without hover.
      await page.evaluate(`document.querySelector('.ru-tts-answerOverlay .ru-tts-button').focus()`)
      await page.waitFor(`getComputedStyle(document.querySelector('.ru-tts-answerOverlayInner')).opacity === '1'`, 3_000)

      // The slow answer's button speaks that answer.
      await page.evaluate(`window.__ruTtsBodies.length = 0`)
      const slowId = await page.evaluate(
        `[...document.querySelectorAll('.ru-tts-answerOverlay')].at(-1).getAttribute('data-ru-tts-message')`,
      )
      const probe = await page.evaluate(`(() => {
        const host = [...document.querySelectorAll('.ru-tts-answerOverlay')].at(-1)
        const button = host.querySelector('.ru-tts-button')
        const rect = button.getBoundingClientRect()
        const hit = document.elementFromPoint(rect.x + rect.width / 2, rect.y + rect.height / 2)
        return {
          disabled: button.disabled, connected: host.isConnected,
          rect: { x: rect.x, y: rect.y, width: rect.width, height: rect.height },
          hit: hit === null ? null : hit.className || hit.tagName,
          active: document.activeElement?.className ?? null,
        }
      })()`)
      await page.click(`.ru-tts-answerOverlay[data-ru-tts-message="${slowId}"] .ru-tts-button`)
      await page.waitFor(`window.__ruTtsBodies.length > 0`, 5_000).catch(() => {
        throw new Error(`the slow answer did not start a take: ${JSON.stringify(probe)}`)
      })
      const slowBody = await page.evaluate(`window.__ruTtsBodies[0]`)
      assert.equal(slowBody?.text, SCRIPTS.slow, JSON.stringify(slowBody))

      await page.screenshot(join(process.cwd(), 'tmp', 'speak-overlay.png'))
    } finally {
      if (page !== null) page.close()
      if (browser !== null) await browser.close()
      await client.stop()
      await harness.dispose()
    }
  })
  it('detaches a folded answer and mounts it on expansion without a flash', async () => {
    const harness = new Harness({
      profile: 'folded',
      bundles: WEB_BUNDLES,
      install: true,
      foldedReplies: 'final',
      collapseTiming: 'next-input',
    })
    const client = await harness.web()
    const browser = await Browser.launch()
    assert.ok(browser !== null)
    let page = null
    try {
      page = await openApp(browser, client)
      await page.evaluate(STUB_FETCH)

      // The first turn stays open, so both answers mount their buttons.
      await page.type('[contenteditable="true"]', '[[say]] проверка свёрнутого процесса')
      await page.clickButton('Send message')
      await page.waitFor(`document.querySelector('button[data-turn-process]') !== null`, 90_000)
      await page.waitFor(`document.querySelectorAll('.ru-tts-answerOverlay').length === 2`, 30_000)
      const intermediateId = await page.evaluate(`(() => {
        const host = [...document.querySelectorAll('.ru-tts-answerOverlay')].find(host =>
          (host.closest('[data-chat-flow-kind="assistant-step"]')?.innerText ?? '').includes(${JSON.stringify(SCRIPTS.say)}))
        return host?.getAttribute('data-ru-tts-message') ?? null
      })()`)
      assert.ok(intermediateId !== null, 'the intermediate answer must mount its button while the turn is open')

      // The next input folds the finished turn and detaches that button.
      await page.type('[contenteditable="true"]', '[[short]] следующий ход')
      await page.clickButton('Send message')
      await page.waitFor(
        `document.querySelector('.ru-tts-answerOverlay[data-ru-tts-message="${intermediateId}"]') === null`,
        15_000,
      )
      const folded = await page.evaluate(`(() => {
        const rows = [...document.querySelectorAll('[data-chat-flow-kind="assistant-step"]')]
        return {
          hidden: rows.filter(row => row.closest('[hidden]') !== null).length,
          button: document.querySelector('.ru-tts-answerOverlay[data-ru-tts-message="${intermediateId}"]') !== null,
        }
      })()`)
      assert.equal(folded.button, false, 'a folded answer must carry no button')
      assert.ok(folded.hidden >= 1, JSON.stringify(folded))

      // Expanding the old turn remounts the button without a flash.
      await page.click('button[data-turn-process]')
      await page.waitFor(
        `document.querySelector('.ru-tts-answerOverlay[data-ru-tts-message="${intermediateId}"]') !== null`,
        10_000,
      )
      const expanded = await page.evaluate(`(() => {
        const host = document.querySelector('.ru-tts-answerOverlay[data-ru-tts-message="${intermediateId}"]')
        const inner = host.querySelector('.ru-tts-answerOverlayInner')
        return {
          hidden: host.closest('[hidden]') !== null,
          flash: inner.dataset.flash ?? null,
          opacity: getComputedStyle(inner).opacity,
          button: host.querySelector('.ru-tts-button') !== null,
        }
      })()`)
      assert.equal(expanded.hidden, false, JSON.stringify(expanded))
      assert.equal(expanded.button, true, JSON.stringify(expanded))
      assert.equal(expanded.flash, null, 'an expanded answer must not flash')
      assert.equal(expanded.opacity, '0', 'an expanded answer stays hidden until hover or focus')

      const target = `document.querySelector('.ru-tts-answerOverlay[data-ru-tts-message="${intermediateId}"]')`
      await page.evaluate(`${target}.querySelector('.ru-tts-button').focus()`)
      await page.waitFor(`getComputedStyle(${target}.querySelector('.ru-tts-answerOverlayInner')).opacity === '1'`, 3_000)
      await page.press('Enter')
      await page.waitFor(`window.__ruTtsBodies.length > 0`, 10_000)
      const body = await page.evaluate(`window.__ruTtsBodies[0]`)
      assert.equal(body?.text, SCRIPTS.say, JSON.stringify(body))
      await page.screenshot(join(process.cwd(), 'tmp', 'speak-overlay-folded.png'))
    } finally {
      if (page !== null) page.close()
      if (browser !== null) await browser.close()
      await client.stop()
      await harness.dispose()
    }
  })

})
