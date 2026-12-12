/**
 * Browser end-to-end of document read-aloud.
 *
 * One fixture file in the Session workspace is opened in the right Sidebar; the
 * corner control reads it, the player card paints at the Sidebar's bottom edge
 * without covering the last line, and the `file` context menu opens a document
 * that is not on screen yet. Needs a browser, not the engine: the synthesis
 * request is stubbed, so the suite asserts what the page sent and how it laid
 * out, not the audio.
 */

import assert from 'node:assert/strict'
import { mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, it } from 'node:test'

import { Browser, BROWSER_SKIP, hasBrowser } from './browser.mjs'
import { Harness, WEB_BUNDLES, openApp } from './harness.mjs'

const SKIP = hasBrowser() ? false : BROWSER_SKIP

/** Name of the document the suite opens. */
const FIXTURE = 'doc-fixture.md'

/** A document long enough to scroll past one screen. */
const FIXTURE_TEXT = [
  '# Документ для проверки',
  '',
  'Первый абзац задаёт текст, который читается вслух целиком.',
  '',
  ...Array.from({ length: 160 }, (_, index) => `Строка ${index + 1}: длинный документ для проверки прокрутки.`),
  '',
  'Последняя строка документа.',
  '',
].join('\n')

/**
 * Capture synthesis request bodies and hold the take open instead of synthesizing.
 *
 * The stub never answers, so the take stays in its preparing state until the
 * page aborts it; that is what makes the stop paths observable without audio.
 */
const STUB_FETCH = `(() => {
  window.__ruTtsBodies = []
  window.__ruTtsAborted = 0
  window.__ruTtsStatusReads = 0
  const original = window.fetch
  window.fetch = async (...args) => {
    const url = String(args[0])
    if (url.includes('/api/ru-tts/status')) window.__ruTtsStatusReads += 1
    if (url.includes('/api/ru-tts/stream-opus')) {
      window.__ruTtsBodies.push(JSON.parse(String(args[1]?.body ?? '{}')))
      const signal = args[1]?.signal
      return new Promise((resolve, reject) => {
        const abort = () => {
          window.__ruTtsAborted += 1
          reject(new DOMException('aborted', 'AbortError'))
        }
        if (signal?.aborted === true) abort()
        else signal?.addEventListener('abort', abort, { once: true })
      })
    }
    return original.apply(window, args)
  }
})()`

/** How the preview and the player share the Sidebar, as the page reports it. */
const LAYOUT = `(() => {
  const panel = document.querySelector('[data-sidebar-right-session][data-sidebar-right-open]')
  const content = document.querySelector('[data-textpreview-content]')
  const control = document.querySelector('[data-ru-tts-doc-control]')
  const card = document.querySelector('[data-ru-tts-doc-dock]')
  const sensor = document.querySelector('.ru-tts-docSensor')
  if (panel === null || content === null) return null
  const bounds = element => {
    if (element === null) return null
    const rect = element.getBoundingClientRect()
    return { top: Math.round(rect.top), bottom: Math.round(rect.bottom), left: Math.round(rect.left), width: Math.round(rect.width), height: Math.round(rect.height) }
  }
  return {
    panel: bounds(panel),
    content: bounds(content),
    control: bounds(control),
    card: bounds(card),
    sensor: sensor !== null,
    controlOpacity: control === null ? null : getComputedStyle(control).opacity,
    cardZIndex: card === null ? null : getComputedStyle(card).zIndex,
    cardStatus: card?.getAttribute('data-ru-tts-status') ?? null,
    cardSelection: card?.getAttribute('data-ru-tts-selection') ?? null,
    panelPadding: panel.style.paddingBottom,
  }
})()`

/** Action buttons the preview header and the player card render. */
const CONTROLS = `(() => ({
  sensorInHeader: document.querySelector('.ru-tts-docSensor') !== null,
  controlInContent: document.querySelector('[data-textpreview-content] > [data-ru-tts-doc-control]') !== null,
  dockInPanel: document.querySelector('[data-sidebar-right-session][data-sidebar-right-open] > [data-ru-tts-doc-dock]') !== null,
  documents: [...document.querySelectorAll('[data-ru-tts-document]')].map(node => node.getAttribute('data-ru-tts-document')),
}))()`

/** Launch a real press at one viewport point. */
async function pressPoint(page, x, y, button = 'left') {
  for (const type of ['mousePressed', 'mouseReleased']) {
    await page.connection.send('Input.dispatchMouseEvent', {
      type, x, y, button, clickCount: 1,
    })
  }
}

/** @returns whether the expression became true before its timeout. */
async function appears(page, expression, timeoutMs = 30_000) {
  try {
    await page.waitFor(expression, timeoutMs)
    return true
  } catch {
    return false
  }
}

/** Press the first element that carries this exact text or accessible label. */
async function pressText(page, text) {
  const box = await boxOfText(page, text)
  if (box === null) throw new Error(`no element reads ${text}`)
  await pressPoint(page, box.x, box.y)
}

/**
 * Press one item of the open context menu.
 *
 * The transcript carries a `Read aloud` control of its own, so a lookup by text
 * across the page can press that instead of the menu item.
 * @param page - the browser page.
 * @param label - item text.
 */
async function pressMenuItem(page, label) {
  const box = await page.evaluate(`(() => {
    const item = [...document.querySelectorAll('[role="menuitem"]')]
      .find(element => (element.textContent ?? '').trim() === ${JSON.stringify(label)})
    if (item === undefined) return null
    const rect = item.getBoundingClientRect()
    return { x: rect.x + rect.width / 2, y: rect.y + rect.height / 2 }
  })()`)
  if (box === null) throw new Error(`no menu item reads ${label}`)
  await pressPoint(page, box.x, box.y)
}

/** @returns where the first button-like element with this text sits, or null. */
async function boxOfText(page, text, { tag = 'button, [role="button"], [role="tab"], [role="treeitem"], [role="menuitem"]' } = {}) {
  return page.evaluate(`(() => {
    const match = [...document.querySelectorAll(${JSON.stringify(tag)})].find(element => {
      const content = (element.textContent ?? '').trim()
      const label = element.getAttribute('aria-label') ?? ''
      return content === ${JSON.stringify(text)} || label === ${JSON.stringify(text)}
    })
    if (match === undefined) return null
    match.scrollIntoView({ block: 'center' })
    const rect = match.getBoundingClientRect()
    return { x: rect.x + rect.width / 2, y: rect.y + rect.height / 2 }
  })()`)
}

/** @returns whether any element with this text is on screen. */
async function hasText(page, text) {
  return page.evaluate(`[...document.querySelectorAll('*')].some(element =>
    element.childElementCount === 0 && (element.textContent ?? '').trim() === ${JSON.stringify(text)})`)
}

/**
 * Open the right-Sidebar Files tab and wait for its rows.
 *
 * A fresh profile starts with the right Sidebar closed, and its landing page
 * offers the Files tab as a card rather than a tab strip entry.
 * @param page - the browser page.
 */
async function openFilesTab(page) {
  const opener = await boxOfText(page, 'Open right sidebar')
  if (opener !== null) await pressPoint(page, opener.x, opener.y)
  // The landing card carries a title and a description, so match a substring.
  // The fixture creates this profile's home, so a missing card is a regression
  // in the runtime the suite pins, not an environment without the surface.
  const card = await page.evaluate(`(() => {
    const match = [...document.querySelectorAll('button, [role="button"]')]
      .find(element => (element.textContent ?? '').includes('Workspace files'))
    if (match === undefined) return false
    match.click()
    return true
  })()`)
  assert.ok(card, 'the right Sidebar offers the Workspace files card')
  const tab = await appears(page, `[...document.querySelectorAll('[role="tab"]')].some(tab =>
    (tab.textContent ?? '').trim() === 'Files')`, 30_000)
  assert.ok(tab, 'the Workspace files card opens the Files tab')
  const rows = await appears(page, `document.querySelectorAll('[data-sidebar-right-session] [data-files-entry]').length > 0`, 20_000)
  assert.ok(rows, 'the Files tab renders the data-files-entry rows')
}

/**
 * Point at a row once the Sidebar stops moving and the row is under the point.
 *
 * The panel slides in and its rows render before the animation ends, so a rect
 * measured too early lands outside the window and the press hits nothing.
 * @param page - the browser page.
 * @param text - text the row carries.
 * @returns the row centre, or null when no row settles within the timeout.
 */
async function rowPoint(page, text) {
  const started = Date.now()
  while (Date.now() - started < 20_000) {
    const point = await page.evaluate(`(() => {
      const match = [...document.querySelectorAll('[data-sidebar-right-session] [data-files-entry]')]
        .find(element => (element.textContent ?? '').includes(${JSON.stringify(text)}))
      if (match === undefined) return null
      match.scrollIntoView({ block: 'center' })
      const rect = match.getBoundingClientRect()
      const x = rect.x + rect.width / 2
      const y = rect.y + rect.height / 2
      const hit = document.elementFromPoint(x, y)
      if (hit === null || !match.contains(hit)) return null
      return { x, y }
    })()`)
    if (point !== null) return point
    await new Promise((resolve) => { setTimeout(resolve, 200) })
  }
  return null
}

/** Scroll the document's scroller to its end and return the last line's bottom. */
const LAST_LINE_BOTTOM = `(() => {
  const content = document.querySelector('[data-textpreview-content]')
  if (content === null) return null
  let scroller = content
  while (scroller !== null && scroller.scrollHeight <= scroller.clientHeight + 2) {
    scroller = scroller.parentElement
  }
  if (scroller !== null) scroller.scrollTop = scroller.scrollHeight
  const walker = document.createTreeWalker(content, NodeFilter.SHOW_TEXT)
  let node
  let last = null
  while ((node = walker.nextNode()) !== null) {
    if ((node.nodeValue ?? '').trim() !== '') last = node
  }
  if (last === null) return null
  const range = document.createRange()
  range.setStart(last, Math.max(0, (last.nodeValue ?? '').length - 1))
  range.setEnd(last, (last.nodeValue ?? '').length)
  return Math.round(range.getBoundingClientRect().bottom)
})()`

describe('document read-aloud', { concurrency: false, skip: SKIP }, () => {
  it('reads an open document from the corner control and keeps its end visible', async () => {
    const harness = new Harness({ profile: 'document', bundles: WEB_BUNDLES, install: true })
    // The first-use Workspace lives under the throwaway home; the session falls
    // back to the profile's own directory when the host registered another one.
    const second = 'second-fixture.md'
    const fixtures = [
      [FIXTURE, FIXTURE_TEXT],
      [second, '# Второй документ\n\nЕщё один текст для проверки.\n'],
    ].flatMap(([name, body]) => [
      [join(harness.root, name), body],
      [join(harness.root, 'documents', 'deepseek-harness', 'default-workspace', name), body],
    ])
    for (const [path, body] of fixtures) {
      mkdirSync(join(path, '..'), { recursive: true })
      writeFileSync(path, body)
    }
    const client = await harness.web()
    // The right Sidebar is measured against the panel: a desktop window keeps it
    // docked, while the 800x600 headless default puts it off screen.
    const browser = await Browser.launch({ windowSize: '1280,900' })
    assert.ok(browser !== null)
    let page = null
    try {
      page = await openApp(browser, client)
      await page.type('[contenteditable="true"]', 'привет')
      await page.clickButton('Send message')
      await page.waitFor(`document.querySelectorAll('.ru-tts-answerOverlay').length > 0`, 90_000)
      await page.evaluate(STUB_FETCH)

      // The tree is the entry that knows every file of the workspace.
      await openFilesTab(page)
      const row = await rowPoint(page, FIXTURE)
      assert.ok(row !== null, 'the Files page settles on the harness row')

      // The `file` menu offers the action for a document that is not open yet.
      for (const type of ['mousePressed', 'mouseReleased']) {
        await page.connection.send('Input.dispatchMouseEvent', {
          type, x: row.x, y: row.y, button: 'right', clickCount: 1,
        })
      }
      await page.waitFor(`[...document.querySelectorAll('*')].some(element =>
        element.childElementCount === 0 && (element.textContent ?? '').trim() === 'Read aloud')`, 30_000)
      await pressMenuItem(page, 'Read aloud')
      await page.waitFor(
        `document.querySelector('[data-textpreview-state="text"]') !== null
          && document.querySelector('[data-ru-tts-doc-dock]') !== null`,
        60_000,
      )

      // The header list mounts with the preview frame, a commit after its body.
      await appears(page, `document.querySelector('[data-ru-tts-document]') !== null`, 15_000)
      const controls = await page.evaluate(CONTROLS)
      assert.equal(controls.sensorInHeader, true, JSON.stringify(controls))
      assert.equal(controls.controlInContent, true, JSON.stringify(controls))
      assert.equal(controls.dockInPanel, true, JSON.stringify(controls))
      assert.equal(controls.documents.length, 1, JSON.stringify(controls))
      assert.ok(String(controls.documents[0]).endsWith(FIXTURE), JSON.stringify(controls))

      // The request carried the whole Markdown file on the document budget.
      await page.waitFor(`window.__ruTtsBodies.length > 0`, 30_000)
      const body = await page.evaluate(`window.__ruTtsBodies[0]`)
      assert.equal(body.format, 'markdown', JSON.stringify(body))
      assert.equal(body.budget, 'document', JSON.stringify(body))
      assert.ok(String(body.text).startsWith('# Документ для проверки'), JSON.stringify(body).slice(0, 200))
      assert.ok(String(body.text).includes('Последняя строка документа.'), 'the whole file is sent')

      // The card is pinned to the Sidebar's bottom edge and its height is
      // reserved on the panel, so the end of the document stays above it.
      await appears(page, `document.querySelector('[data-sidebar-right-session][data-sidebar-right-open]')?.style.paddingBottom !== ''`, 10_000)
      const layout = await page.evaluate(LAYOUT)
      assert.ok(layout !== null)
      assert.equal(layout.cardZIndex, '45', JSON.stringify(layout))
      assert.ok(Math.abs(layout.card.bottom - layout.panel.bottom) <= 1, JSON.stringify(layout))
      assert.ok(layout.card.width >= layout.panel.width - 1, JSON.stringify(layout))
      assert.ok(Number.parseInt(layout.panelPadding, 10) >= layout.card.height, JSON.stringify(layout))
      assert.ok(['loading', 'error'].includes(layout.cardStatus), JSON.stringify(layout))

      const lastBottom = await page.evaluate(LAST_LINE_BOTTOM)
      assert.ok(typeof lastBottom === 'number', 'the document renders its last line')
      assert.ok(lastBottom <= layout.card.top || layout.content.bottom <= layout.card.top,
        `the last line must stay above the card: ${JSON.stringify({ lastBottom, layout })}`)

      // The control reveals itself on hover and hides again when the pointer leaves.
      // Its hit area follows the reveal: a hidden control must not swallow the
      // pointerdown that starts a selection at the document's first line.
      await page.hover('[data-textpreview-content]')
      await page.waitFor(`getComputedStyle(document.querySelector('[data-ru-tts-doc-control]')).opacity === '1'
        && getComputedStyle(document.querySelector('[data-ru-tts-doc-control]')).pointerEvents === 'auto'`, 5_000)

      // The control stops the running take itself, not only the card's close
      // button: the card stays as the stopped take's surface, the audio ends.
      await page.hover('[data-textpreview-content]')
      await page.waitFor(`getComputedStyle(document.querySelector('[data-ru-tts-doc-control]')).pointerEvents === 'auto'`, 5_000)
      const playing = await page.evaluate(`document.querySelector('[data-ru-tts-doc-dock] .ru-tts-docState')?.textContent ?? ''`)
      assert.ok(['Reading', 'Preparing the document…'].includes(playing), playing)
      await page.clickButton('Stop reading')
      await page.waitFor(`document.querySelector('[data-ru-tts-doc-dock] .ru-tts-docState')?.textContent === 'Stopped'`, 10_000)
      const controlLabel = await page.evaluate(`document.querySelector('[data-ru-tts-doc-control]')?.getAttribute('aria-label') ?? ''`)
      assert.equal(controlLabel, 'Read aloud', 'the control offers the start again')

      // A stopped take puts the control back to its idle reveal: leaving the
      // preview hides it, so a pointerdown at the first line starts a selection.
      await page.hover('[contenteditable="true"]')
      await page.waitFor(`getComputedStyle(document.querySelector('[data-ru-tts-doc-control]')).opacity === '0'
        && getComputedStyle(document.querySelector('[data-ru-tts-doc-control]')).pointerEvents === 'none'`, 5_000)

      // Starting again from the corner control and closing from the card
      // restores the panel height through the same path.
      await page.hover('[data-textpreview-content]')
      const statusReads = await page.evaluate('window.__ruTtsStatusReads')
      await page.clickButton('Read aloud')
      await page.waitFor(`document.querySelector('[data-ru-tts-doc-dock]') !== null`, 30_000)
      // The card's voices come from a status read triggered by the take; only
      // this take can read it in this window, so the count must grow.
      await page.waitFor(`window.__ruTtsStatusReads > ${statusReads}`, 10_000)
      await page.waitFor(`document.querySelector('[data-sidebar-right-session][data-sidebar-right-open]')?.style.paddingBottom !== ''`, 10_000)
      // The answer's dock carries the same label; close the document's card.
      await page.click('[data-ru-tts-doc-dock] [aria-label="Close player"]')
      await page.waitFor(`document.querySelector('[data-ru-tts-doc-dock]') === null`, 10_000)
      const restored = await page.evaluate(`document.querySelector('[data-sidebar-right-session][data-sidebar-right-open]')?.style.paddingBottom ?? null`)
      assert.equal(restored, '', 'the reservation is removed with the card')
      assert.equal(await hasText(page, 'Stopped'), false, 'the closed player leaves no copy behind')

      // A second document in the same session: its attachment state starts over,
      // so closing the Sidebar must still take the surface and the audio away.
      const filesTab = await boxOfText(page, 'Files')
      assert.ok(filesTab !== null, 'the Files tab stays in the strip')
      await pressPoint(page, filesTab.x, filesTab.y)
      const secondRow = await rowPoint(page, second)
      assert.ok(secondRow !== null, 'the Files page settles on the second row')
      await pressPoint(page, secondRow.x, secondRow.y, 'right')
      await page.waitFor(`[...document.querySelectorAll('[role="menuitem"]')].some(item =>
        (item.textContent ?? '').trim() === 'Read aloud')`, 30_000)
      await pressMenuItem(page, 'Read aloud')
      await page.waitFor(`document.querySelector('[data-ru-tts-doc-dock]') !== null`, 60_000)
      const before = await page.evaluate('window.__ruTtsAborted')
      await page.clickButton('Collapse right sidebar')
      await page.waitFor(`document.querySelector('[data-ru-tts-doc-dock]') === null`, 15_000)
      // The abort lands on the next microtask, so poll rather than sample once.
      await page.waitFor(`window.__ruTtsAborted > ${before}`, 10_000)
    } finally {
      await page?.close?.()
      await browser.close()
      await client.stop()
      await harness.dispose()
    }
  })

  it('starts a plain-text file from the context menu and can stop it there', async () => {
    const harness = new Harness({ profile: 'document-menu', bundles: WEB_BUNDLES, install: true })
    const name = 'menu-fixture.txt'
    const fixtures = [
      join(harness.root, name),
      join(harness.root, 'documents', 'deepseek-harness', 'default-workspace', name),
    ]
    for (const path of fixtures) {
      mkdirSync(join(path, '..'), { recursive: true })
      writeFileSync(path, '# не заголовок\n\nТекст с решёткой и **звёздочками**.\n')
    }
    const client = await harness.web()
    // The right Sidebar is measured against the panel: a desktop window keeps it
    // docked, while the 800x600 headless default puts it off screen.
    const browser = await Browser.launch({ windowSize: '1280,900' })
    assert.ok(browser !== null)
    let page = null
    try {
      page = await openApp(browser, client)
      await page.type('[contenteditable="true"]', 'привет')
      await page.clickButton('Send message')
      await page.waitFor(`document.querySelectorAll('.ru-tts-answerOverlay').length > 0`, 90_000)
      await page.evaluate(STUB_FETCH)
      await openFilesTab(page)
      const row = await rowPoint(page, name)
      assert.ok(row !== null, 'the Files page settles on the harness row')
      for (const type of ['mousePressed', 'mouseReleased']) {
        await page.connection.send('Input.dispatchMouseEvent', {
          type, x: row.x, y: row.y, button: 'right', clickCount: 1,
        })
      }
      await page.waitFor(`[...document.querySelectorAll('*')].some(element =>
        element.childElementCount === 0 && (element.textContent ?? '').trim() === 'Read aloud')`, 30_000)
      await pressMenuItem(page, 'Read aloud')
      await page.waitFor(`document.querySelector('[data-ru-tts-doc-dock]') !== null`, 60_000)
      await page.waitFor(`window.__ruTtsBodies.length > 0`, 30_000)
      const body = await page.evaluate(`window.__ruTtsBodies[0]`)
      assert.equal(body.format, 'text', JSON.stringify(body))
      assert.equal(body.budget, 'document', JSON.stringify(body))
      assert.ok(String(body.text).includes('**звёздочками**'), 'plain text keeps its markup characters')

      // With this document active the menu offers the stop action instead. The
      // preview took the panel, so the Files tab has to list the row again.
      const filesTabAgain = await boxOfText(page, 'Files')
      if (filesTabAgain !== null) await pressPoint(page, filesTabAgain.x, filesTabAgain.y)
      const closeRow = await rowPoint(page, name)
      assert.ok(closeRow !== null)
      for (const type of ['mousePressed', 'mouseReleased']) {
        await page.connection.send('Input.dispatchMouseEvent', {
          type, x: closeRow.x, y: closeRow.y, button: 'right', clickCount: 1,
        })
      }
      await page.waitFor(`[...document.querySelectorAll('*')].some(element =>
        element.childElementCount === 0 && (element.textContent ?? '').trim() === 'Stop reading')`, 30_000)
      await pressMenuItem(page, 'Stop reading')
      await page.waitFor(`document.querySelector('[data-ru-tts-doc-dock]')?.getAttribute('data-ru-tts-status') === 'idle'`, 10_000)
    } finally {
      await page?.close?.()
      await browser.close()
      await client.stop()
      await harness.dispose()
    }
  })
})
