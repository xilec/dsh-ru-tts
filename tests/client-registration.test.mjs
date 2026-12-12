/**
 * The two helpers that wire the document surfaces into DSH.
 *
 * Both take methods off a service and call them through their owner; an
 * extracted method loses `this` and the service throws on its own field, which
 * DSH reports as a Client entry that never mounted. The doubles below read
 * `this` exactly as the real services do, so an unbound call fails the suite.
 */

import assert from 'node:assert/strict'
import test from 'node:test'

import { registerSlot, withServices } from '../lib/node/client/registration.js'

/** A slots service whose methods read `this`, as the real one does. */
function slotsService() {
  const calls = []
  const slots = {
    marker: 'slots',
    inject(name, factory) {
      if (this !== slots) throw new TypeError('slots.inject lost its owner')
      calls.push(['inject', name])
      slots.dispose = factory()
      return slots.dispose
    },
    register(options) {
      if (this !== slots) throw new TypeError('slots.register lost its owner')
      calls.push(['register', options.id ?? options.name ?? options.key])
      return () => { calls.push(['dispose', options.id ?? options.name ?? options.key]) }
    },
  }
  return { slots, calls }
}

/** A Cordis context whose `inject` reads `this`, as the real one does. */
function context(overrides = {}) {
  const effects = []
  const ctx = {
    marker: 'ctx',
    effect(callback, label) {
      const dispose = callback()
      effects.push([label, typeof dispose])
      return dispose
    },
    inject(deps, callback) {
      if (this !== ctx) throw new TypeError('ctx.inject lost its owner')
      ctx.injected = [...deps]
      callback(ctx)
      return () => {}
    },
    ...overrides,
  }
  return { ctx, effects }
}

test('registerSlot registers through the slots service', () => {
  const { slots, calls } = slotsService()
  const { ctx } = context({ slots })
  const dispose = () => { calls.push(['dispose', 'slot']) }

  registerSlot(ctx, 'shell.overlay', { name: 'shell.overlay', id: 'ru-tts-document-dock' }, dispose)

  assert.deepEqual(calls, [
    ['inject', 'shell.overlay'],
    ['register', 'ru-tts-document-dock'],
  ])
})

test('registerSlot disposes through the slot it injected into', () => {
  const { slots } = slotsService()
  const { ctx } = context({ slots })

  registerSlot(ctx, 'contextMenu.icon', { name: 'contextMenu.icon', key: 'file' }, () => {})

  assert.equal(typeof slots.dispose, 'function', 'the injected disposer is handed back')
})

test('registerSlot records a labelled effect', () => {
  const { slots } = slotsService()
  const { ctx, effects } = context({ slots })

  registerSlot(ctx, 'sidebar.right.tab.document.actions', { name: 'sidebar.right.tab.document.actions' }, () => {})

  assert.deepEqual(effects, [['dsh-ru-tts: slot sidebar.right.tab.document.actions', 'function']])
})

test('withServices injects through the context and hands the child on', () => {
  const { ctx } = context()
  let received = null

  withServices(ctx, ['contextMenus', 'sidebarRight'], (child) => { received = child })

  assert.deepEqual(ctx.injected, ['contextMenus', 'sidebarRight'])
  assert.equal(received, ctx)
})

test('an unbound slots method is refused by the double', () => {
  const { slots } = slotsService()
  const inject = slots.inject

  assert.throws(() => inject('shell.overlay', () => () => {}), TypeError)
})

test('an unbound context inject is refused by the double', () => {
  const { ctx } = context()
  const inject = ctx.inject

  assert.throws(() => inject(['remote.workspaceFiles'], () => {}), TypeError)
})
