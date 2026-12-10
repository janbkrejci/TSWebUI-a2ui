/**
 * The sidebar client preference (D15): one key, `tswebui-a2ui:sidebar`, holding the JSON
 * `{open, collapsed}`. All access goes through `appStorage`; reads and writes never throw.
 */
import { type AppStorage, appStorage, SIDEBAR_STORAGE_KEY } from "../../runtime/storage"

export type SidebarPreference = { readonly open: boolean; readonly collapsed: boolean }

/** Stored preference; fields that are missing or not booleans are left out. */
export function readSidebarPreference(
  storage: AppStorage = appStorage
): Partial<SidebarPreference> {
  try {
    const raw = storage.get(SIDEBAR_STORAGE_KEY)
    if (raw === null) return {}
    const parsed: unknown = JSON.parse(raw)
    if (parsed === null || typeof parsed !== "object" || Array.isArray(parsed)) return {}
    const { open, collapsed } = parsed as { open?: unknown; collapsed?: unknown }
    return {
      ...(typeof open === "boolean" ? { open } : {}),
      ...(typeof collapsed === "boolean" ? { collapsed } : {}),
    }
  } catch {
    return {}
  }
}

/** Stores the preference; failures are ignored. */
export function writeSidebarPreference(
  preference: SidebarPreference,
  storage: AppStorage = appStorage
): void {
  try {
    storage.set(
      SIDEBAR_STORAGE_KEY,
      JSON.stringify({ open: preference.open, collapsed: preference.collapsed })
    )
  } catch {
    // Storage is a preference only; a failure must never break the shell.
  }
}
