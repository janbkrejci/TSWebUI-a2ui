import { act, render, screen } from "@testing-library/react"
import { describe, expect, it, vi } from "vitest"
import {
  createPageTitleStore,
  PageTitleProvider,
  usePageTitle,
  usePublishPageTitle,
} from "./pageTitle"

function Publisher({ title }: { title: string | undefined }) {
  usePublishPageTitle(title)
  return null
}

function Heading() {
  return <h1>{usePageTitle() ?? "fallback"}</h1>
}

describe("createPageTitleStore", () => {
  it("serves the latest live title and notifies on change only", () => {
    const store = createPageTitleStore()
    const listener = vi.fn()
    store.subscribe(listener)
    const a = {}
    const b = {}
    store.set(a, "A")
    store.set(b, "B")
    expect(store.get()).toBe("B")
    store.set(b, undefined)
    expect(store.get()).toBe("A")
    store.set(a, "A")
    expect(listener).toHaveBeenCalledTimes(3)
  })
})

describe("usePublishPageTitle", () => {
  it("names the heading while mounted and withdraws on unmount", () => {
    const store = createPageTitleStore()
    const view = render(
      <PageTitleProvider store={store}>
        <Heading />
        <Publisher title="Orders" />
      </PageTitleProvider>
    )
    expect(screen.getByRole("heading").textContent).toBe("Orders")
    act(() => {
      view.rerender(
        <PageTitleProvider store={store}>
          <Heading />
        </PageTitleProvider>
      )
    })
    expect(screen.getByRole("heading").textContent).toBe("fallback")
  })

  it("is a no-op without a provider", () => {
    render(
      <>
        <Heading />
        <Publisher title="Orders" />
      </>
    )
    expect(screen.getByRole("heading").textContent).toBe("fallback")
  })
})
