/**
 * `dnd` strings: the grip of a drag-and-drop Column (catalog.md C11) and the polite
 * announcement of a requested move. `movedTo` takes the 1-based target position `n`.
 */
import { defineStrings } from "./define"

export const dndStrings = defineStrings(
  {
    handle: "Přesunout",
    handleHint: "Přetáhněte, nebo Alt+šipka nahoru / dolů",
    movedTo: "Přesun na pozici {n}",
    movedUp: "Přesun nahoru",
    movedDown: "Přesun dolů",
  },
  {
    handle: "Move",
    handleHint: "Drag, or Alt+Arrow Up / Down",
    movedTo: "Moving to position {n}",
    movedUp: "Moving up",
    movedDown: "Moving down",
  }
)
