import { defineComponent } from "@tswebui/renderer/react"
import { LazyWindow } from "./LazyWindow"

export default defineComponent({ name: "Window", impl: LazyWindow })
