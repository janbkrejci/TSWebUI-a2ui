import {
  ALIGN_VALUES,
  GAP_VALUES,
  JUSTIFY_VALUES,
  schema,
} from "@tswebui/schemas/components/Row/schema"
import { describeFlexContainer } from "./flexSuite"
import RowDefinition from "./index"

describeFlexContainer({
  name: "Row",
  axis: "row",
  definition: RowDefinition,
  schema,
  enums: { justify: JUSTIFY_VALUES, align: ALIGN_VALUES, gap: GAP_VALUES },
  fullLabel: "Toolbar",
  fullTexts: ["Invoices", "12 open", "Updated today"],
  minimalTexts: ["Left", "Right"],
})
