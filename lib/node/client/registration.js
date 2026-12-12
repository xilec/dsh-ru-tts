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
/**
 * Register one component in a DSH slot whose declaration is not part of this
 * build; the framework's registration waits for the declaring plugin.
 * @param ctx - the client context.
 * @param name - slot name.
 * @param options - registration options including that name.
 * @param component - the component to render.
 */
export function registerSlot(ctx, name, options, component) {
    ctx.effect(() => {
        const slots = ctx.slots;
        return slots.inject(name, () => slots.register(options, component));
    }, `dsh-ru-tts: slot ${name}`);
}
/**
 * Run one setup once every named service is mounted.
 * @param ctx - the client context.
 * @param names - required service names.
 * @param setup - receives a context with those services.
 */
export function withServices(ctx, names, setup) {
    const scoped = ctx.inject;
    scoped.call(ctx, names, setup);
}
//# sourceMappingURL=registration.js.map