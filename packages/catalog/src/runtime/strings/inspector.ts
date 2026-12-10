/**
 * `inspector` strings of the protocol inspector (`apps/client/src/inspector/`). Seeded from the
 * UI texts of the Omnibus inspector, extended by the "Errors" filter.
 */
import { defineStrings } from "./define"

export const inspectorStrings = defineStrings(
  {
    title: "Inspektor protokolu",
    clear: "Vymazat log",
    close: "Zavřít inspektor",
    closeHint: "Zavřít inspektor (Esc)",
    filterDirection: "Filtrovat podle směru",
    all: "Vše",
    server: "Server",
    client: "Klient",
    local: "Lokální",
    errors: "Chyby",
    data: "Data",
    empty: "Zatím žádný provoz.",
    legendServer: "server → klient: aktualizace UI",
    legendClient: "klient → server: akce a chybové zprávy",
    legendLocal: "lokální: vazby a functionCall (nikdy se neodesílají)",
    legendErrors: "chyby: odmítnuté zprávy a odeslané chyby",
  },
  {
    title: "Protocol inspector",
    clear: "Clear log",
    close: "Close inspector",
    closeHint: "Close inspector (Esc)",
    filterDirection: "Filter by direction",
    all: "All",
    server: "Server",
    client: "Client",
    local: "Local",
    errors: "Errors",
    data: "Data",
    empty: "No traffic yet.",
    legendServer: "server → client: UI updates",
    legendClient: "client → server: actions and error messages",
    legendLocal: "local: bindings and functionCalls (never sent)",
    legendErrors: "errors: rejected messages and sent errors",
  }
)
