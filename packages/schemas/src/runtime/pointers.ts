/** The reserved data paths an agent writes to move the client; the frontend reads and clears them. */

/**
 * The reserved data path an agent writes a client path to (a string starting with "/") so the
 * frontend navigates there with `follow` (amends D43: the agent may move the URL; the client still
 * reports every change it makes itself). The frontend deletes the value after reading it, so a
 * later write of the same path is followed again.
 */
export const NAVIGATE_POINTER = "/$navigate"

/**
 * The reserved data path an agent writes a same-origin absolute path to (a string starting with
 * "/", not "//", with no "\\" and no control characters) so the frontend leaves the app for it
 * with a full page load (`location.assign`): a sign-in at an identity provider, say, which
 * starts on a server route and ends with a redirect. The path is not below the app's base: it is
 * the server's. The frontend deletes the value after reading it, so a later write of the same path
 * loads again; any other value is ignored (`isLoadablePath`).
 */
export const LOAD_POINTER = "/$load"
