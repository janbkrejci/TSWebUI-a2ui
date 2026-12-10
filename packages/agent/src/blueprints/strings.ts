/** Library strings of the blueprints (D41), cs and en. */
import type { Language } from "../types"

export interface BlueprintStrings {
  readonly toastsLabel: string
  readonly toastsLabelOf: (title: string) => string
  readonly editTitle: (title: string) => string
  readonly createTitle: (title: string) => string
  readonly save: string
  readonly cancel: string
  readonly delete: string
  readonly confirmDeleteTitle: string
  readonly confirmDeleteText: string
  readonly saved: string
  readonly created: string
  readonly deleted: string
  readonly deleteSelected: string
  readonly confirmDeleteManyTitle: (count: number) => string
  readonly deletedMany: (count: number) => string
  readonly notFound: string
  readonly failed: (message: string) => string
}

export const STRINGS: Readonly<Record<Language, BlueprintStrings>> = {
  cs: {
    toastsLabel: "Oznámení aplikace",
    toastsLabelOf: (title) => `Oznámení: ${title}`,
    editTitle: (title) => `${title}: úprava`,
    createTitle: (title) => `${title}: nový záznam`,
    save: "Uložit",
    cancel: "Zrušit",
    delete: "Smazat",
    confirmDeleteTitle: "Smazat záznam?",
    confirmDeleteText: "Smazání nelze vrátit.",
    saved: "Záznam byl uložen.",
    created: "Záznam byl vytvořen.",
    deleted: "Záznam byl smazán.",
    deleteSelected: "Smazat vybrané",
    confirmDeleteManyTitle: (count) => `Smazat vybrané záznamy (${count})?`,
    deletedMany: (count) => `Smazané záznamy: ${count}.`,
    notFound: "Záznam neexistuje.",
    failed: (message) => `Akce se nezdařila: ${message}`,
  },
  en: {
    toastsLabel: "App notifications",
    toastsLabelOf: (title) => `Notifications: ${title}`,
    editTitle: (title) => `${title}: edit`,
    createTitle: (title) => `${title}: new record`,
    save: "Save",
    cancel: "Cancel",
    delete: "Delete",
    confirmDeleteTitle: "Delete the record?",
    confirmDeleteText: "Deleting cannot be undone.",
    saved: "The record was saved.",
    created: "The record was created.",
    deleted: "The record was deleted.",
    deleteSelected: "Delete selected",
    confirmDeleteManyTitle: (count) => `Delete ${count} selected records?`,
    deletedMany: (count) => `Records deleted: ${count}.`,
    notFound: "The record does not exist.",
    failed: (message) => `The action failed: ${message}`,
  },
}

export const blueprintStrings = (lang: Language): BlueprintStrings => STRINGS[lang]
