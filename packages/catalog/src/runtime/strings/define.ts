/**
 * Shared shape of a string namespace (P4): every `strings/<ns>.ts` exports
 * `defineStrings(cs, en)`, i.e. `{ cs, en }` with the same keys.
 */

export type StringTable = Readonly<Record<string, string>>

export interface NamespaceStrings<T extends StringTable> {
  readonly cs: T
  readonly en: { readonly [K in keyof T]: string }
}

/** cs is the master key set; en must have exactly the same keys (missing or excess keys are type errors). */
export function defineStrings<const T extends StringTable>(
  cs: T,
  en: { readonly [K in keyof T]: string }
): NamespaceStrings<T> {
  return { cs, en }
}
