import { type Static, Type } from "typebox"
import {
  ActionRef,
  ChildList,
  componentSchema,
  DataBinding,
  DynamicString,
  IconName,
} from "../../schema/common"
import { TOP_BAR_DEFAULTS } from "./constants"

export * from "./constants"

/** One item of the TopBar account menu. */
const TopBarAccountItem = Type.Object(
  {
    id: Type.String({
      description: "Stable id of the item (data-item-id); tests and tools find the item by it.",
    }),
    label: DynamicString({ description: "Text of the item." }),
    icon: Type.Optional(IconName({ description: "Icon before the text." })),
    action: ActionRef({ description: "Dispatched when the item is chosen." }),
  },
  { additionalProperties: false, description: "An item of the account menu." }
)

/** Props of TopBar (catalog.md C44). */
export const TopBarProps = Type.Object(
  {
    component: Type.Literal("TopBar"),
    title: Type.Optional(
      DynamicString({
        description:
          "Application name shown next to the logo graphic, truncated when space is short. Also the accessible name of the home button.",
      })
    ),
    logo: Type.Optional(
      Type.Object(
        {
          imageUrl: Type.Optional(
            DynamicString({
              description: "URL of the logo image (http, https or data:image). Wins over icon.",
            })
          ),
          icon: Type.Optional(
            IconName({ description: "Icon shown as the logo graphic when no imageUrl is set." })
          ),
        },
        {
          additionalProperties: false,
          description:
            "Logo graphic shown before the title: an image URL or an icon name. The logo of the client's skin wins over the icon and shows also without this prop.",
        }
      )
    ),
    homeAction: Type.Optional(
      ActionRef({
        description:
          "Makes the logo and title a button that fires this action, for example to navigate home. Set a title so the button has an accessible name.",
      })
    ),
    start: Type.Optional(
      ChildList({
        description: "Components on the left, after the sidebar trigger and the logo.",
      })
    ),
    center: Type.Optional(
      ChildList({
        description:
          "Components in the middle, centred in the remaining space (for example a search field).",
      })
    ),
    end: Type.Optional(
      ChildList({
        description:
          "Components on the right, before the connection status and the built-in toggles.",
      })
    ),
    centerCollapse: Type.Optional(
      Type.Boolean({
        default: TOP_BAR_DEFAULTS.centerCollapse,
        description:
          "Ext. A search center: its children fill a column up to 36rem wide. Below 768 px the center slot hides behind a search icon in the end slot. The icon, or a center field's shortcut, opens the center over the whole bar; Escape or the close button closes it.",
      })
    ),
    narrowHidden: Type.Optional(
      Type.Array(Type.String(), {
        description:
          "Ext. Ids of start, center or end children hidden below 768 px, for example a company picker that the account menu repeats on a narrow window. The children stay in their slot; this only hides them.",
      })
    ),
    account: Type.Optional(
      Type.Object(
        {
          name: DynamicString({
            description:
              "Full name of the signed-in person; the avatar shows its initials on a colour derived from it.",
          }),
          login: Type.Optional(DynamicString({ description: "Login, shown under the name." })),
          detail: Type.Optional(
            DynamicString({ description: "A muted line under the login, for example the roles." })
          ),
          imageUrl: Type.Optional(
            DynamicString({
              description: "Photo of the person (http, https or data:image); else the initials.",
            })
          ),
          items: Type.Optional(
            Type.Array(TopBarAccountItem, { description: "Menu items after the header, in order." })
          ),
          company: Type.Optional(
            Type.Object(
              {
                label: DynamicString({ description: "Heading of the company group." }),
                options: DataBinding({
                  description: "Path of the companies: an array of { value, label }.",
                }),
                value: DataBinding({
                  description: "Two-way: path of the chosen company's value.",
                }),
                changeAction: Type.Optional(
                  ActionRef({
                    description:
                      "Fired after a choice is written to value; the context adds `value`, as a Select's changeAction does.",
                  })
                ),
              },
              {
                additionalProperties: false,
                description:
                  "A company choice shown in the menu only below 768 px, where the bar hides its own picker (narrowHidden).",
              }
            )
          ),
          signOut: Type.Optional(
            Type.Object(
              {
                id: Type.String({ description: "Stable id of the item (data-item-id)." }),
                label: DynamicString({ description: "Text of the item." }),
                action: ActionRef({ description: "Dispatched when the item is chosen." }),
              },
              {
                additionalProperties: false,
                description: "The last item, after a separator.",
              }
            )
          ),
        },
        {
          additionalProperties: false,
          description:
            "Ext. Account menu: an avatar button with initials at the end of the bar. Its menu holds a header (name, login, detail), the items, the language and theme choices (instead of the standalone toggles when showLocaleToggle or showThemeToggle is set), the company choice on a narrow window, a separator and signOut.",
        }
      )
    ),
    showSidebarTrigger: Type.Optional(
      Type.Boolean({
        default: TOP_BAR_DEFAULTS.showSidebarTrigger,
        description:
          "Show a menu button that opens and closes the sidebar. It appears only when the TopBar is the topBar of an AppShell that has a sidebar.",
      })
    ),
    showThemeToggle: Type.Optional(
      Type.Boolean({
        default: TOP_BAR_DEFAULTS.showThemeToggle,
        description:
          "Show a built-in dropdown to pick the Light, Dark or System theme (with account set, a group in the account menu instead). The theme stays on the client.",
      })
    ),
    showLocaleToggle: Type.Optional(
      Type.Boolean({
        default: TOP_BAR_DEFAULTS.showLocaleToggle,
        description:
          "Show a built-in dropdown with flags to pick the language (Česky or English); with account set, a group in the account menu instead. The locale is a client store; bind locale to let the server set it.",
      })
    ),
    locale: Type.Optional(
      DataBinding({
        description:
          'Two-way: path of the client language, "cs" or "en". When the server writes it, the client switches to that language without firing localeChangeAction; a change in the built-in toggle writes the new language there and then fires localeChangeAction. Other values are ignored.',
      })
    ),
    timeZone: Type.Optional(
      DataBinding({
        description:
          "Path of the client time zone (IANA, e.g. `Europe/Prague`). When the server writes it, the client formats and parses date-times in that zone; invalid values are ignored. Read it with getTimeZone.",
      })
    ),
    height: Type.Optional(
      Type.Number({
        default: TOP_BAR_DEFAULTS.height,
        minimum: 0,
        description: "Height of the bar in px. Default 56.",
      })
    ),
    bordered: Type.Optional(
      Type.Boolean({
        default: TOP_BAR_DEFAULTS.bordered,
        description: "Draw a bottom border.",
      })
    ),
    showConnectionStatus: Type.Optional(
      Type.Boolean({
        default: TOP_BAR_DEFAULTS.showConnectionStatus,
        description:
          "Show the state of the connection to the agent. Nothing is visible while connecting or online; while reconnecting or offline a labelled pill appears. The change is announced to screen readers.",
      })
    ),
    themeChangeAction: Type.Optional(
      ActionRef({
        description:
          'Fired after the user changes the theme with the built-in toggle. The context adds nothing; read the theme with {"@call": "getTheme"}.',
      })
    ),
    localeChangeAction: Type.Optional(
      ActionRef({
        description:
          'Fired after the user changes the language with the built-in toggle, so the agent can resend content in the new language. Typical context: {"locale": {"@call": "getLocale"}}.',
      })
    ),
  },
  {
    description:
      "Application top bar, sticky at the top: sidebar trigger, logo and title, start, center and end slots, connection status, optional theme and language toggles and an optional account menu. Use it as the topBar of an AppShell.",
  }
)

export type TopBarDef = Static<typeof TopBarProps>

export const schema = componentSchema(TopBarProps, { allowedParents: ["AppShell"] })
