/** `chart` strings. New keys, catalog.md §7. */
import { defineStrings } from "./define"

export const chartStrings = defineStrings(
  {
    empty: "Žádná data",
    series: "Řada {n}",
    summary: "Graf ({kind})",
    kindLine: "spojnicový",
    kindArea: "plošný",
    kindBar: "sloupcový",
    kindDonut: "prstencový",
    summaryTotal: "{summary}, celkem {total}",
    explore: "{summary}. Hodnoty procházejte šipkami.",
    item: "Položka {n}",
    label: "Popisek",
    value: "Hodnota",
    share: "Podíl",
  },
  {
    empty: "No data",
    series: "Series {n}",
    summary: "{kind} chart",
    kindLine: "line",
    kindArea: "area",
    kindBar: "bar",
    kindDonut: "donut",
    summaryTotal: "{summary}, total {total}",
    explore: "{summary}. Use the arrow keys to browse the values.",
    item: "Item {n}",
    label: "Label",
    value: "Value",
    share: "Share",
  }
)
