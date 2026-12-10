/**
 * `kanban` strings. New keys, catalog.md §7. `board` names the board group and `count` the
 * column count badge (B44: no hard-coded English). `count` is a plural in en too, so both
 * languages declare `n` as a plural argument. `moveUp` and `moveDown` are the reorder items of
 * the move menu; `more` labels a column's "Load more" button.
 */
import { defineStrings } from "./define"

export const kanbanStrings = defineStrings(
  {
    empty: "Žádné karty",
    move: "Přesunout {t}",
    moveTo: "Přesunout {t} do",
    moveUp: "Posunout nahoru",
    moveDown: "Posunout dolů",
    board: "Kanbanová tabule",
    count: "{n, plural, one {# karta} few {# karty} many {# karty} other {# karet}}",
    more: "Načíst další",
  },
  {
    empty: "No cards",
    move: "Move {t}",
    moveTo: "Move {t} to",
    moveUp: "Move up",
    moveDown: "Move down",
    board: "Kanban board",
    count: "{n, plural, one {# card} other {# cards}}",
    more: "Load more",
  }
)
