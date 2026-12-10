/// <reference types="node" />
import { existsSync, readdirSync, readFileSync } from "node:fs"
import { dirname, join } from "node:path"
import { fileURLToPath } from "node:url"
import { act, render, screen, waitFor } from "@testing-library/react"
import type { ReactElement } from "react"
import { toast } from "sonner"
import { afterEach, beforeEach, describe, expect, it, type MockInstance, vi } from "vitest"
import { axe } from "vitest-axe"
import { setThemePreference } from "../runtime/theme"
import { Accordion, AccordionContent, AccordionItem, AccordionTrigger } from "./accordion"
import { Alert, AlertDescription, AlertTitle } from "./alert"
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "./alert-dialog"
import { Badge } from "./badge"
import { Button } from "./button"
import { Calendar } from "./calendar"
import { Card, CardContent, CardDescription, CardFooter, CardHeader, CardTitle } from "./card"
import { Checkbox } from "./checkbox"
import {
  Command,
  CommandDialog,
  CommandEmpty,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
} from "./command"
import { Dialog, DialogContent, DialogDescription, DialogPortal, DialogTitle } from "./dialog"
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "./dropdown-menu"
import { Input } from "./input"
import { Label } from "./label"
import { Popover, PopoverContent, PopoverTrigger } from "./popover"
import { PortalContainerProvider } from "./portal-container"
import { RadioGroup, RadioGroupItem } from "./radio-group"
import { ScrollArea } from "./scroll-area"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "./select"
import { Separator } from "./separator"
import { Slider } from "./slider"
import { Toaster } from "./sonner"
import { Switch } from "./switch"
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "./table"
import { Tabs, TabsContent, TabsList, TabsTrigger } from "./tabs"
import { Textarea } from "./textarea"
import { Toggle } from "./toggle"
import { ToggleGroup, ToggleGroupItem } from "./toggle-group"
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from "./tooltip"

let errorSpy: MockInstance<typeof console.error>

beforeEach(() => {
  errorSpy = vi.spyOn(console, "error")
})

afterEach(() => {
  errorSpy.mockRestore()
})

const dialogTree = (
  <Dialog open>
    <DialogContent>
      <DialogTitle>Dialog title</DialogTitle>
      <DialogDescription>Dialog description</DialogDescription>
    </DialogContent>
  </Dialog>
)

const cases: Array<[name: string, tree: ReactElement, find: () => HTMLElement]> = [
  [
    "accordion",
    <Accordion key="a" type="single" collapsible>
      <AccordionItem value="one">
        <AccordionTrigger>Section</AccordionTrigger>
        <AccordionContent>Body</AccordionContent>
      </AccordionItem>
    </Accordion>,
    () => screen.getByRole("button", { name: "Section" }),
  ],
  [
    "alert",
    <Alert key="a">
      <AlertTitle>Heads up</AlertTitle>
      <AlertDescription>Text</AlertDescription>
    </Alert>,
    () => screen.getByRole("alert"),
  ],
  [
    "alert-dialog",
    <AlertDialog key="a" open>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>Sure?</AlertDialogTitle>
          <AlertDialogDescription>Cannot be undone</AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel>Cancel</AlertDialogCancel>
          <AlertDialogAction>OK</AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>,
    () => screen.getByRole("alertdialog"),
  ],
  ["badge", <Badge key="a">New</Badge>, () => screen.getByText("New")],
  ["button", <Button key="a">Save</Button>, () => screen.getByRole("button", { name: "Save" })],
  ["calendar", <Calendar key="a" mode="single" />, () => screen.getByRole("grid") as HTMLElement],
  [
    "card",
    <Card key="a">
      <CardHeader>
        <CardTitle>Title</CardTitle>
        <CardDescription>Desc</CardDescription>
      </CardHeader>
      <CardContent>Content</CardContent>
      <CardFooter>Footer</CardFooter>
    </Card>,
    () => screen.getByText("Content"),
  ],
  [
    "checkbox",
    <Checkbox key="a" aria-label="Agree" />,
    () => screen.getByRole("checkbox", { name: "Agree" }),
  ],
  [
    "command",
    <Command key="a">
      <CommandInput placeholder="Search" />
      <CommandList>
        <CommandEmpty>Nothing</CommandEmpty>
        <CommandGroup heading="Group">
          <CommandItem>Item one</CommandItem>
        </CommandGroup>
      </CommandList>
    </Command>,
    () => screen.getByText("Item one"),
  ],
  [
    "command-dialog",
    <CommandDialog key="a" open title="Palette" description="Run a command">
      <CommandInput placeholder="Search" />
      <CommandList>
        <CommandItem>Dialog item</CommandItem>
      </CommandList>
    </CommandDialog>,
    () => screen.getByText("Dialog item"),
  ],
  ["dialog", dialogTree, () => screen.getByRole("dialog")],
  [
    "dropdown-menu",
    <DropdownMenu key="a" open>
      <DropdownMenuTrigger>Menu</DropdownMenuTrigger>
      <DropdownMenuContent>
        <DropdownMenuItem>Entry</DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>,
    () => screen.getByRole("menuitem", { name: "Entry" }),
  ],
  ["input", <Input key="a" aria-label="Name" />, () => screen.getByRole("textbox")],
  ["label", <Label key="a">Label text</Label>, () => screen.getByText("Label text")],
  [
    "popover",
    <Popover key="a" open>
      <PopoverTrigger>Open</PopoverTrigger>
      <PopoverContent>Popover body</PopoverContent>
    </Popover>,
    () => screen.getByText("Popover body"),
  ],
  [
    "radio-group",
    <RadioGroup key="a" defaultValue="a" aria-label="Choice">
      <RadioGroupItem value="a" aria-label="A" />
      <RadioGroupItem value="b" aria-label="B" />
    </RadioGroup>,
    () => screen.getByRole("radiogroup"),
  ],
  ["scroll-area", <ScrollArea key="a">Scrolled</ScrollArea>, () => screen.getByText("Scrolled")],
  [
    "select",
    <Select key="a" defaultOpen defaultValue="one">
      <SelectTrigger aria-label="Pick">
        <SelectValue />
      </SelectTrigger>
      <SelectContent>
        <SelectItem value="one">One</SelectItem>
        <SelectItem value="two">Two</SelectItem>
      </SelectContent>
    </Select>,
    () => screen.getByRole("listbox"),
  ],
  ["separator", <Separator key="a" decorative={false} />, () => screen.getByRole("separator")],
  [
    "slider",
    <Slider key="a" defaultValue={[50]} aria-label="Volume" />,
    () => screen.getByRole("slider"),
  ],
  ["sonner", <Toaster key="a" />, () => screen.getByRole("region")],
  ["switch", <Switch key="a" aria-label="On" />, () => screen.getByRole("switch")],
  [
    "table",
    <Table key="a">
      <TableHeader>
        <TableRow>
          <TableHead>Head</TableHead>
        </TableRow>
      </TableHeader>
      <TableBody>
        <TableRow>
          <TableCell>Cell</TableCell>
        </TableRow>
      </TableBody>
    </Table>,
    () => screen.getByRole("table"),
  ],
  [
    "tabs",
    <Tabs key="a" defaultValue="a">
      <TabsList>
        <TabsTrigger value="a">A</TabsTrigger>
      </TabsList>
      <TabsContent value="a">Panel</TabsContent>
    </Tabs>,
    () => screen.getByRole("tabpanel"),
  ],
  ["textarea", <Textarea key="a" aria-label="Notes" />, () => screen.getByRole("textbox")],
  ["toggle", <Toggle key="a">Bold</Toggle>, () => screen.getByRole("button", { name: "Bold" })],
  [
    "toggle-group",
    <ToggleGroup key="a" type="single">
      <ToggleGroupItem value="l">Left</ToggleGroupItem>
      <ToggleGroupItem value="r">Right</ToggleGroupItem>
    </ToggleGroup>,
    () => screen.getByRole("radio", { name: "Left" }),
  ],
  [
    "tooltip",
    <TooltipProvider key="a">
      <Tooltip open>
        <TooltipTrigger>Hover</TooltipTrigger>
        <TooltipContent>Tip text</TooltipContent>
      </Tooltip>
    </TooltipProvider>,
    () => screen.getByRole("tooltip"),
  ],
]

describe("shadcn primitives smoke render", () => {
  it.each(cases)("%s renders without console errors", (_name, tree, find) => {
    render(tree)
    expect(find()).toBeInTheDocument()
    expect(errorSpy).not.toHaveBeenCalled()
  })
})

describe("shadcn primitives accessibility", () => {
  it("button has no axe violations", async () => {
    const { container } = render(<Button>Save</Button>)
    expect(await axe(container)).toHaveNoViolations()
  })

  it("checkbox has no axe violations", async () => {
    const { container } = render(
      <div>
        <Checkbox id="agree" />
        <Label htmlFor="agree">Agree</Label>
      </div>
    )
    expect(await axe(container)).toHaveNoViolations()
  })

  it("switch has no axe violations", async () => {
    const { container } = render(<Switch aria-label="Notifications" />)
    expect(await axe(container)).toHaveNoViolations()
  })

  it("tabs have no axe violations", async () => {
    const { container } = render(
      <Tabs defaultValue="a">
        <TabsList>
          <TabsTrigger value="a">First</TabsTrigger>
          <TabsTrigger value="b">Second</TabsTrigger>
        </TabsList>
        <TabsContent value="a">First panel</TabsContent>
        <TabsContent value="b">Second panel</TabsContent>
      </Tabs>
    )
    expect(await axe(container)).toHaveNoViolations()
  })

  it("select trigger has no axe violations", async () => {
    const { container } = render(
      <Select>
        <SelectTrigger aria-label="Fruit">
          <SelectValue placeholder="Pick a fruit" />
        </SelectTrigger>
        <SelectContent>
          <SelectItem value="apple">Apple</SelectItem>
        </SelectContent>
      </Select>
    )
    expect(await axe(container)).toHaveNoViolations()
  })
})

describe("portal container from context", () => {
  let host: HTMLDivElement

  beforeEach(() => {
    host = document.createElement("div")
    document.body.appendChild(host)
  })

  afterEach(() => {
    host.remove()
  })

  it("dialog and popover portals mount into the provided container", () => {
    render(
      <PortalContainerProvider container={host}>
        {dialogTree}
        <Popover open>
          <PopoverTrigger>Open</PopoverTrigger>
          <PopoverContent>Layered popover</PopoverContent>
        </Popover>
      </PortalContainerProvider>
    )
    expect(host.querySelector('[data-slot="dialog-content"]')).not.toBeNull()
    expect(host.querySelector('[data-slot="popover-content"]')).not.toBeNull()
  })

  it("without a provider the portal falls back to document.body", () => {
    render(dialogTree)
    const content = document.querySelector('[data-slot="dialog-content"]')
    expect(content).not.toBeNull()
    expect(host.contains(content)).toBe(false)
  })

  it("an explicit container prop overrides the context", () => {
    const explicit = document.createElement("div")
    document.body.appendChild(explicit)
    render(
      <PortalContainerProvider container={host}>
        <Dialog open>
          <DialogPortal container={explicit}>
            <span data-testid="explicit-child">Explicit</span>
          </DialogPortal>
        </Dialog>
      </PortalContainerProvider>
    )
    expect(explicit.contains(screen.getByTestId("explicit-child"))).toBe(true)
    expect(host.contains(screen.getByTestId("explicit-child"))).toBe(false)
    explicit.remove()
  })
})

describe("sonner Toaster theme", () => {
  afterEach(() => {
    act(() => setThemePreference("system"))
    localStorage.clear()
  })

  it("follows the resolved theme from runtime/theme", async () => {
    act(() => setThemePreference("light"))
    render(<Toaster />)
    act(() => {
      toast("Hello")
    })
    await waitFor(() =>
      expect(document.querySelector("[data-sonner-toaster]")).toHaveAttribute(
        "data-sonner-theme",
        "light"
      )
    )
    act(() => setThemePreference("dark"))
    await waitFor(() =>
      expect(document.querySelector("[data-sonner-toaster]")).toHaveAttribute(
        "data-sonner-theme",
        "dark"
      )
    )
  })
})

describe("src/ui hygiene", () => {
  const dir = dirname(fileURLToPath(import.meta.url))
  const files = readdirSync(dir).filter((f) => f.endsWith(".tsx") && !f.endsWith(".test.tsx"))
  const sources = files.map((f) => [f, readFileSync(join(dir, f), "utf8")] as const)

  const PRIMITIVES = [
    "accordion",
    "alert-dialog",
    "alert",
    "badge",
    "button",
    "calendar",
    "card",
    "checkbox",
    "command",
    "dialog",
    "dropdown-menu",
    "input",
    "label",
    "popover",
    "radio-group",
    "scroll-area",
    "select",
    "separator",
    "slider",
    "sonner",
    "switch",
    "table",
    "tabs",
    "textarea",
    "toggle",
    "toggle-group",
    "tooltip",
  ]

  it("contains every listed primitive and no form.tsx (N6)", () => {
    for (const name of PRIMITIVES) expect(existsSync(join(dir, `${name}.tsx`))).toBe(true)
    expect(existsSync(join(dir, "form.tsx"))).toBe(false)
  })

  it("has no theme-library, no alias imports and no use client directives", () => {
    for (const [file, src] of sources) {
      // Built from parts so a plain grep of src/ui for the forbidden package finds nothing (DoD 2).
      expect(src, file).not.toContain(["next", "themes"].join("-"))
      expect(src, file).not.toMatch(/from\s+["']@\//)
      expect(src, file).not.toContain('"use client"')
    }
  })

  it("uses theme tokens instead of hard-coded colours (X9)", () => {
    const palette =
      /\b(bg|text|border|ring|fill|stroke|from|to)-(red|blue|green|amber|yellow|gray|slate|zinc|neutral|stone|white|black|orange|emerald|sky|indigo|purple|pink|rose|lime|teal|cyan|violet|fuchsia)\b/g
    const found: string[] = []
    for (const [file, src] of sources) {
      for (const m of src.matchAll(palette)) {
        found.push(`${file}:${m[0]}`)
      }
      if (/oklch\(|#[0-9a-fA-F]{3,8}\b/.test(src)) found.push(`${file}:literal colour`)
    }
    expect(found).toEqual([])
  })
})
