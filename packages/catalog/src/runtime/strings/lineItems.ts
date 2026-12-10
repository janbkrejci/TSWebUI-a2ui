/**
 * `lineItems` strings (LineItems C50): the row buttons, the grid headers, the polite
 * announcements of add, remove and move, the cell names and the implicit checks. `n` is a
 * 1-based row number or position; `minRows`, `maxRows`, `textMin` and `textMax` take `n` as a
 * plural argument in both languages.
 */
import { defineStrings } from "./define"

export const lineItemsStrings = defineStrings(
  {
    addRow: "Přidat řádek",
    removeRow: "Odebrat řádek {n}",
    moveRow: "Přesunout řádek {n}",
    moveHint: "Přetáhněte, nebo Alt+šipka nahoru / dolů",
    movedTo: "Řádek přesunut na pozici {n}",
    rowAdded: "Přidán řádek {n}",
    rowRemoved: "Odebrán řádek {n}",
    cellLabel: "{column}, řádek {n}",
    rowNumber: "Č.",
    move: "Přesun",
    actions: "Akce",
    empty: "Žádné řádky",
    minRows:
      "{n, plural, one {Zadejte alespoň # řádek} few {Zadejte alespoň # řádky} many {Zadejte alespoň # řádku} other {Zadejte alespoň # řádků}}",
    maxRows:
      "{n, plural, one {Zadejte nejvýše # řádek} few {Zadejte nejvýše # řádky} many {Zadejte nejvýše # řádku} other {Zadejte nejvýše # řádků}}",
    textMin:
      "{n, plural, one {Zadejte alespoň # znak} few {Zadejte alespoň # znaky} many {Zadejte alespoň # znaku} other {Zadejte alespoň # znaků}}",
    textMax:
      "{n, plural, one {Zadejte nejvýše # znak} few {Zadejte nejvýše # znaky} many {Zadejte nejvýše # znaku} other {Zadejte nejvýše # znaků}}",
    dateMin: "Nejdříve {date}",
    dateMax: "Nejpozději {date}",
    invalidNumber: "Zadejte platné číslo",
  },
  {
    addRow: "Add row",
    removeRow: "Remove row {n}",
    moveRow: "Move row {n}",
    moveHint: "Drag, or Alt+Arrow Up / Down",
    movedTo: "Row moved to position {n}",
    rowAdded: "Row {n} added",
    rowRemoved: "Row {n} removed",
    cellLabel: "{column}, row {n}",
    rowNumber: "No.",
    move: "Move",
    actions: "Actions",
    empty: "No rows",
    minRows: "{n, plural, one {Enter at least # row} other {Enter at least # rows}}",
    maxRows: "{n, plural, one {Enter at most # row} other {Enter at most # rows}}",
    textMin: "{n, plural, one {Enter at least # character} other {Enter at least # characters}}",
    textMax: "{n, plural, one {Enter at most # character} other {Enter at most # characters}}",
    dateMin: "At the earliest {date}",
    dateMax: "At the latest {date}",
    invalidNumber: "Enter a valid number",
  }
)
