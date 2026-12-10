/**
 * End-to-end harness: one throwaway DSH home, one profile, real Host, real
 * sidecar, scripted model.
 *
 * Every helper here replaces a manual step that used to be retyped in every
 * debugging session: create a home, compose a profile with the plugin and the
 * `mock` provider, run one headless turn, inspect WAV headers, start the
 * Web surface and drive its routes with a real token.
 *
 * The launcher is `DSH_REAL` when set, otherwise `dsh-real` from PATH. The
 * `dsh` wrapper seeds a new home from the developer's own configuration, which
 * is exactly what a hermetically reusable test must not do.
 * @module dsh-ru-tts/e2e/harness
 */

import { execFile, spawn } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { createServer } from 'node:net'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const HERE = dirname(fileURLToPath(import.meta.url))

/** Repository root, resolved from this file. */
export const REPO = resolve(HERE, '../..')

/** Mock provider plugin path the profile loads. */
export const MOCK_PLUGIN = join(HERE, 'mock-llm/index.mjs')

/** Plugin package name this repository builds. */
export const PLUGIN_PACKAGE = '@rutts/dsh-ru-tts'

/** Headless bundle list: the core tree without a Host or a browser half. */
/** Headless bundle list: the core tree plus this plugin, without a Host. */
export const HEADLESS_BUNDLES = ['@deepseek-ai/dsh-base', '@deepseek-ai/dsh-headless', PLUGIN_PACKAGE]
/** Web bundle list: Host, Web routes and the browser half. */
/** Web bundle list: Host, Web routes, the browser half and this plugin. */
export const WEB_BUNDLES = ['@deepseek-ai/dsh-base', '@deepseek-ai/dsh-web-app', PLUGIN_PACKAGE]
/** Launcher executable: the real one, never the seeding nix wrapper. */
export function launcher() {
  return process.env.DSH_REAL ?? 'dsh-real'
}

/**
 * Engine the audio suites run against: an explicit choice wins, then a
 * GigaEdge-only bundle variable, then TeraTTSv2 for backward compatibility.
 * @returns the selected engine id.
 */
export function engineChoice() {
  const explicit = (process.env.DSH_RU_TTS_ENGINE ?? '').trim()
  if (explicit === 'gigaedge' || explicit === 'teratts') return explicit
  return process.env.GIGAEDGE_BUNDLE !== undefined && process.env.TERATTS_BUNDLE === undefined
    ? 'gigaedge'
    : 'teratts'
}

/** Contract sample rate of the engine the audio suites run against. */
export function expectedSampleRate() {
  return engineChoice() === 'gigaedge' ? 24_000 : 44_100
}

/** Whether this machine has the sidecar and the model bundle for audio tests. */
export function hasEngine() {
  return Boolean(process.env.DSH_RU_TTS_SERVICE
    && (process.env.DSH_RU_TTS_BUNDLE ?? process.env.TERATTS_BUNDLE ?? process.env.GIGAEDGE_BUNDLE))
}

/** Skip reason for tests that need a real synthesis round-trip. */
export const ENGINE_SKIP = 'needs DSH_RU_TTS_SERVICE and a GigaEdge or TeraTTSv2 bundle'

/**
 * Open the app in a fresh page and dismiss the preview notice.
 * @param browser - launched browser.
 * @param client - authenticated Web client.
 * @returns the page with the composer ready.
 */
export async function openApp(browser, client) {
  const page = await browser.newPage(`${client.url('/')}?token=${client.token}`)
  await page.waitFor(`[...document.querySelectorAll('button')].some(b => b.textContent.trim() === 'Continue')`, 60_000)
  await page.clickButton('Continue')
  await page.waitFor(`document.querySelector('[role=dialog]') === null`, 60_000)
  await page.waitFor(`document.querySelector('[contenteditable="true"]') !== null`, 60_000)
  return page
}
/** Directory the harness keeps its throwaway homes in (inside the repo, gitignored). */
export function tmpRoot() {
  return join(REPO, 'tmp')
}

/**
 * One isolated profile under a fresh DSH home.
 */
export class Harness {
  /**
   * @param options - profile name, bundle list, where to create the home and
   *   which copy of the plugin to install (a checkout by default; point it at
   *   a nix package to verify the built artefact).
   * @param options.foldedReplies - Chat folded-reply preference; `final` keeps
   *   only the closing answer visible in a folded Turn.
   * @param options.collapseTiming - when a completed Turn folds; `next-input`
   *   keeps it open until the next message.
   * @param options.settings - extra `ru-tts` settings for the profile patch;
   *   merged over the engine the audio suites select.
   */
  constructor(options = {}) {
    this.profile = options.profile ?? 'e2e'
    this.bundles = options.bundles ?? HEADLESS_BUNDLES
    this.plugin = options.plugin ?? process.env.DSH_RU_TTS_PLUGIN ?? REPO
    this.installPlugin = options.install === true
    this.foldedReplies = options.foldedReplies
    this.collapseTiming = options.collapseTiming
    this.settings = options.settings ?? {}
    this.root = mkdtempSync(join(options.tmpRoot ?? tmpRoot(), 'e2e-'))
    this.home = join(this.root, 'home')
    this.profileDir = join(this.home, 'profiles', this.profile)
    this.children = new Set()
    this.disposed = false
    mkdirSync(this.profileDir, { recursive: true })
    this.#writeProfile()
  }

  /**
   * Install this copy of the plugin the way an operator does.
   *
   * The bundle list alone is enough for the Web routes, but the Plugins page
   * and its settings card read the profile's installed packages, so a suite
   * that drives the GUI asks for this. The install is a `link:` dependency:
   * it never reaches the registry.
   * @returns a promise settling once the install has run.
   */
  async install() {
    this.#installTask ??= (async () => {
      const result = await exec(launcher(), ['plugin', '--profile', this.profile, 'add', this.plugin], {
        env: this.env(),
        timeoutMs: 180_000,
      })
      if (result.code !== 0) {
        throw new Error(`plugin add failed (exit ${result.code}):\n${result.stdout}\n${result.stderr}`)
      }
    })()
    return await this.#installTask
  }

  /**
   * Environment for every child process. The sidecar reads its own variable
   * names, while the audio tests accept `TERATTS_BUNDLE` or `GIGAEDGE_BUNDLE`;
   * map one to the other.
   */
  env(extra = {}) {
    const bundle = process.env.DSH_RU_TTS_BUNDLE ?? process.env.TERATTS_BUNDLE ?? process.env.GIGAEDGE_BUNDLE
    return {
      ...process.env,
      DSH_HOME: this.home,
      ...(bundle === undefined ? {} : { DSH_RU_TTS_BUNDLE: bundle }),
      ...extra,
    }
  }
  /** Run one headless turn and return the final answer plus raw output. */
  async headless(prompt, options = {}) {
    if (this.installPlugin) await this.install()
    const args = ['--profile', this.profile, 'headless']
    if (options.json) args.push('--json')
    args.push(prompt)
    const result = await exec(launcher(), args, {
      env: this.env(options.env),
      cwd: options.cwd ?? this.root,
      timeoutMs: options.timeoutMs ?? 180_000,
    })
    return { ...result, text: result.stdout.trim() }
  }

  /** WAV header of one file, so a test can assert shape without decoding. */
  wav(path) {
    if (typeof path !== 'string') throw new Error('a WAV path is required')
    return wavInfo(readFileSync(path))
  }

  /**
   * Start the Web surface on a free port and return an authenticated client.
   * @param options - extra environment and working directory.
   */
  async web(options = {}) {
    const server = await this.serve(options)
    await server.client.authenticate()
    return server.client
  }

  /**
   * Start the Web surface and hand over the signed URL without consuming it.
   * A browser run navigates to that URL itself; an HTTP run authenticates the
   * returned client instead.
   * @param options - extra environment and working directory.
   */
  async serve(options = {}) {
    if (this.installPlugin) await this.install()
    const port = await freePort()
    // `--profile` already selects the app; a positional `web` reaches the app
    // parser and fails as an unexpected argument.
    const child = spawn(launcher(), ['--profile', this.profile, '--port', String(port), '--host', '127.0.0.1', '--no-open'], {
      cwd: options.cwd ?? this.root,
      env: this.env(options.env),
      stdio: ['ignore', 'pipe', 'pipe'],
    })
    this.children.add(child)
    const output = { text: '' }
    child.stdout.on('data', chunk => { output.text += chunk.toString() })
    child.stderr.on('data', chunk => { output.text += chunk.toString() })
    const token = await waitForToken(child, output)
    const client = new WebClient({ harness: this, port, token, child, output })
    await waitForHttp(client.url('/'), 60_000)
    return { url: `${client.url('/')}?token=${token}`, port, token, client, output }
  }

  /** Remove the temporary home and stop every child. */
  async dispose() {
    if (this.disposed) return
    this.disposed = true
    for (const child of this.children) child.kill('SIGKILL')
    this.children.clear()
    rmSync(this.root, { recursive: true, force: true })
  }

  /** The one-shot install, shared by every entry point. */
  #installTask = null

  /** Compose the profile: bundle list, empty root, this profile's patch layer. */
  #writeProfile() {
    writeFileSync(join(this.profileDir, 'package.json'), `${JSON.stringify({
      name: `dsh-profile-${this.profile}`,
      private: true,
      dependencies: {},
      dsh: { profile: { bundles: this.bundles } },
    }, null, 2)}\n`)
    writeFileSync(join(this.profileDir, 'cordis.yml'), '[]\n')
    const patch = [
      '# Composed by tests/e2e/harness.mjs.',
      '- insert:',
      '    - id: mock-llm',
      `      name: ${JSON.stringify(MOCK_PLUGIN)}`,
      '# A scripted title call would be one more model round-trip per run.',
      '- id: session-title-first-prompt-llm',
      '  disabled: true',
      '- id: agent-default-model',
      '  config:',
      '    provider: mock',
      '    model: mock-echo',
      '# Keep first-use workspaces inside the throwaway home instead of the',
      "# developer's Documents folder.",
      '- id: workspace-controller',
      '  config:',
      `    documentsDirectory: ${JSON.stringify(join(this.root, 'documents'))}`,
    ]
    // Audio suites run on whichever engine their bundle belongs to; a suite
    // can add or override any `ru-tts` setting for its own scenario.
    const bundleSelected = process.env.DSH_RU_TTS_BUNDLE !== undefined
      || process.env.TERATTS_BUNDLE !== undefined
      || process.env.GIGAEDGE_BUNDLE !== undefined
    const ruTts = {
      ...(bundleSelected ? { engine: engineChoice() } : {}),
      ...this.settings,
    }
    if (Object.keys(ruTts).length > 0) {
      patch.push(
        '- id: ru-tts',
        '  config:',
        ...Object.entries(ruTts).map(([name, value]) => `    ${name}: ${JSON.stringify(value)}`),
      )
    }
    const chatConfig = []
    if (this.collapseTiming !== undefined) {
      chatConfig.push(`    collapseTiming: ${JSON.stringify(this.collapseTiming)}`)
    }
    if (this.foldedReplies !== undefined) {
      chatConfig.push(`    foldedReplies: ${JSON.stringify(this.foldedReplies)}`)
    }
    if (chatConfig.length > 0) {
      patch.push(
        '# Chat presentation for this run.',
        '- id: ui-chat',
        '  config:',
        ...chatConfig,
      )
    }
    writeFileSync(join(this.profileDir, 'cordis.patch.yml'), `${patch.join('\n')}\n`)
    this.#link(PLUGIN_PACKAGE, this.plugin)
    this.#link('mock-llm', join(HERE, 'mock-llm'))
  }

  /** Symlink one package into the profile's `node_modules`. */
  #link(name, target) {
    const parts = name.split('/')
    const path = join(this.profileDir, 'node_modules', ...parts)
    mkdirSync(dirname(path), { recursive: true })
    if (!existsSync(path)) symlinkSync(target, path, 'dir')
  }
}

/** HTTP surface of one running Web profile, already authenticated. */
export class WebClient {
  /**
   * @param options - port, launcher token and the child process to stop later.
   */
  constructor(options) {
    this.harness = options.harness
    this.port = options.port
    this.token = options.token
    this.child = options.child
    this.output = options.output
    this.cookie = ''
  }

  /** Absolute URL of one route. */
  url(path) {
    return `http://127.0.0.1:${this.port}${path}`
  }

  /** Exchange the launcher token for a browser cookie and wait for the server. */
  async authenticate() {
    await waitForHttp(this.url('/'), 60_000)
    const response = await fetch(`${this.url('/')}?token=${this.token}`, { redirect: 'manual' })
    const cookies = response.headers.getSetCookie?.() ?? []
    this.cookie = cookies.map(value => value.split(';')[0]).join('; ')
    if (this.cookie === '') throw new Error(`the token exchange set no cookie (status ${response.status})`)
  }

  /** One authenticated JSON request. */
  async json(path, options = {}) {
    const response = await this.request(path, options)
    const text = await response.text()
    return { status: response.status, body: text === '' ? undefined : JSON.parse(text) }
  }

  /** One authenticated request; returns the raw response. */
  async request(path, options = {}) {
    return await fetch(this.url(path), {
      method: options.method ?? 'GET',
      headers: {
        cookie: this.cookie,
        origin: this.url('/').slice(0, -1),
        ...(options.body === undefined ? {} : { 'content-type': 'application/json' }),
        ...options.headers,
      },
      body: options.body === undefined ? undefined : JSON.stringify(options.body),
      signal: options.signal,
    })
  }

  /** Stop the Web process. */
  async stop() {
    if (this.child.exitCode !== null) return
    this.child.kill('SIGTERM')
    await new Promise(resolveStop => {
      this.child.once('exit', resolveStop)
      setTimeout(resolveStop, 10_000).unref()
    })
    this.harness.children.delete(this.child)
  }
}

/**
 * Shape of one WAV payload: channels, rate, bit depth and duration.
 * @param bytes - complete WAV file contents.
 */
export function wavInfo(bytes) {
  if (bytes.subarray(0, 4).toString() !== 'RIFF') throw new Error('not a WAV file')
  const channels = bytes.readUInt16LE(22)
  const sampleRate = bytes.readUInt32LE(24)
  const bits = bytes.readUInt16LE(34)
  return {
    bytes: bytes.length,
    channels,
    sampleRate,
    bits,
    seconds: (bytes.length - 44) / (sampleRate * channels * (bits / 8)),
  }
}

/** One free loopback port. */
async function freePort() {
  return await new Promise((resolvePort, reject) => {
    const server = createServer()
    server.once('error', reject)
    server.listen(0, '127.0.0.1', () => {
      const address = server.address()
      server.close(() => resolvePort(typeof address === 'object' && address !== null ? address.port : 0))
    })
  })
}

/** Wait for the Web launcher to print its signed URL and return the token. */
async function waitForToken(child, output, timeoutMs = 60_000) {
  const deadline = Date.now() + timeoutMs
  while (Date.now() < deadline) {
    const match = /token=([A-Za-z0-9_-]+)/.exec(output.text)
    if (match !== null) return match[1]
    if (child.exitCode !== null) throw new Error(`the Web profile exited before printing a URL:\n${output.text}`)
    await sleep(100)
  }
  throw new Error(`the Web profile printed no URL within ${timeoutMs} ms:\n${output.text}`)
}

/** Poll one URL until it answers anything but a connection error. */
async function waitForHttp(url, timeoutMs) {
  const deadline = Date.now() + timeoutMs
  while (Date.now() < deadline) {
    try {
      await fetch(url)
      return
    } catch {
      await sleep(100)
    }
  }
  throw new Error(`${url} did not answer within ${timeoutMs} ms`)
}

/** Run one command to completion and collect its output. */
function exec(command, args, options = {}) {
  return new Promise((resolveRun, rejectRun) => {
    execFile(command, args, {
      cwd: options.cwd,
      env: options.env,
      timeout: options.timeoutMs ?? 60_000,
      maxBuffer: 32 * 1024 * 1024,
    }, (error, stdout, stderr) => {
      if (error !== null && typeof error.code === 'string') {
        rejectRun(new Error(`cannot run ${command}: ${error.message}`))
        return
      }
      const code = error === null ? 0 : typeof error.code === 'number' ? error.code : 1
      resolveRun({ code, stdout: String(stdout), stderr: String(stderr), timedOut: Boolean(error?.killed) })
    })
  })
}

/** Sleep helper. */
export function sleep(ms) {
  return new Promise(done => setTimeout(done, ms))
}
