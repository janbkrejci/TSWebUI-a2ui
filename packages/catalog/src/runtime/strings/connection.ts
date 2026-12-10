/** `connection` strings. New keys, catalog.md §7. */
import { defineStrings } from "./define"

export const connectionStrings = defineStrings(
  {
    connecting: "Připojování",
    online: "Připojeno",
    reconnecting: "Obnovování spojení",
    offline: "Odpojeno",
    networkError: "Chyba sítě, požadavek se nepodařilo odeslat",
  },
  {
    connecting: "Connecting",
    online: "Online",
    reconnecting: "Reconnecting",
    offline: "Offline",
    networkError: "Network error, the request could not be sent",
  }
)
