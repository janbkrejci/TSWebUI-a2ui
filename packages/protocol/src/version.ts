import { PROTOCOL_VERSION } from "./constants"

/**
 * The refusal of a message whose `version` is present and not the accepted one; `undefined` when
 * the version is accepted or missing (a missing one is the schema's error). Pure, no Ajv, so the
 * validator, the renderer's store and the agent kit share it.
 */
export function unsupportedVersion(message: unknown): string | undefined {
  if (typeof message !== "object" || message === null || Array.isArray(message)) return undefined
  if (!("version" in message) || message.version === PROTOCOL_VERSION) return undefined
  return `Unsupported protocol version '${String(message.version)}'`
}
