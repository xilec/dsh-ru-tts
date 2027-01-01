import assert from 'node:assert/strict'
import test from 'node:test'
import {
  applyPlaybackPrefs, bindWheelAdjust, MAX_RATE, MIN_RATE, setHighlightPref, stepRate, stepVolume,
  VOLUME_STEP,
} from '../lib/node/client/player-prefs.js'

class FakeWheelTarget {
  constructor() {
    this.listener = null
    this.options = null
  }

  addEventListener(type, listener, options) {
    assert.equal(type, 'wheel')
    this.listener = listener
    this.options = options
  }

  removeEventListener(type, listener) {
    assert.equal(type, 'wheel')
    if (this.listener === listener) this.listener = null
  }

  wheel(deltaY) {
    let prevented = false
    this.listener({ deltaY, preventDefault: () => { prevented = true } })
    return prevented
  }
}

test('wheel steps stay inside the rate and volume ranges', () => {
  assert.equal(stepRate(0.8, 1), 0.9)
  assert.equal(stepRate(0.8, -1), 0.7)
  assert.equal(stepRate(MIN_RATE, -1), MIN_RATE)
  assert.equal(stepRate(MAX_RATE, 1), MAX_RATE)
  assert.equal(stepVolume(0.4, 1), Math.round((0.4 + VOLUME_STEP) * 100) / 100)
  assert.equal(stepVolume(0, -1), 0)
  assert.equal(stepVolume(1, 1), 1)
})

test('the audition applies the shared speed and gain', () => {
  const target = { volume: 1, defaultPlaybackRate: 1, playbackRate: 1 }

  applyPlaybackPrefs(target, { rate: 1.5, volume: 0.35 })
  assert.deepEqual(target, { volume: 0.35, defaultPlaybackRate: 1.5, playbackRate: 1.5 })

  // Out-of-range values clamp exactly like the controls do.
  applyPlaybackPrefs(target, { rate: 9, volume: 2 })
  assert.deepEqual(target, { volume: 1, defaultPlaybackRate: MAX_RATE, playbackRate: MAX_RATE })
})

test('wheel adjustment consumes the event through a non-passive listener', () => {
  const target = new FakeWheelTarget()
  const steps = []
  const dispose = bindWheelAdjust(target, direction => { steps.push(direction) })

  assert.deepEqual(target.options, { passive: false })
  assert.equal(target.wheel(-120), true)
  assert.equal(target.wheel(120), true)
  assert.deepEqual(steps, [1, -1])

  dispose()
  assert.equal(target.listener, null)
})

class FakeStorage {
  constructor(values = {}) {
    this.values = { ...values }
  }

  getItem(key) {
    return Object.hasOwn(this.values, key) ? this.values[key] : null
  }

  setItem(key, value) {
    this.values[key] = String(value)
  }
}

let freshId = 0

async function freshPrefs(storage) {
  globalThis.localStorage = storage
  freshId += 1
  return import(`../lib/node/client/player-prefs.js?case=${freshId}`)
}

test('the highlight preference defaults off and persists across reloads', async () => {
  const prior = globalThis.localStorage
  try {
    const storage = new FakeStorage()
    const first = await freshPrefs(storage)
    assert.equal(first.readPlayerPrefs().highlight, false)

    first.setHighlightPref(true)
    assert.equal(storage.getItem('ru-tts.highlight'), 'true')
    assert.equal(first.readPlayerPrefs().highlight, true)

    const reload = await freshPrefs(storage)
    assert.equal(reload.readPlayerPrefs().highlight, true, 'a fresh module reads the stored choice')

    reload.setHighlightPref(false)
    assert.equal(storage.getItem('ru-tts.highlight'), 'false')
    assert.equal(reload.readPlayerPrefs().highlight, false)
  } finally {
    if (prior === undefined) delete globalThis.localStorage
    else globalThis.localStorage = prior
  }
})

test('blocked storage keeps the highlight preference in memory', async () => {
  const prior = globalThis.localStorage
  const denied = {
    getItem() { throw new Error('denied') },
    setItem() { throw new Error('denied') },
  }
  try {
    const prefs = await freshPrefs(denied)
    assert.equal(prefs.readPlayerPrefs().highlight, false)
    prefs.setHighlightPref(true)
    assert.equal(prefs.readPlayerPrefs().highlight, true)
  } finally {
    if (prior === undefined) delete globalThis.localStorage
    else globalThis.localStorage = prior
  }
})
