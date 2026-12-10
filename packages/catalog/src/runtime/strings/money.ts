/** `money` strings (MoneyField C49). New keys, catalog.md §7. */
import { defineStrings } from "./define"

export const moneyStrings = defineStrings(
  {
    currency: "Měna",
    currencyFor: "Měna – {label}",
    invalidAmount: "Zadejte platnou částku",
  },
  {
    currency: "Currency",
    currencyFor: "Currency – {label}",
    invalidAmount: "Enter a valid amount",
  }
)
