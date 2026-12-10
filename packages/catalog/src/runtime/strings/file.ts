/** `file` strings. File strings moved from the TSWebUI `form` namespace (`locale/cs.ts` + `en.ts`), plus new keys from catalog.md §7. */
import { defineStrings } from "./define"

export const fileStrings = defineStrings(
  {
    fileUpload: "Nahrání souboru",
    dropFiles: "Přetáhněte soubory sem nebo klikněte pro nahrání",
    dropFile: "Přetáhněte soubor sem nebo klikněte pro nahrání",
    addFiles: "Přidat soubory",
    addFile: "Přidat soubor",
    tooLarge: "Soubor {name} je větší než {size}",
    tooMany:
      "{n, plural, one {Lze nahrát nejvýše # soubor} few {Lze nahrát nejvýše # soubory} many {Lze nahrát nejvýše # souboru} other {Lze nahrát nejvýše # souborů}}",
    uploadFailed: "Nahrání selhalo",
    retry: "Zkusit znovu",
    cancelUpload: "Zrušit nahrávání",
    uploadPending: "Počkejte na dokončení nahrávání",
    changeImage: "Změnit",
    removeImage: "Odebrat",
  },
  {
    fileUpload: "File upload",
    dropFiles: "Drop files here or click to upload",
    dropFile: "Drop file here or click to upload",
    addFiles: "Add files",
    addFile: "Add file",
    tooLarge: "File {name} is larger than {size}",
    tooMany:
      "{n, plural, one {At most # file can be uploaded} other {At most # files can be uploaded}}",
    uploadFailed: "Upload failed",
    retry: "Retry",
    cancelUpload: "Cancel upload",
    uploadPending: "Wait until the upload finishes",
    changeImage: "Change",
    removeImage: "Remove",
  }
)
