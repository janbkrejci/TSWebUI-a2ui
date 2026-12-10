import { type Static, Type } from "typebox"
import { ActionRef, componentSchema, DataBinding, DynamicString, Tone } from "../../schema/common"

const id = (description: string) => Type.Union([Type.String(), Type.Number()], { description })

/** One board column (catalog.md C37 `columns` entry). */
export const KanbanColumnDef = Type.Object(
  {
    id: id(
      "Unique column id. Cards reference it in `column`; moveAction receives it as `from` and `to`."
    ),
    label: DynamicString({
      description: "Column heading; also the accessible name of the column.",
    }),
    tone: Type.Optional(Tone({ description: "Colour of the dot before the heading." })),
    total: Type.Optional(
      Type.Union([Type.Integer({ minimum: 0 }), Type.String()], {
        description:
          'Number of records of the column on the server, shown in the heading pill instead of the count of shown cards (a string such as "1000+" is shown as is).',
      })
    ),
    more: Type.Optional(
      Type.Boolean({
        description:
          "Draw the moreAction button under the column's cards (the server has further cards of the column).",
      })
    ),
  },
  {
    additionalProperties: true,
    description:
      "A board column. Any further keys are kept and reachable through relative paths in moreAction when `columns` is bound (for example a server's paging cursor).",
  }
)

/** One card (catalog.md C37 `cards` entry). */
export const KanbanCardDef = Type.Object(
  {
    id: id("Unique card id; moveAction and openAction receive it as `card`."),
    column: id("Id of the column the card is in."),
    title: Type.String({ description: "Title of the card." }),
    subtitle: Type.Optional(Type.String({ description: "Secondary text under the title." })),
    badge: Type.Optional(
      Type.Union([Type.String(), Type.Number()], {
        description: "Short text or number shown in a pill on the card.",
      })
    ),
  },
  {
    additionalProperties: true,
    description:
      "A card. Any further keys are kept and reachable through relative paths in the actions when `cards` is bound.",
  }
)

/** Props of Kanban (catalog.md C37). */
export const KanbanProps = Type.Object(
  {
    component: Type.Literal("Kanban"),
    columns: Type.Union([Type.Array(KanbanColumnDef), DataBinding()], {
      description: "Columns of the board, rendered in order. A list or a binding to a data path.",
    }),
    cards: Type.Union(
      [
        DataBinding(),
        Type.Array(KanbanCardDef),
        Type.Record(Type.String(), Type.Array(KanbanCardDef)),
      ],
      {
        description:
          'Cards of the board, in array order within each column (the server reorders a column by reordering this array). Either one array, or an object of card arrays (pages): the board shows their concatenation in the object\'s key order, so a server appends a page by writing one new key. Bind it to a data path (for example {"@path": "/board/cards"}) so relative paths in the actions resolve against the card. Cards whose column matches no column are not shown.',
      }
    ),
    moveAction: Type.Optional(
      ActionRef({
        description:
          'Fired when a card is moved (drag and drop, the move menu or Alt+Arrow keys). The context gets `card`, `from` and `to` (ids) and `index` added. `index` is the 0-based position the card should take among the shown cards of the target column, counted without the moved card. A drop takes the position under the pointer; a move to another column through the menu or Alt+ArrowLeft/ArrowRight appends at the end (`index` = the card count of that column); "Move up"/"Move down" in the menu and Alt+ArrowUp/ArrowDown reorder within the column (`from` equals `to`). Moving is possible only when this is set. The card shows at the target position until the answer arrives; the server must update `cards` (column and array order) to keep it there. With `cards` bound, relative paths resolve against the moved card (for example {"@path": "title"}).',
      })
    ),
    openAction: Type.Optional(
      ActionRef({
        description:
          "Fired on a card click. The context gets `card` (the card id) added. With `cards` bound, relative paths resolve against the clicked card.",
      })
    ),
    moreAction: Type.Optional(
      ActionRef({
        description:
          'Fired by a column\'s "Load more" button, drawn under the cards of a column with `more: true`. The context gets `column` (the column id) added. With `columns` bound, relative paths resolve against the column (for example {"@path": "after"}). The button is disabled while the dispatch is in flight.',
      })
    ),
    moreText: Type.Optional(
      DynamicString({
        description: 'Label of the "Load more" button. Default: the library text "Load more".',
      })
    ),
    emptyText: Type.Optional(
      DynamicString({
        description: 'Text shown in a column without cards. Default: the library text "No cards".',
      })
    ),
  },
  {
    description:
      "Kanban board: columns of cards. Cards move between columns and reorder within a column by drag and drop, a per-card move menu or Alt+Arrow keys, each firing moveAction with the target column and position; a click fires openAction. The server decides: a move stays only when the server updates `cards`.",
  }
)

export type KanbanDef = Static<typeof KanbanProps>

export const schema = componentSchema(KanbanProps)
