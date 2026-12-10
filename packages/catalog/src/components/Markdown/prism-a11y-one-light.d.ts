// @types/react-syntax-highlighter 15.5.13 does not declare this style of react-syntax-highlighter
// 16.x; the light code theme uses it because prism oneLight fails WCAG AA contrast (axe).
declare module "react-syntax-highlighter/dist/esm/styles/prism/a11y-one-light" {
  import type { CSSProperties } from "react"

  const style: { readonly [key: string]: CSSProperties }
  export default style
}
