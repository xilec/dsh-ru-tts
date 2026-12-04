/**
 * Configuration card with a guaranteed translation function.
 *
 * The Plugins page owns its own locale wiring for the detail surface, so a
 * card slot cannot rely on the platform-provided `t` reaching our dictionary.
 * This wrapper uses the shipped English copy directly; the dock and speak
 * actions keep using the platform binding.
 * @module dsh-ru-tts/client/CardWithLocale
 */

import { BundleConfigCard } from './BundleConfigCard.tsx'
import { en } from './locales.ts'
import type { RuTtsLocaleKey } from './locales.ts'
import type { BundleConfigCardProps } from './slots.ts'

/** Render the card with copy from this plugin's dictionary. */
export function CardWithLocale(props: BundleConfigCardProps) {
  type Translate = BundleConfigCardProps['t']
  const t = ((key: Parameters<Translate>[0], params?: Parameters<Translate>[1]): string => {
    const template = en[key as RuTtsLocaleKey] ?? String(key)
    if (params === undefined) return template
    return template.replace(/\{(\w+)\}/g, (match, name: string) => {
      const value = (params as Record<string, unknown> | undefined)?.[name]
      return value === undefined ? match : String(value)
    })
  }) as Translate
  return <BundleConfigCard {...props} t={t} />
}
