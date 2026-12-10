/**
 * The pages of the showcase (KD1): an overview and one page per public component, built from the
 * catalog's schemas and examples. A new component folder gets its page without an edit here.
 */
import type { ShellPage } from "@tswebui/agent/blueprints/shellApp"
import type { Language } from "@tswebui/agent/types"
import type { ComponentDef } from "@tswebui/protocol/types"
import {
  componentsOf,
  descriptionOf,
  firstSentence,
  type PropsTableLabels,
  propsTable,
  type ReferenceComponent,
} from "@tswebui/schemas/agent/buildAgentReference"
import type { ComponentExample } from "@tswebui/schemas/build/exampleSet"
import { loadExamples } from "@tswebui/schemas/build/examples"
import { discoverSchemas } from "@tswebui/schemas/discover"
import { ICON_NAMES } from "@tswebui/schemas/schema/common"

/** The action of an icon on the Icon page; its context has the `name`. */
export const COPY_ICON_NAME = "copyIconName"

interface Texts {
  readonly overview: string
  readonly intro: string
  readonly component: string
  readonly props: string
  readonly icons: string
  readonly commonProps: string
  /** On the AddressAutocomplete page of the static build. */
  readonly sampleAddresses: string
  /** Tab titles of the examples every component has; another one shows its file name. */
  readonly examples: Readonly<Record<string, string>>
  readonly table: PropsTableLabels
}

const TEXTS: Readonly<Record<Language, Texts>> = {
  cs: {
    overview: "Přehled",
    intro:
      "Každá komponenta katalogu má stránku s živou ukázkou, jejím JSON a tabulkou vlastností.",
    component: "Komponenta",
    props: "Vlastnosti",
    icons: "Ikony",
    commonProps:
      "Každá komponenta má navíc společné vlastnosti `id`, `@accessibility`, `visible` a v Row a Column také `weight`.",
    sampleAddresses:
      "Tato stránka nemá server, proto hledá jen v několika ukázkových adresách, například Dlouhá nebo Na Petřinách.",
    examples: { minimal: "Minimální", full: "Úplná", surface: "Plocha" },
    table: {
      prop: "Vlastnost",
      type: "Typ",
      required: "Povinná",
      default: "Výchozí",
      description: "Popis",
      yes: "ano",
      no: "ne",
      none: "Žádné vlastnosti kromě společných.",
    },
  },
  en: {
    overview: "Overview",
    intro: "Every catalog component has a page with a live example, its JSON and a props table.",
    component: "Component",
    props: "Props",
    icons: "Icons",
    commonProps:
      "Every component also has the common props `id`, `@accessibility`, `visible` and, inside Row and Column, `weight`.",
    sampleAddresses:
      "This page has no server, so it searches only a few sample addresses, for example Dlouhá or Na Petřinách.",
    examples: { minimal: "Minimal", full: "Full", surface: "Surface" },
    table: {
      prop: "Prop",
      type: "Type",
      required: "Required",
      default: "Default",
      description: "Description",
      yes: "yes",
      no: "no",
      none: "No own props besides the common ones.",
    },
  },
}

/** The examples in reading order: minimal, full, then the others by name. */
function inReadingOrder(examples: readonly ComponentExample[]): ComponentExample[] {
  const rank = ({ name }: ComponentExample): number =>
    name === "minimal" ? 0 : name === "full" ? 1 : 2
  return [...examples].sort((a, b) => rank(a) - rank(b))
}

function overviewContent(
  components: readonly ReferenceComponent[],
  lang: Language
): ComponentDef[] {
  const t = TEXTS[lang]
  const rows = components.map(
    (component) =>
      `| ${component.name} | ${firstSentence(descriptionOf(component)).replaceAll("|", "\\|")} |`
  )
  return [
    { id: "overview", component: "Column", gap: "md", children: ["overviewTitle", "overviewText"] },
    { id: "overviewTitle", component: "Text", text: `## ${t.overview}` },
    {
      id: "overviewText",
      component: "Markdown",
      content: [
        `${t.intro} ${t.commonProps}`,
        "",
        `| ${t.component} | ${t.table.description} |`,
        "|---|---|",
        ...rows,
      ].join("\n"),
    },
  ]
}

/** Every icon of the catalog; its name is the tooltip and a click copies it. */
function iconGallery(id: (part: string) => string, title: string): ComponentDef[] {
  return [
    {
      id: id("gallery"),
      component: "Column",
      gap: "sm",
      children: [id("iconsTitle"), id("icons")],
    },
    { id: id("iconsTitle"), component: "Text", text: `### ${title}` },
    {
      id: id("icons"),
      component: "Row",
      gap: "xs",
      wrap: true,
      children: ICON_NAMES.map((name) => id(`button_${name}`)),
    },
    ...ICON_NAMES.flatMap((name): ComponentDef[] => [
      {
        id: id(`button_${name}`),
        component: "Button",
        size: "icon",
        variant: "borderless",
        tooltip: name,
        child: id(`icon_${name}`),
        action: { event: { name: COPY_ICON_NAME, context: { name } } },
      },
      { id: id(`icon_${name}`), component: "Icon", name },
    ]),
  ]
}

/** Ids start with the component name, so no state (the active tab) passes between pages. */
function componentContent(
  component: ReferenceComponent,
  examples: readonly ComponentExample[],
  lang: Language
): ComponentDef[] {
  const t = TEXTS[lang]
  const { name } = component
  const id = (part: string): string => `${name}_${part}`
  const gallery = name === "Icon" ? iconGallery(id, t.icons) : []
  const notice: ComponentDef[] =
    name === "AddressAutocomplete" && import.meta.env.PROD
      ? [{ id: id("notice"), component: "Alert", variant: "information", text: t.sampleAddresses }]
      : []
  return [
    {
      id: id("page"),
      component: "Column",
      gap: "md",
      children: [
        id("title"),
        id("description"),
        ...notice.map((def) => def.id),
        ...gallery.slice(0, 1).map((def) => def.id),
        id("examples"),
        id("propsTitle"),
        id("props"),
      ],
    },
    { id: id("title"), component: "Text", text: `## ${name}` },
    { id: id("description"), component: "Markdown", content: descriptionOf(component) },
    ...notice,
    ...gallery,
    {
      id: id("examples"),
      component: "Tabs",
      tabs: examples.map((example, index) => ({
        title: t.examples[example.name] ?? example.name,
        child: id(`example${index}`),
      })),
    },
    ...examples.flatMap((example, index): ComponentDef[] => [
      {
        id: id(`example${index}`),
        component: "Column",
        gap: "md",
        children: [id(`live${index}`), id(`json${index}`)],
      },
      { id: id(`live${index}`), component: "ShowcaseExample", name, example: example.name },
      {
        id: id(`json${index}`),
        component: "Markdown",
        content: `\`\`\`json\n${JSON.stringify(example.messages, null, 2)}\n\`\`\``,
      },
    ]),
    { id: id("propsTitle"), component: "Text", text: `### ${t.props}` },
    { id: id("props"), component: "Markdown", content: propsTable(component, t.table).join("\n") },
  ]
}

/** The overview and one page per public component, with the component name as its path. */
export function showcasePages(): ShellPage[] {
  const schemas = discoverSchemas()
  const components = componentsOf(schemas)
  const examples = loadExamples(schemas)
  return [
    {
      id: "overview",
      path: "/",
      title: { cs: TEXTS.cs.overview, en: TEXTS.en.overview },
      icon: "home",
      content: (lang) => overviewContent(components, lang),
    },
    ...components.map((component): ShellPage => {
      const own = inReadingOrder(examples.filter((example) => example.component === component.name))
      return {
        id: component.name,
        path: `/${component.name}`,
        title: component.name,
        content: (lang) => componentContent(component, own, lang),
      }
    }),
  ]
}
