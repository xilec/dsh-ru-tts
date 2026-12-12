/**
 * Minimal Chromium driver for the GUI end-to-end suite.
 *
 * The suite needs a real browser because the speak button, the player and the
 * settings card only exist in the page; a DOM implementation would test the
 * mock, not the plugin. Chromium exposes the DevTools protocol on a loopback
 * port, so the driver is a small CDP client built on Node's global `WebSocket`
 * instead of another dependency.
 * @module tests/e2e/browser
 */

import { spawn } from 'node:child_process'
import { existsSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

/** Browsers the suite accepts on PATH, in preference order. */
const CANDIDATES = ['chromium', 'chromium-browser', 'google-chrome', 'google-chrome-stable', 'chrome']

/** Skip reason shared by the GUI suites. */
export const BROWSER_SKIP = 'GUI e2e needs Chromium: set DSH_E2E_BROWSER or put chromium on PATH'

/**
 * Find the browser binary.
 * @returns the absolute path, or null when none is installed.
 */
export function findBrowser() {
  const explicit = (process.env.DSH_E2E_BROWSER ?? '').trim()
  if (explicit !== '') return existsSync(explicit) ? explicit : null
  for (const directory of (process.env.PATH ?? '').split(':')) {
    if (directory === '') continue
    for (const name of CANDIDATES) {
      const candidate = join(directory, name)
      if (existsSync(candidate)) return candidate
    }
  }
  return null
}

/** @returns whether a browser the suite can drive is installed. */
export function hasBrowser() {
  return findBrowser() !== null
}

/**
 * One CDP connection carrying a flat request/response map.
 */
class Connection {
  #socket
  #nextId = 0
  #pending = new Map()

  /** @param socket - open WebSocket. */
  constructor(socket) {
    this.#socket = socket
    socket.addEventListener('message', (event) => {
      const message = JSON.parse(event.data)
      const entry = this.#pending.get(message.id)
      if (entry === undefined) return
      this.#pending.delete(message.id)
      if (message.error !== undefined) entry.reject(new Error(message.error.message))
      else entry.resolve(message.result)
    })
  }

  /**
   * Open a connection.
   * @param url - WebSocket URL of the page target.
   * @returns the connected driver.
   */
  static async open(url) {
    const socket = new WebSocket(url)
    await new Promise((resolve, reject) => {
      socket.addEventListener('open', resolve, { once: true })
      socket.addEventListener('error', () => reject(new Error(`could not connect to ${url}`)), { once: true })
    })
    return new Connection(socket)
  }

  /**
   * Send one CDP command.
   * @param method - protocol method.
   * @param params - method parameters.
   * @returns the result payload.
   */
  send(method, params = {}) {
    const id = ++this.#nextId
    return new Promise((resolve, reject) => {
      this.#pending.set(id, { resolve, reject })
      this.#socket.send(JSON.stringify({ id, method, params }))
    })
  }

  /** Close the connection. */
  close() {
    this.#socket.close()
  }
}

/** One page driven over CDP. */
export class BrowserPage {
  /** @param connection - page connection. */
  constructor(connection) {
    this.connection = connection
  }

  /**
   * Evaluate an expression in the page and return its value.
   * @param expression - JavaScript expression, awaited when it is a promise.
   * @returns the JSON value.
   */
  async evaluate(expression) {
    const result = await this.connection.send('Runtime.evaluate', {
      expression,
      awaitPromise: true,
      returnByValue: true,
      userGesture: true,
    })
    if (result.exceptionDetails !== undefined) {
      const text = result.exceptionDetails.exception?.description ?? result.exceptionDetails.text
      throw new Error(`page evaluation failed: ${text}`)
    }
    return result.result.value
  }

  /**
   * Poll an expression until it is truthy.
   * @param expression - predicate evaluated in the page.
   * @param timeoutMs - how long to wait.
   * @returns the truthy value.
   */
  async waitFor(expression, timeoutMs = 60_000) {
    const deadline = Date.now() + timeoutMs
    let lastError
    for (;;) {
      try {
        const value = await this.evaluate(expression)
        if (value) return value
        lastError = undefined
      } catch (error) {
        lastError = error
      }
      if (Date.now() > deadline) {
        const detail = lastError === undefined ? '' : ` (last error: ${lastError.message})`
        throw new Error(`timed out waiting for ${expression}${detail}`)
      }
      await new Promise(resolve => setTimeout(resolve, 100))
    }
  }

  /**
   * Click the first element matching a selector.
   * @param selector - CSS selector.
   */
  /**
   * Click an element with a real pointer press at its center.
   *
   * A scripted `element.click()` is untrusted: components that guard on the
   * event (or open a modal that swallows the next press) ignore it, while the
   * pointer path behaves like a user.
   * @param selector - CSS selector.
   */
  async click(selector) {
    const box = await this.evaluate(`(() => {
      const element = document.querySelector(${JSON.stringify(selector)})
      if (element === null) return null
      element.scrollIntoView({ block: 'center' })
      const rect = element.getBoundingClientRect()
      return { x: rect.x + rect.width / 2, y: rect.y + rect.height / 2 }
    })()`)
    if (box === null) throw new Error(`no element matches ${selector}`)
    await this.#pressAt(box.x, box.y)
  }

  /**
   * Click a button by its accessible label, or by its text.
   * @param label - aria-label or trimmed text content.
   */
  async clickButton(label) {
    const box = await this.evaluate(`(() => {
      const wanted = ${JSON.stringify(label)}
      const candidates = [...document.querySelectorAll('button, [role="button"]')]
      const button = candidates.find(element =>
        element.getAttribute('aria-label') === wanted || (element.textContent ?? '').trim() === wanted)
      if (button === undefined) return null
      button.scrollIntoView({ block: 'center' })
      const rect = button.getBoundingClientRect()
      return { x: rect.x + rect.width / 2, y: rect.y + rect.height / 2 }
    })()`)
    if (box === null) throw new Error(`no button labelled ${label}`)
    await this.#pressAt(box.x, box.y)
  }

  /**
   * Press and release the pointer at one viewport point.
   * @param x - viewport x.
   * @param y - viewport y.
   */
  async #pressAt(x, y) {
    for (const type of ['mousePressed', 'mouseReleased']) {
      await this.connection.send('Input.dispatchMouseEvent', {
        type, x, y, button: 'left', clickCount: 1,
      })
    }
  }
  /**
   * Move the pointer over an element without pressing it.
   * @param selector - CSS selector.
   */
  async hover(selector) {
    const box = await this.evaluate(`(() => {
      const element = document.querySelector(${JSON.stringify(selector)})
      if (element === null) return null
      element.scrollIntoView({ block: 'center' })
      const rect = element.getBoundingClientRect()
      return { x: rect.x + rect.width / 2, y: rect.y + rect.height / 2 }
    })()`)
    if (box === null) throw new Error(`no element matches ${selector}`)
    await this.connection.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: box.x, y: box.y })
  }

  /**
   * Focus a field and type text into it.
   * @param selector - CSS selector of the field.
   * @param text - text to insert.
   */
  async type(selector, text) {
    const box = await this.evaluate(`(() => {
      const element = document.querySelector(${JSON.stringify(selector)})
      if (element === null) return null
      element.scrollIntoView({ block: 'center' })
      const rect = element.getBoundingClientRect()
      return { x: rect.x + rect.width / 2, y: rect.y + rect.height / 2 }
    })()`)
    if (box === null) throw new Error(`no field matches ${selector}`)
    await this.#pressAt(box.x, box.y)
    await this.connection.send('Input.insertText', { text })
  }

  /**
   * Press one key on the focused element.
   * @param key - DOM key value, e.g. `Enter`.
   */
  async press(key) {
    const virtualKey = key === 'Enter' ? 13 : 0
    const text = key === 'Enter' ? '\r' : undefined
    for (const type of ['keyDown', 'keyUp']) {
      await this.connection.send('Input.dispatchKeyEvent', {
        type,
        key,
        code: key,
        windowsVirtualKeyCode: virtualKey,
        nativeVirtualKeyCode: virtualKey,
        ...(type === 'keyDown' && text !== undefined
          ? { text, unmodifiedText: text }
          : {}),
      })
    }
  }

  /** @returns the page's visible text. */
  async text() {
    return await this.evaluate('document.body.innerText')
  }

  /**
   * Save a screenshot for a failed or inspected run.
   * @param path - absolute output path.
   */
  async screenshot(path) {
    const shot = await this.connection.send('Page.captureScreenshot', { format: 'png' })
    writeFileSync(path, Buffer.from(shot.data, 'base64'))
  }

  /** Close the page target. */
  close() {
    this.connection.close()
  }
}

/** One headless browser process carrying the pages of one suite. */
export class Browser {
  /**
   * @param child - the browser process.
   * @param port - DevTools HTTP port.
   * @param profile - temporary profile directory.
   */
  constructor(child, port, profile) {
    this.child = child
    this.port = port
    this.profile = profile
  }

  /**
   * Launch a headless browser.
   * @param options - launch options.
   * @param options.windowSize - window size as `WIDTH,HEIGHT`; the headless
   *   default is 800x600, which puts the right Sidebar off screen.
   * @returns the browser, or null when no binary is installed.
   */
  static async launch({ windowSize } = {}) {
    const binary = findBrowser()
    if (binary === null) return null
    const profile = mkdtempSync(join(tmpdir(), 'dsh-ru-tts-gui-'))
    const size = windowSize === undefined ? [] : ['--window-size=' + windowSize]
    const child = spawn(binary, [
      '--headless=new',
      ...size,
      '--no-sandbox',
      '--disable-dev-shm-usage',
      '--disable-gpu',
      // The speak button is a user gesture in the page; the policy keeps the
      // page's AudioContext usable in headless mode without an audio device.
      '--autoplay-policy=no-user-gesture-required',
      // The audio output is irrelevant to MediaSource state: mute it so CI
      // needs no sound device and the suite stays quiet. Time, buffered ranges
      // and playbackRate still advance normally.
      '--mute-audio',
      // Headless Chromium reports no hover-capable pointer, which hides every
      // Tooltip; declare a mouse so hover behaviour matches a desktop window.
      '--blink-settings=availableHoverTypes=2,primaryHoverType=2',
      '--remote-debugging-port=0',
      `--user-data-dir=${profile}`,
      'about:blank',
    ], { stdio: ['ignore', 'pipe', 'pipe'] })
    const output = { text: '' }
    child.stderr.on('data', (chunk) => { output.text += chunk.toString() })
    child.stdout.on('data', (chunk) => { output.text += chunk.toString() })
    const port = await new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        reject(new Error(`the browser did not report a DevTools port:\n${output.text}`))
      }, 60_000)
      timer.unref()
      const check = () => {
        const match = /DevTools listening on ws:\/\/127\.0\.0\.1:(\d+)\//.exec(output.text)
        if (match === null) return false
        clearTimeout(timer)
        resolve(Number(match[1]))
        return true
      }
      child.on('exit', (code) => {
        clearTimeout(timer)
        reject(new Error(`the browser exited with code ${code}:\n${output.text}`))
      })
      const poll = setInterval(() => {
        if (check()) clearInterval(poll)
      }, 50)
    })
    return new Browser(child, port, profile)
  }

  /**
   * Open a new page at a URL and wait for the document to load.
   * @param url - absolute URL.
   * @returns the connected page.
   */
  async newPage(url) {
    const target = await fetch(`http://127.0.0.1:${this.port}/json/new?${encodeURIComponent(url)}`, { method: 'PUT' })
    if (!target.ok) throw new Error(`could not open a page: HTTP ${target.status}`)
    const created = await target.json()
    const page = new BrowserPage(await Connection.open(created.webSocketDebuggerUrl))
    await page.waitFor('document.readyState === "complete"', 60_000)
    return page
  }

  /** Stop the browser and remove its profile. */
  async close() {
    this.child.kill('SIGTERM')
    await new Promise((resolve) => {
      this.child.once('exit', resolve)
      setTimeout(resolve, 10_000).unref()
    })
    rmSync(this.profile, { recursive: true, force: true })
  }
}
