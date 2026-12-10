/**
 * Entry of the standalone custom element bundle (D42): importing it registers `<tswebui-app>`.
 * The kit build bundles it with React for pages without a React app.
 */
import { defineA2UIElement } from "./element"

defineA2UIElement()
