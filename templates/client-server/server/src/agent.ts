/**
 * The agent of this app. It runs on the server (`createAgentApp`); the web app connects to it
 * over SSE and POST (`httpConnection`). The same file runs in the browser too (client-only).
 */
import { crudResource } from "@tswebui/agent/blueprints/crudResource"
import { memorySource } from "@tswebui/agent/blueprints/dataSource"
import { shellApp } from "@tswebui/agent/blueprints/shellApp"

const customers = memorySource({
  rows: [
    { id: "1", name: "Alena Nováková", email: "alena@example.com", city: "Praha", active: true },
    { id: "2", name: "Boris Dvořák", email: "boris@example.com", city: "Brno", active: false },
    { id: "3", name: "Cecílie Malá", email: "cecilie@example.com", city: "Ostrava", active: true },
  ],
})

export const agent = shellApp({
  title: { cs: "Moje aplikace", en: "My app" },
  logo: "dashboard",
  pages: [
    {
      id: "home",
      title: { cs: "Domů", en: "Home" },
      icon: "home",
      content: (lang) => [
        {
          id: "pageHome",
          component: "Card",
          title: lang === "cs" ? "Vítejte" : "Welcome",
          child: "pageHomeText",
        },
        {
          id: "pageHomeText",
          component: "Text",
          text:
            lang === "cs"
              ? "Celé UI posílá agent v server/src/agent.ts. Upravte ho a stránka se změní."
              : "The agent in server/src/agent.ts sends the whole UI. Change it and the page changes.",
        },
      ],
    },
    {
      id: "customers",
      title: { cs: "Zákazníci", en: "Customers" },
      icon: "list",
      agent: crudResource({
        name: "customers",
        title: { cs: "Zákazníci", en: "Customers" },
        source: customers,
        fields: [
          { key: "name", label: { cs: "Jméno", en: "Name" }, required: true },
          { key: "email", label: "E-mail", type: "email" },
          { key: "city", label: { cs: "Město", en: "City" } },
          { key: "active", label: { cs: "Aktivní", en: "Active" }, type: "boolean" },
        ],
      }),
    },
  ],
})
