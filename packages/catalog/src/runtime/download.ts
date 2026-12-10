/**
 * Saves a text file on the person's machine. Ported from the Omnibus client.
 */

/** Saves a text file named `name` on the person's machine. */
export type FileSaver = (name: string, text: string) => void

/** The browser's saver: a Blob behind an object URL, clicked through an anchor's `download`. */
export const saveFile: FileSaver = (name, text) => {
  const url = URL.createObjectURL(new Blob([text], { type: "text/plain;charset=utf-8" }))
  const a = document.createElement("a")
  a.href = url
  a.download = name
  a.style.display = "none"
  document.body.appendChild(a)
  a.click()
  a.remove()
  setTimeout(() => URL.revokeObjectURL(url), 0)
}
