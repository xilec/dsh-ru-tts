/**
 * Client contributions the build's typings do not declare.
 *
 * The document surfaces live in slots and services owned by DSH packages this
 * package does not build against, so their methods travel through the narrow
 * casts below. Both helpers call those methods *on their owner*: Cordis and the
 * slots service read `this`, and an extracted method loses it.
 *
 * @module dsh-ru-tts/client/registration
 */

import type { Context as ClientContext } from '@deepseek-ai/cordis'

/** The slots methods this package calls; the Client typings are narrower. */
interface SlotsFace {
  inject(key: string, factory: () => () => void): () => void
  register(options: Record<string, unknown>, component: unknown): () => void
}

/** The Cordis `inject` this package calls; the Client typings are narrower. */
interface InjectFace {
  (deps: readonly string[], callback: (child: ClientContext) => void): unknown
}

/**
 * Register one component in a DSH slot whose declaration is not part of this
 * build; the framework's registration waits for the declaring plugin.
 * @param ctx - the client context.
 * @param name - slot name.
 * @param options - registration options including that name.
 * @param component - the component to render.
 */
export function registerSlot(
  ctx: ClientContext,
  name: string,
  options: Record<string, unknown>,
  component: unknown,
): void {
  ctx.effect(() => {
    const slots = ctx.slots as unknown as SlotsFace
    return slots.inject(name, () => slots.register(options, component))
  }, `dsh-ru-tts: slot ${name}`)
}

/**
 * Run one setup once every named service is mounted.
 * @param ctx - the client context.
 * @param names - required service names.
 * @param setup - receives a context with those services.
 */
export function withServices(
  ctx: ClientContext,
  names: readonly string[],
  setup: (child: ClientContext) => void,
): void {
  const scoped = ctx.inject as unknown as InjectFace
  scoped.call(ctx, names, setup)
}
