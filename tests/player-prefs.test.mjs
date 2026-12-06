import assert from 'node:assert/strict'
import test from 'node:test'
import {
  applyPlaybackPrefs, bindWheelAdjust, MAX_RATE, MIN_RATE, stepRate, stepVolume, VOLUME_STEP,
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
